// One place for colours, sizes and movement (0.8.0, docs/design.md):
//   - no colour, curve or time is written outside src/design/tokens.ts, in
//     the stylesheets, the components or Tailwind's settings
//   - every name the stylesheets and components use exists, and every value
//     in tokens.ts is used
//   - Tailwind has no colour that isn't there
// Usage: node tools/dev-rig/design-unit.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { load, read, root, sets } from './lib/styles.mjs'

const tokens = await load('src/design/tokens.ts')

// Pictures and one fallback. Everything else has to use tokens.ts.
const ALLOWED = [
  // Two small drawings in Settings → Appearance
  { file: 'src/theme-tiles.css', what: /./ },
  // The logo: the same colours in every copy of it (build/icon.svg)
  { file: 'src/app/components/glass/logo.tsx', what: /#F4F4F5|#0B0B0E/ },
  // A registered property's start value can't be a name
  { file: 'src/liquid.css', what: /initial-value: rgb\(150 120 230\)/ },
]

const files = []
const walk = (d) => {
  for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
    const p = `${d}/${e.name}`
    if (e.isDirectory()) walk(p)
    else if (/\.(css|tsx?)$/.test(p) && !/\.cy\.tsx$|^src\/(design|i18n)\//.test(p)) files.push(p)
  }
}
walk('src')
walk('electron')
files.push('tailwind.config.js')
// Comments may name a colour; line numbers stay right.
const code = (p) => {
  const blank = (m) => m.replace(/[^\n]/g, ' ')
  const text = read(p).replace(/\/\*[\s\S]*?\*\//g, blank)
  return p.endsWith('.css') ? text : text.replace(/(^|\s)\/\/.*$/gm, blank)
}
const sources = new Map(files.map((p) => [p, code(p)]))

let passed = 0
let failed = 0
const t = (name, fn) => {
  try {
    fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${e.message.split('\n').slice(0, 30).join('\n      ')}`)
  }
}
/** Lines that match, without the allowed ones. */
const lines = (pattern, only = /./) => {
  const out = []
  for (const [p, text] of sources) {
    if (!only.test(p)) continue
    text.split('\n').forEach((line, i) => {
      if (!pattern.test(line)) return
      if (ALLOWED.some((a) => a.file === p && a.what.test(line))) return
      out.push(`${p}:${i + 1}  ${line.trim().slice(0, 110)}`)
    })
  }
  return out
}
const none = (found) => assert.equal(found.length, 0, `${found.length}:\n${found.join('\n')}`)

t('no colour outside tokens.ts', () =>
  // `mask-image` wants any opaque colour; a computed one is a template.
  none(
    lines(/#[0-9a-f]{3,8}\b(?!\/|\))|\b(rgb|hsl)a?\(\s*[\d.]/i).filter(
      (l) => !/linear-gradient\((180|270)deg, transparent 0%, rgb\(0, 0, 0\)/.test(l),
    ),
  ))
t('no curve outside tokens.ts', () => none(lines(/cubic-bezier\(|\bease-\[/)))
t('no time in the stylesheets (reduced motion: 0 and 0.01 ms)', () =>
  none(lines(/(?<![\w.-])(?!0(\.01)?m?s\b)\d*\.?\d+m?s\b/, /\.css$|tailwind\.config/)))
t('no time in the components: Tailwind\'s steps, or tokens.ts', () => {
  const steps = tokens.steps.join('|')
  none(lines(new RegExp(`\\b(duration|delay)-(\\[|(?!(${steps})\\b)\\d)`), /\.tsx?$/))
  none(lines(/\bduration: \d/, /^src\/app\/.*\.tsx?$/))
  none(lines(/transition(Duration)?: *['`][^'`$]*\d+m?s/, /\.tsx?$/))
})
t('no shadow written in a class', () => none(lines(/shadow-\[(?!--)/)))
t('no old names', () => none(lines(/--cp-(enter|settle|exit)\b|--ease-out-soft/)))

// ---- names
const defined = new Set(Object.values(sets).flatMap((s) => Object.keys(s)))
const all = [...sources.values()].join('\n')
t('every --ease, --time, --frost, --glass, --panel, --window, --menu and --lg name exists', () => {
  // Set while the app runs, or in the stylesheet itself.
  const live = new Set(['--lg-cover', '--lg-bg-cover', '--lg-hero', '--lg-hero-text', '--lg-gutter-filter', '--lg-window-bg', '--lg-win-base'])
  const used = new Set(all.match(/--(ease|time|frost|glass|panel|window|menu|lg)-[\w-]+/g))
  used.delete('--window-red')
  assert.deepEqual([...used].filter((n) => !defined.has(n) && !live.has(n)), [])
})
t('every value of the sets is used', () => {
  const inSets = Object.values(sets).flatMap((s) => Object.values(s)).join('\n')
  // Tailwind's colours: their strength (-a) is named in tailwind.config.js.
  const dead = [...defined].filter(
    (n) =>
      !new RegExp(`${n}(?![\\w-])`).test(all + inSets) &&
      // A curve or time may be used from TypeScript only.
      !/^--(ease|time)-/.test(n),
  )
  assert.deepEqual(dead, [])
})
t('every time and curve is used', () => {
  const dashed = (n) => n.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
  const dead = [
    ...Object.keys(tokens.times).filter((n) => !new RegExp(`times\\.${n}\\b|--time-${dashed(n)}(?![\\w-])`).test(all)),
    ...Object.keys(tokens.curves).filter((n) => !new RegExp(`curves?(\\.|\\(')${n}\\b|--ease-${dashed(n)}(?![\\w-])`).test(all)),
  ]
  assert.deepEqual(dead, [])
})
t('every named colour is used', () => {
  const named = Object.entries(tokens.palette).flatMap(([n, v]) => (typeof v === 'string' ? [n] : Object.keys(v).map((s) => `${n}-${s}`)))
  assert.deepEqual(named.filter((n) => !['page', 'line'].includes(n) && !new RegExp(`-${n}(?![\\w-])`).test(all)), [])
})
t('no component names a colour Tailwind no longer has', () => {
  const has = new Set(Object.entries(tokens.palette).flatMap(([n, v]) => (typeof v === 'string' ? [n] : Object.keys(v).map((s) => `${n}-${s}`))))
  const names = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'
  const used = [...all.matchAll(new RegExp(`\\b(?:bg|text|border|from|to|via|ring|fill|stroke|shadow|outline|accent|divide)-((?:${names})-\\d+)`, 'g'))].map((m) => m[1])
  assert.ok(used.length > 10)
  assert.deepEqual([...new Set(used)].filter((n) => !has.has(n)), [])
})

console.log(`\n${passed} passed, ${failed} failed`)
