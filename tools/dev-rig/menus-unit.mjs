// Frosted menus (src/themes.css). Up to 0.6.9 this also checked the 72%
// frosted menus of the 24 themes inherited from Aonsoku; 0.7.0 removed those
// themes, so it checks Glass's own menus (which Liquid Glass starts from) and
// that nothing is left of the old per-theme rule.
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
const BLACK = [0, 0, 0]

// ---- read the themes ----
const themes = [...themeTs.matchAll(/=\s*'([a-z-]+)'/g)]
  .map((m) => m[1])
  .filter((x) => x !== 'dark')
const vars = {}
for (const m of css.matchAll(/^ {2}\.([a-z-]+) \{\n([\s\S]*?)\n {2}\}/gm)) {
  const v = {}
  for (const d of m[2].matchAll(/--([a-z-]+):\s*([^;]+);/g))
    v[d[1]] = d[2].trim()
  vars[m[1]] = v
}

t('the themes are Glass and Liquid Glass (0.7.0)', () =>
  assert.deepEqual(themes, ['glass', 'liquid-glass']),
)
t('Glass has its menu colours in themes.css', () => {
  assert.ok(vars.glass?.popover, 'no --popover')
  assert.ok(vars.glass?.['popover-foreground'], 'no --popover-foreground')
})
t('Glass menu text: 4.5:1 or better over the 86% popover surface on a black page', () =>
  assert.ok(
    contrast(
      hsl(vars.glass['popover-foreground']),
      over(hsl(vars.glass.popover), BLACK, 0.86),
    ) >= 4.5,
  ))
t('the old per-theme frosted-menu rules are gone', () => {
  assert.doesNotMatch(css, /:root:not\([^)]*\)\s*:is\(\[role="menu"\]/)
  assert.doesNotMatch(css, /one-dark/)
})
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
t('Ctrl+K and add-to-playlist lists (cmdk) are left alone', () =>
  assert.match(css, /\[role="listbox"\]:not\(\[cmdk-list\]\)/),
)

console.log(`\n${passed} passed, ${failed} failed`)
