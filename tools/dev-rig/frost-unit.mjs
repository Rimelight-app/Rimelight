// Plain frosted glass (0.6.9, src/index.css): the top pop-ups, tooltips,
// pop-overs and hover cards. Checks the CSS, not a running app:
//   - text (95% white) keeps 4.5:1 over the fill laid on a WHITE page, in
//     every theme, for the plain and the red (error) frost, with live blur and
//     with Reduce effects (the worst case: a white cover behind a tooltip)
//   - grey labels (muted-foreground inside the frost) keep 4.5:1 over the
//     fill laid on the theme's own page background
//   - every light theme (page lightness > 50%) gets the deeper fill
//   - the components use the frost (tooltip, pop-over, hover card, toasts),
//     the error toast the red one; the update window uses the Settings
//     surface and overlay classes; Reduce effects keeps the toast timer bar
//   - Glass right-click menus keep their own tint (unchanged since 0.6.6)
// Usage: node tools/dev-rig/frost-unit.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n')
const index = read('src/index.css')
const themesCss = read('src/themes.css')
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

// ---- colour maths (WCAG 2) ----
const hsl = (s) => {
  const [h, sat, l] = s.trim().split(/\s+/).map(Number.parseFloat)
  const S = sat / 100
  const L = l / 100
  const k = (n) => (n + h / 30) % 12
  const a = S * Math.min(L, 1 - L)
  const f = (n) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  return [f(0) * 255, f(8) * 255, f(4) * 255]
}
const rgb = (s) => {
  const m = s.match(/rgb\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\/\s*([\d.]+)\s*\)/)
  assert.ok(m, `not an rgb(): ${s}`)
  return { c: [m[1], m[2], m[3]].map(Number), a: Number(m[4]) }
}
const over = (fg, a, bg) => fg.map((c, i) => c * a + bg[i] * (1 - a))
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

// ---- read the values ----
const block = (sel) => {
  const i = index.indexOf(sel)
  assert.ok(i >= 0, `missing ${sel}`)
  return index.slice(i, index.indexOf('}', i))
}
const val = (blk, name) => {
  const m = blk.match(new RegExp(`--${name}:\\s*([^;]+);`))
  return m ? m[1].trim() : null
}
const rootBlk = block(':root {\n  --frost-fill')
const lightSel = index.match(/:root:is\(([^)]*)\)\s*\{\n\s*--frost-fill/)
const lightThemes = lightSel ? lightSel[1].split(',').map((s) => s.trim().replace(/^\./, '')) : []
const lightBlk = lightSel ? index.slice(lightSel.index, index.indexOf('}', lightSel.index)) : ''
const frostBlk = block('html body .cp-frost.cp-frost {')
const text = rgb(val(rootBlk, 'frost-text'))
const mutedA = Number(val(frostBlk, 'muted-foreground-a'))

const themes = [...themeTs.matchAll(/=\s*'([a-z-]+)'/g)].map((m) => m[1])
const bgOf = {}
for (const m of themesCss.matchAll(/^ {2}\.([a-z-]+) \{\n([\s\S]*?)\n {2}\}/gm)) {
  const b = m[2].match(/--background:\s*([^;]+);/)
  if (b) bgOf[m[1]] = hsl(b[1])
}

const fills = (theme) => {
  const light = lightThemes.includes(theme)
  const pick = (n) => rgb((light && val(lightBlk, n)) || val(rootBlk, n))
  return {
    plain: pick('frost-fill'),
    plainSolid: pick('frost-fill-solid'),
    error: pick('frost-error-fill'),
    errorSolid: pick('frost-error-fill-solid'),
  }
}

t('every theme is known', () => assert.ok(themes.length >= 25 && themes.every((x) => bgOf[x]), themes.filter((x) => !bgOf[x]).join(',')))

t('light themes (page lightness > 50%) all get the deeper fill', () => {
  const light = themes.filter((x) => lum(bgOf[x]) > 0.5)
  assert.deepEqual([...light].sort(), [...lightThemes].sort())
})

const report = []
for (const theme of themes) {
  const f = fills(theme)
  t(`${theme}: text 4.5:1 over the frost on a white page (plain, error, effects and reduced)`, () => {
    for (const [k, fill] of Object.entries(f)) {
      const bg = over(fill.c, fill.a, WHITE)
      const r = contrast(over(text.c, text.a, bg), bg)
      report.push({ theme, k, r: +r.toFixed(2) })
      assert.ok(r >= 4.5, `${k}: ${r.toFixed(2)}:1`)
    }
  })
  t(`${theme}: grey labels 4.5:1 over the frost on the theme's page`, () => {
    for (const k of ['plain', 'plainSolid']) {
      const bg = over(f[k].c, f[k].a, bgOf[theme])
      const r = contrast(over(WHITE, mutedA, bg), bg)
      assert.ok(r >= 4.5, `${k}: ${r.toFixed(2)}:1`)
    }
  })
}

