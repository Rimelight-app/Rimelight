// Compares two scenario reports (perf/scenarios.mjs): one row per scenario
// and theme@scale, baseline → new, for the numbers the 0.7.1 pass rules use.
// Usage: node perf/compare.mjs perf/baseline-0.7.0.json <new.json> [--md]
//   counts (deterministic): style elements recalculated, React re-renders of
//   components already on screen, localStorage writes, lens maps
//   ms (noisy on this rig): long animation frames, main-thread work p99 and
//   total, script total
import fs from 'node:fs'

const [a, b] = process.argv
  .slice(2, 4)
  .map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))
const md = process.argv.includes('--md')
const cols = [
  ['loaf', (s) => s.loaf.count],
  ['work p99', (s) => s.frames?.work.p99],
  ['work total', (s) => Math.round(s.frames?.work.total ?? 0)],
  ['script', (s) => Math.round(s.frames?.script.total ?? 0)],
  ['style el', (s) => s.frames?.counters.styleElements],
  ['re-renders', (s) => s.react.rerenders],
  ['on-screen re-renders', (s) => s.react.onScreen ?? '–'],
  ['LS writes', (s) => s.storage.writes],
  ['maps', (s) => s.maps],
]
const pct = (x, y) => (x ? Math.round(((y - x) / x) * 100) : y ? Infinity : 0)
const rows = []
for (const key of Object.keys(b.runs)) {
  const A = a.runs[key]?.scenarios ?? {}
  const B = b.runs[key].scenarios
  for (const name of Object.keys(B)) {
    if (!A[name]) continue
    rows.push([
      key,
      name,
      ...cols.map(([, f]) => {
        const x = f(A[name])
        const y = f(B[name])
        const p = pct(x, y)
        return `${x}→${y}${Number.isFinite(p) && x ? ` (${p > 0 ? '+' : ''}${p}%)` : ''}`
      }),
    ])
  }
}
const head = ['run', 'scenario', ...cols.map(([n]) => n)]
if (md) {
  console.log(`| ${head.join(' | ')} |`)
  console.log(`|${head.map(() => '---').join('|')}|`)
  for (const r of rows) console.log(`| ${r.join(' | ')} |`)
} else {
  const w = head.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i]).length)),
  )
  console.log(head.map((h, i) => h.padEnd(w[i])).join('  '))
  for (const r of rows)
    console.log(r.map((c, i) => String(c).padEnd(w[i])).join('  '))
}
