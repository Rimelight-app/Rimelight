// Summarises a thinkpad-panel-bench.sh run (or any directory of
// panel-trace.mjs JSON=1 outputs named trace-<power>-<build>-<theme>-<page>.txt)
// into Markdown: per theme, page and direction, medians of the repeat
// actions for build A and build B side by side, plus frame-interval
// percentiles from Chromium's own frame events where the trace has them.
// Usage: node perf/panel-bench-summary.mjs <dir>
import fs from 'node:fs'
import path from 'node:path'

const dir = process.argv[2]
if (!dir) throw new Error('usage: panel-bench-summary.mjs <dir>')
const rows = []
for (const f of fs.readdirSync(dir)) {
  const m = f.match(/^trace-([a-z]+)-([AB])-(glass|liquid-glass)-([a-z]+)\.txt$/)
  if (!m) continue
  const [, power, build, theme, page] = m
  for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n'))
    if (line.startsWith('{"')) rows.push({ power, build, theme, page, ...JSON.parse(line) })
}
const med = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : null
}
const q = (xs, p) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b)
  return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : null
}
const fmt = (a, b) => `${a ?? '–'} → ${b ?? '–'}`
const cols = [
  ['frameP50', 'frame P50 ms'],
  ['frameP95', 'frame P95 ms'],
  ['frameP99', 'frame P99 ms'],
  ['frameWorst', 'worst frame ms'],
  ['dropped', 'dropped'],
  ['worstFrameWork', 'worst main-thread frame ms'],
  ['script', 'script ms'],
  ['layout', 'layout ms'],
  ['paint', 'paint ms'],
  ['raster', 'raster ms'],
  ['gpuMain', 'GPU ms'],
  ['commits', 'React commits'],
]
const out = []
for (const power of [...new Set(rows.map((r) => r.power))]) {
  out.push(`## ${power === 'ac' ? 'Plugged in' : power === 'battery' ? 'On battery' : power}`, '')
  out.push(
    `| Theme | Page | Direction | n A/B | ${cols.map((c) => `${c[1]} A → B`).join(' | ')} |`,
    `|${'---|'.repeat(4 + cols.length)}`,
  )
  for (const theme of ['glass', 'liquid-glass'])
    for (const page of ['albums', 'home', 'album', 'artist', 'playlist'])
      for (const direction of ['open', 'close']) {
        const pick = (b) =>
          rows.filter((r) => r.power === power && r.build === b && r.theme === theme && r.page === page && r.direction === direction && r.use === 'repeat')
        const a = pick('A')
        const b = pick('B')
        if (!a.length && !b.length) continue
        const val = (L, k) => {
          if (k.startsWith('frame')) {
            const iv = L.flatMap((r) => r.frameIntervals ?? [])
            if (!iv.length) return null
            if (k === 'frameP50') return +q(iv, 0.5).toFixed(1)
            if (k === 'frameP95') return +q(iv, 0.95).toFixed(1)
            if (k === 'frameP99') return +q(iv, 0.99).toFixed(1)
            return +Math.max(...iv).toFixed(1)
          }
          return med(L.map((r) => r[k]))
        }
        out.push(
          `| ${theme} | ${page} | ${direction} | ${a.length}/${b.length} | ${cols.map(([k]) => fmt(val(a, k), val(b, k))).join(' | ')} |`,
        )
      }
  out.push('')
}
out.push(
  'Frame intervals come from Chromium\'s compositor frame events in each trace (presented frames where the platform reports them); "dropped" counts frames Chromium marked as dropped. Main-thread, raster and GPU numbers are summed over each ~1 s traced action. A = first build, B = second.',
)
console.log(out.join('\n'))