t('the error frost is a red tint, the plain one neutral', () => {
  for (const theme of themes) {
    const { plain, error } = fills(theme)
    const [r, g, b] = error.c
    assert.ok(r > 2 * g && r > 2 * b, `${theme}: error not red`)
    assert.ok(r < 160, `${theme}: error too red (${r})`)
    assert.ok(Math.max(...plain.c) - Math.min(...plain.c) <= 8, `${theme}: plain tinted`)
  }
})

t('plain frost has a live blur; Reduce effects drops it', () => {
  assert.match(frostBlk, /backdrop-filter:\s*blur\(/)
  assert.match(block('html.reduce-effects body .cp-frost.cp-frost {'), /backdrop-filter:\s*none/)
})

// ---- components ----
const comp = (p) => read(p)
t('tooltip, pop-over, hover card use the frost (not the solid popover colour)', () => {
  for (const p of ['src/app/components/ui/tooltip.tsx', 'src/app/components/ui/popover.tsx', 'src/app/components/ui/hover-card.tsx']) {
    const s = comp(p)
    assert.match(s, /'cp-frost /, p)
    assert.doesNotMatch(s, /bg-popover/, p)
  }
})
t('no tooltip / pop-over overrides the frost with its own background', () => {
  const offenders = []
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (p.endsWith('.tsx')) {
        const s = comp(p)
        for (const m of s.matchAll(/<(TooltipContent|PopoverContent|HoverCardContent)\b[\s\S]*?>/g))
          if (/\bbg-(?!transparent)[a-z[]/.test(m[0])) offenders.push(`${p}: ${m[1]}`)
      }
    }
  }
  walk('src')
  assert.deepEqual(offenders, [])
})
t('top pop-ups: frosted pills, errors red', () => {
  const colors = comp('src/utils/toastColors.ts')
  assert.match(colors, /error:\s*'cp-frost cp-frost-error'/)
  assert.match(colors, /default:\s*'cp-frost'/)
  assert.match(comp('src/app/observers/toast-container.tsx'), /rounded-full/)
})
t('update window: Settings surface and overlay', () => {
  const s = comp('src/app/observers/update-dialog.tsx')
  assert.match(s, /className="cp-update-dialog"/)
  assert.match(s, /overlayClassName="cp-update-overlay"/)
  assert.doesNotMatch(s, /text-white|border-white|bg-white/)
  assert.match(index, /\.glass \[role="dialog"\]\.cp-settings-dialog,\n\.glass \[role="alertdialog"\]\.cp-update-dialog \{/)
  assert.match(index, /\.glass \.cp-settings-overlay,\n\.glass \.cp-update-overlay \{/)
  assert.match(index, /body:has\(\.cp-settings-overlay\) \.cp-update-overlay \{\n\s*background-color: rgb\(0 0 0 \/ 0\.18\)/)
})
t('Reduce effects / reduced motion keep the pop-up timer (it closed them at once)', () => {
  assert.match(index, /\.reduce-effects \*:not\(\.Toastify__progress-bar\)/)
  assert.match(index, /prefers-reduced-motion: reduce\) \{\n\s*\*:not\(\.Toastify__progress-bar\)/)
  assert.doesNotMatch(index, /\.reduce-effects \*,\n\.reduce-effects \*::before,\n\.reduce-effects \*::after \{\n[^}]*animation-duration/)
})
t('Glass right-click / "…" menus keep their own tint', () => {
  assert.match(themesCss, /\.glass \[role="menu"\],\n\s*\.glass \[role="listbox"\]:not\(\[cmdk-list\]\) \{\n\s*background-color: rgb\(0 0 0 \/ 0\.35\);/)
  assert.doesNotMatch(comp('src/app/components/ui/context-menu.tsx') + comp('src/app/components/ui/dropdown-menu.tsx'), /cp-frost/)
})

t('One Dark menus: plain frost, menu text 4.5:1 over a white cover', () => {
  const m = themesCss.match(/:root\.one-dark :is\(\[role="menu"\], \[role="listbox"\]:not\(\[cmdk-list\]\)\) \{([^}]*)\}/)
  assert.ok(m, 'no One Dark menu rule')
  const fill = rgb(m[1].match(/background-color:\s*([^;]+);/)[1])
  assert.match(m[1], /backdrop-filter:\s*blur\(24px\)/)
  const fg = hsl(themesCss.match(/\.one-dark \{[\s\S]*?--popover-foreground:\s*([^;]+);/)[1])
  const bg = over(fill.c, fill.a, WHITE)
  const r = contrast(fg, bg)
  assert.ok(r >= 4.5, `${r.toFixed(2)}:1`)
})

const worst = report.sort((a, b) => a.r - b.r)[0]
console.log(`worst text contrast over white: ${worst.theme} ${worst.k} ${worst.r}:1`)
console.log(`${passed} passed, ${failed} failed`)
