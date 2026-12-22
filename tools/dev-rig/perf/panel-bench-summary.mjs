// Summary of a panel-bench.mjs run (0.7.5): reads manifest.json, checks every
// planned cell and its result file, and writes Markdown. A missing, failed or
// malformed cell is listed as incomplete, its numbers stay out of the tables,
// and the exit status is 1. Missing telemetry shows as "–", never as 0.
// Usage: node perf/panel-bench-summary.mjs <dir>
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { intervalStats, percentile, SCHEMA, VERSION } from './panel-trace-analysis.mjs'

export const MANIFEST_SCHEMA = 'rimelight-panel-bench'
export const MANIFEST_VERSION = 1

/** One cell's result document, or the reason it can't be used. */
export function readCell(dir, cell) {
  if (cell.status !== 'done') return { reason: cell.status === 'failed' ? `runner exit ${cell.exit ?? '?'}` : cell.status || 'never ran' }
  const file = path.join(dir, cell.result)
  let doc
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    return { reason: fs.existsSync(file) ? `malformed result: ${e.message}` : 'no result file' }
  }
  if (doc.schema !== SCHEMA || doc.version !== VERSION) return { reason: `unknown result format ${doc.schema} v${doc.version}` }
  if (!Array.isArray(doc.rows) || !doc.rows.length) return { reason: 'no rows' }
  const bad = doc.rows.findIndex((r) => !r || typeof r.action !== 'string' || typeof r.use !== 'string' || typeof r.marks !== 'object')
  if (bad >= 0) return { reason: `malformed row ${bad + 1}` }
  if (doc.problems?.length) return { reason: doc.problems[0], doc }
  return { doc }
}

const show = (x) => (x === null || x === undefined || Number.isNaN(x) ? '–' : String(x))
const median = (xs) => {
  const v = xs.filter(Number.isFinite)
  return v.length ? Math.round(percentile(v, 0.5) * 10) / 10 : null
}
const total = (rows, f) => {
  const w = rows.map((r) => r.phases?.slide?.frames)
  return w.length && w.every(Boolean) ? w.reduce((a, x) => a + x[f], 0) : null
}

/** The table's numbers for a group of actions of one build. */
export function measure(rows) {
  if (!rows.length) return null
  const slide = (r) => r.phases?.slide
  const iv = intervalStats(rows.flatMap((r) => slide(r)?.frames?.intervals ?? []))
  return {
    ...iv,
    n: rows.length,
    motionP50: median(rows.map((r) => r.firstMotion)),
    motionP95: percentile(rows.map((r) => r.firstMotion), 0.95),
    partial: total(rows, 'partial'),
    dropped: total(rows, 'dropped'),
    frames: total(rows, 'total'),
    over25: rows.every((r) => slide(r)?.frames) ? rows.flatMap((r) => slide(r).frames.intervals).filter((x) => x > 25).length : null,
    settleMax: Math.max(...rows.map((r) => r.phases?.settle?.frames?.longestStall ?? Number.NaN).filter(Number.isFinite), -1),
    layout: median(rows.map((r) => slide(r)?.work?.layout)),
    paint: median(rows.map((r) => slide(r)?.work?.paint)),
    raster: median(rows.map((r) => slide(r)?.processes?.raster)),
    viz: median(rows.map((r) => slide(r)?.processes?.vizDraw)),
    quietRaster: median(rows.map((r) => r.phases?.quiet?.processes?.raster)),
    commits: median(rows.map((r) => r.commits)),
  }
}

