// Frosted menus (src/themes.css): every theme whose menus are frosted keeps
// menu text at 4.5:1 or better over its 72% menu tint on a white and on a
// black page; themes below that keep solid menus.
// Usage: node tools/dev-rig/menus-unit.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
// Windows checks files out with CRLF line endings.
const read = (p) =>
  fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n')
const css = read('src/themes.css')
const themeTs = read('src/types/themeContext.ts')

let passed = 0
let failed = 0
const t = (name, fn) => {
  try {
    fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`)
    process.exitCode = 1
  }
}

// ---- colour maths (WCAG 2 relative luminance) ----
const hsl = (s) => {
  const [h, sat, l] = s.trim().split(/\s+/).map(Number.parseFloat)
  const S = sat / 100
  const L = l / 100
  const k = (n) => (n + h / 30) % 12
  const a = S * Math.min(L, 1 - L)
  const f = (n) =>
    L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}
const over = (fg, bg, a) => fg.map((c, i) => c * a + bg[i] * (1 - a))
const lum = (c) => {
  const [r, g, b] = c.map((x) => {
    const v = x / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const WHITE = [255, 255, 255]
const BLACK = [0, 0, 0]
const TINT = 0.72
const worst = (vars) => {
  const menu = hsl(vars.popover)
  const text = hsl(vars['popover-foreground'])
  return Math.min(
    ...[WHITE, BLACK].map((page) => contrast(text, over(menu, page, TINT))),
  )
}

// ---- read the themes ----
const themes = [...themeTs.matchAll(/=\s*'([a-z-]+)'/g)].map((m) => m[1])
const vars = {}
for (const m of css.matchAll(/^ {2}\.([a-z-]+) \{\n([\s\S]*?)\n {2}\}/gm)) {
  const v = {}
  for (const d of m[2].matchAll(/--([a-z-]+):\s*([^;]+);/g))
    v[d[1]] = d[2].trim()
  vars[m[1]] = v
}
const frostRule = css.match(
  /:root:not\(([^)]*)\)\s*:is\(\[role="menu"\], \[role="listbox"\]:not\(\[cmdk-list\]\)\) \{([^}]*)\}/,
)
const solid = frostRule
  ? frostRule[1].split(',').map((s) => s.trim().replace(/^\./, ''))
  : []
const frosted = themes.filter((th) => !solid.includes(th))

t('the theme list has all 25 themes', () => assert.equal(themes.length, 25))
t('every theme has menu colours in themes.css', () => {
  for (const th of themes) {
    assert.ok(vars[th]?.popover, `${th}: no --popover`)
    assert.ok(
      vars[th]?.['popover-foreground'],
      `${th}: no --popover-foreground`,
    )
  }
})
t('the frosted-menu rule exists', () => assert.ok(frostRule))
t('frosted menus: 72% menu colour, blur 24px, saturate 150%', () => {
  assert.match(
    frostRule[2],
    /background-color:\s*hsl\(var\(--popover\) \/ 0\.72\)/,
  )
  assert.match(frostRule[2], /backdrop-filter:\s*blur\(24px\) saturate\(150%\)/)
})
t('Reduce effects: the same themes fall back to 94%', () => {
  const m = css.match(
    /:root\.reduce-effects:not\(([^)]*)\)\s*:is\(\[role="menu"\], \[role="listbox"\]:not\(\[cmdk-list\]\)\) \{([^}]*)\}/,
  )
  assert.ok(m, 'no reduce-effects rule')
  assert.deepEqual(
    m[1].split(',').map((s) => s.trim().replace(/^\./, '')),
    solid,
  )
  assert.match(m[2], /hsl\(var\(--popover\) \/ 0\.94\)/)
})
t('Glass keeps its own menus (not in the 72% rule)', () =>
  assert.ok(solid.includes('glass')),
)
// Glass: its own frosted menus, a neutral 35% tint (the owner's choice: the
// cover's colour shows through; dialogs and
// other popovers keep the 86% surface).
const glassMenu = css.match(
  /\.glass \[role="menu"\],\s*\.glass \[role="listbox"\]:not\(\[cmdk-list\]\) \{([^}]*)\}/,
)
t('Glass menus: frosted, neutral 35% tint, blur and 180% saturation', () => {
  assert.ok(glassMenu, 'no glass menu rule')
  assert.match(glassMenu[1], /background-color:\s*rgb\(0 0 0 \/ 0\.35\)/)
  assert.match(glassMenu[1], /backdrop-filter:\s*blur\(var\(--glass-blur\)\) saturate\(180%\)/)
})
t('Glass menus with Reduce effects: 94%', () =>
  assert.match(
    css,
    /\.reduce-effects\.glass \[role="menu"\],\s*\.reduce-effects\.glass \[role="listbox"\]:not\(\[cmdk-list\]\) \{\s*background-color:\s*rgb\(20 20 20 \/ 0\.94\);/,
  ))
t('Glass dialogs and other popovers keep the 86% surface', () =>
  assert.equal(vars.glass['popover-a'], '0.86'),
)
for (const th of themes.filter((x) => x !== 'glass')) {
  const c = worst(vars[th])
  if (frosted.includes(th))
    t(`${th}: frosted, text ${c.toFixed(2)}:1 at worst`, () =>
      assert.ok(c >= 4.5, `${c.toFixed(2)} < 4.5`),
    )
  else
    t(`${th}: solid, because text would be ${c.toFixed(2)}:1`, () =>
      assert.ok(c < 4.5, `${th} passes (${c.toFixed(2)}:1) but is left solid`),
    )
}
t('the solid list names only real themes', () => {
  for (const s of solid) assert.ok(themes.includes(s), s)
})
t('Ctrl+K and add-to-playlist lists (cmdk) are left alone', () =>
  assert.match(css, /\[role="listbox"\]:not\(\[cmdk-list\]\)/),
)

console.log(`\n${passed} passed, ${failed} failed`)