export function summarise(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  if (manifest.schema !== MANIFEST_SCHEMA || manifest.version !== MANIFEST_VERSION)
    throw new Error(`unknown manifest ${manifest.schema} v${manifest.version}`)
  const incomplete = []
  const cells = []
  for (const cell of manifest.cells) {
    const { doc, reason } = readCell(dir, cell)
    if (reason) incomplete.push({ id: cell.id, reason, log: cell.log })
    else cells.push({ ...cell, doc })
  }
  const planned = (b) => manifest.cells.some((c) => c.build === b)
  for (const b of ['A', 'B']) if (!planned(b)) incomplete.push({ id: `build ${b}`, reason: 'not in the run' })
  for (const c of manifest.checks ?? [])
    if (c.status !== 'done') incomplete.push({ id: c.id, reason: c.status === 'failed' ? `exit ${c.exit}` : c.status || 'never ran', log: c.log })

  const out = [`# Right-hand panel: ${manifest.builds?.A?.label ?? 'A'} (A) and ${manifest.builds?.B?.label ?? 'B'} (B)`, '']
  const same = manifest.builds?.A?.commit && manifest.builds.A.commit === manifest.builds?.B?.commit
  if (same) out.push('**A/A control:** both builds are the same commit, so every difference below is run-to-run variation.', '')
  out.push(`${cells.length} of ${manifest.cells.length} cells complete.`, '')
  if (incomplete.length) {
    out.push('## Incomplete', '', ...incomplete.map((c) => `- ${c.id}: ${c.reason}${c.log ? ` (${c.log})` : ''}`), '')
  }
  const meta = cells[0]?.doc.meta
  if (meta) {
    const views = [...new Set(cells.map((c) => `${c.doc.meta.window.width}×${c.doc.meta.window.height} window, ${c.doc.meta.viewport.width}×${c.doc.meta.viewport.height} viewport at ${c.doc.meta.viewport.dpr}×`))]
    out.push(
      '## Where this ran', '',
      `- Presentation times: **${meta.presentation}**${meta.softwareCompositing ? ' (software compositing: these are not display timings and say nothing about a GPU)' : ''}`,
      `- Display: ${show(meta.display.hz)} Hz, scale ${meta.display.scaleFactor}, ${views.join('; ')}`,
      `- Session: ${show(meta.session.type)} ${show(meta.session.desktop)}; GPU compositing ${show(meta.gpu.gpu_compositing)}; Electron ${meta.electron}, Chromium ${meta.chromium}`,
      `- Fixture: ${show(meta.fixture.songs)} songs, scanned ${show(meta.fixture.lastScan)}`, '',
    )
  }
  const keys = ['power', 'size', 'theme', 'page', 'tab', 'input', 'play', 'trace']
  const groups = new Map()
  for (const c of cells) {
    const k = keys.map((x) => c[x]).join('|')
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(c)
  }
  const COLS = [['n', 'n'], ['motionP50', 'first motion P50'], ['motionP95', 'P95'], ['p50', 'interval P50'], ['p95', 'P95'], ['p99', 'P99'], ['max', 'max'], ['partial', 'partial'], ['dropped', 'dropped'], ['frames', 'frames'], ['over25', '> 25 ms'], ['layout', 'layout'], ['paint', 'paint'], ['raster', 'raster'], ['quietRaster', 'raster before'], ['commits', 'commits']]
  const table = (title, list) => {
    const lines = [`### ${title}`, '', `| Action | Build | Session | ${COLS.map((c) => c[1]).join(' | ')} |`, `|${'---|'.repeat(COLS.length + 3)}`]
    const actions = [...new Set(list.flatMap((c) => c.doc.rows.map((r) => `${c.kind === 'cold' ? 'new process' : r.use} ${r.action}`)))]
    for (const a of actions)
      for (const b of ['A', 'B']) {
        const of = (sel) => measure(sel.flatMap((c) => c.doc.rows.filter((r) => `${c.kind === 'cold' ? 'new process' : r.use} ${r.action}` === a)))
        const mine = list.filter((c) => c.build === b)
        const sessions = [...new Set(mine.map((c) => c.session))]
        // Each session on its own, then all of them pooled.
        for (const s of sessions.length > 1 ? [...sessions, 'all'] : sessions) {
          const m = of(s === 'all' ? mine : mine.filter((c) => c.session === s))
          if (m) lines.push(`| ${a} | ${b} | ${s} | ${COLS.map(([k]) => show(m[k])).join(' | ')} |`)
        }
      }
    return [...lines, '']
  }
  for (const [k, list] of groups) {
    const v = Object.fromEntries(keys.map((x, i) => [x, k.split('|')[i]]))
    out.push(...table(`${v.theme} · ${v.page} · ${v.tab} · ${v.size} · ${v.power}${v.input === 'script' ? '' : ` · ${v.input}`}${v.play === 'true' ? ' · playing' : ''}${v.trace === 'false' ? ' · untraced' : ''}`, list))
  }
  out.push(
    'Times are ms. Intervals are between frames that carried animation during the slide. "partial" and "dropped" are Chromium\'s own verdicts. "raster before" is the page\'s own raster in the 400 ms before the input. A dash means the trace had no such data.',
  )
  return { text: out.join('\n'), incomplete, manifest, cells }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const dir = process.argv[2]
  if (!dir) throw new Error('usage: panel-bench-summary.mjs <dir>')
  const { text, incomplete } = summarise(dir)
  console.log(text)
  if (incomplete.length) {
    console.error(`${incomplete.length} incomplete`)
    process.exitCode = 1
  }
}
