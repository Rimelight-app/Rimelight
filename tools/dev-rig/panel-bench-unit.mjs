// The panel benchmark's own checks (0.7.5): the trace analysis on small
// made-up traces, and the runner and summary with runs that fail, are
// missing or are malformed. Nothing may turn missing evidence into a number.
// Usage: node tools/dev-rig/panel-bench-unit.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyseAction, frameWindow, intervalStats, problemsOf, windowFrames } from './perf/panel-trace-analysis.mjs'
import { measure, summarise } from './perf/panel-bench-summary.mjs'

let n = 0
const test = (name, fn) => {
  fn()
  n++
  console.log(`PASS  ${name}`)
}
const here = path.dirname(fileURLToPath(import.meta.url))

// ---------------------------------------------------------------- traces
const mark = (name, ms, pid = 1, token = 't') => ({ name: `rl:${token}:${name}`, cat: 'blink.user_timing', ph: 'I', pid, tid: 1, ts: ms * 1000 })
let id = 0
const frame = (begin, end, state = 'STATE_PRESENTED_ALL', { pid = 1, host = 1, anim = true, seq } = {}) => {
  id++
  return [
    { name: 'PipelineReporter', ph: 'b', pid, tid: 9, id, ts: begin * 1000, args: { chrome_frame_reporter: { state, layer_tree_host_id: host, has_compositor_animation: anim, ...(seq === undefined ? {} : { frame_sequence: seq }) } } },
    { name: 'PipelineReporter', ph: 'e', pid, tid: 9, id, ts: end * 1000 },
  ]
}
const marks = [mark('input', 1000), mark('intent', 1001), mark('contentReady', 1005), mark('shown', 1030), mark('slideRun', 1032), mark('slideEnd', 1292), mark('pageEnd', 1293), mark('lensHandoff', 1300), mark('gridCommit', 1450), mark('gridCommit', 1460)]
const slide = Array.from({ length: 10 }, (_, i) => frame(1034 + i * 16, 1060 + i * 16)).flat()

test('a full trace: first motion, intervals, marks', () => {
  const r = analyseAction([...marks, ...slide], { token: 't' })
  assert.equal(r.marks.intent, 1)
  assert.equal(r.marks.gridCommit, 460, 'the last grid commit')
  assert.equal(r.firstMotion, 60, 'end of the first animating frame')
  const f = r.phases.slide.frames
  assert.deepEqual([f.complete, f.partial, f.dropped, f.total], [10, 0, 0, 10])
  assert.deepEqual(intervalStats(f.intervals), { n: 9, p50: 16, p95: 16, p99: 16, max: 16 })
  assert.equal(r.phases.slide.processes.raster, null, 'no raster events: null, not 0')
  assert.equal(r.phases.slide.work, null)
})
test('partial and dropped frames are counted apart', () => {
  const f = [...frame(1034, 1050), ...frame(1050, 1066, 'STATE_PRESENTED_PARTIAL'), ...frame(1066, 1082, 'STATE_DROPPED'), ...frame(1082, 1098)]
  const w = analyseAction([...marks, ...f], { token: 't' }).phases.slide.frames
  assert.deepEqual([w.complete, w.partial, w.dropped, w.total], [2, 1, 1, 4])
  assert.deepEqual(w.intervals, [16, 32], 'a dropped frame lengthens the next interval')
  assert.equal(w.longestStall, 32)
})
test('a quiet frame ends a run of animation', () => {
  const { frames } = windowFrames([...frame(0, 10), ...frame(10, 26), ...frame(26, 40, 'STATE_NO_UPDATE_DESIRED', { anim: false }), ...frame(400, 410), ...frame(410, 426)], 1)
  assert.deepEqual(frameWindow(frames, 0, 1e9).intervals, [16, 16])
})
test('two reports of one frame are one frame, two frames in one picture one interval', () => {
  const f = [
    // 1: shown without its main part at 1050; that part came with 2 at 1066.
    ...frame(1034, 1050, 'STATE_PRESENTED_PARTIAL', { seq: 1 }),
    ...frame(1034, 1066, 'STATE_PRESENTED_ALL', { seq: 1 }),
    ...frame(1050, 1066, 'STATE_PRESENTED_PARTIAL', { seq: 2 }),
    // 3 and 4 reach the screen together.
    ...frame(1066, 1098, 'STATE_PRESENTED_ALL', { seq: 3 }),
    ...frame(1082, 1098.2, 'STATE_PRESENTED_ALL', { seq: 4 }),
    // 5: the compositor had nothing, the main thread did.
    ...frame(1098, 1104, 'STATE_NO_UPDATE_DESIRED', { seq: 5 }),
    ...frame(1098, 1114, 'STATE_PRESENTED_ALL', { seq: 5 }),
    // 6: missed; its main part was seen much later.
    ...frame(1114, 1130, 'STATE_DROPPED', { seq: 6 }),
    ...frame(1114, 1170, 'STATE_PRESENTED_ALL', { seq: 6 }),
    ...frame(1154, 1170, 'STATE_PRESENTED_ALL', { seq: 7 }),
  ]
  const w = analyseAction([...marks, ...f], { token: 't' }).phases.slide.frames
  assert.deepEqual([w.complete, w.partial, w.dropped, w.total], [4, 2, 1, 7])
  assert.deepEqual(w.intervals, [16, 32, 16, 56])
})
test('the window is the marks\' process, not the busiest one', () => {
  const busy = Array.from({ length: 50 }, (_, i) => frame(1000 + i * 8, 1008 + i * 8, 'STATE_DROPPED', { pid: 2, host: 7 })).flat()
  const r = analyseAction([...marks, ...busy, ...slide], { token: 't' })
  assert.equal(r.host, '1:1')
  assert.equal(r.phases.slide.frames.dropped, 0)
  assert.equal(r.hosts.length, 2)
})
test('another action\'s marks are not picked up', () => {
  assert.throws(() => analyseAction([mark('input', 5, 1, 'old')], { token: 't' }), /no input mark/)
})
test('no presentation events: null everywhere, never 0', () => {
  const r = analyseAction(marks, { token: 't' })
  assert.equal(r.presentationEvents, false)
  assert.equal(r.firstMotion, null)
  assert.equal(r.phases.slide.frames, null)
  const m = measure([r])
  for (const k of ['motionP50', 'p50', 'p95', 'max', 'partial', 'dropped', 'frames', 'over25']) assert.equal(m[k], null, k)
})
test('an empty trace is an error', () => assert.throws(() => analyseAction([], { token: 't' }), /empty trace/))
test('what is missing from an action is named', () => {
  assert.deepEqual(problemsOf({ marks: { input: 0, intent: 1, slideRun: 3, slideEnd: 9, contentReady: 2 }, opens: true }), [])
  assert.deepEqual(problemsOf({ marks: { input: 0 }, opens: true, settledAs: false }), ['no intent mark', 'no slide', 'slide never ended', 'content never ready', 'did not settle as asked'])
})

// ---------------------------------------------------------------- runner
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'panel-bench-'))
const fake = path.join(tmp, 'fake.mjs')
// Stands in for panel-trace.mjs; MODE decides how each cell goes.
fs.writeFileSync(fake, `
import fs from 'node:fs'
const e = process.env
if (process.argv[2] === 'reversals') process.exit(e.MODE === 'reversal' ? 1 : 0)
if (e.MODE === 'crash' && e.PAGE === 'home') { console.log('boom'); process.exit(3) }
if (e.MODE === 'nofile' && e.PAGE === 'home') process.exit(0)
if (e.MODE === 'garbage' && e.PAGE === 'home') { fs.writeFileSync(e.OUT, '{"schema":'); process.exit(0) }
const phases = { slide: { frames: e.MODE === 'nopresentation' ? null : { complete: 9, partial: 1, dropped: 0, total: 10, intervals: [16, 17] }, work: null, processes: null } }
const row = { use: 'repeat', action: 'open', marks: { intent: 1 }, firstMotion: e.MODE === 'nopresentation' ? null : 40, commits: 5, phases }
const meta = { window: { width: 1, height: 1 }, viewport: { width: 1, height: 1, dpr: 1 }, display: { hz: null, scaleFactor: 1 }, session: {}, gpu: {}, fixture: {}, presentation: 'simulated', softwareCompositing: true }
const rows = e.MODE === 'badrow' && e.PAGE === 'home' ? [row, { use: 'repeat' }] : [row, { ...row, use: 'first' }]
fs.writeFileSync(e.OUT, JSON.stringify({ schema: 'rimelight-panel-trace', version: 3, meta, rows, problems: [] }))
`)
function bench(mode, extra = {}) {
  const out = path.join(tmp, `${mode}-${n}`)
  const r = spawnSync(process.execPath, [path.join(here, 'perf/panel-bench.mjs')], {
    env: { ...process.env, MODE: mode, RUNNER: JSON.stringify([process.execPath, fake]), OUT: out, A: tmp, B: tmp, PAGES: 'albums home', SESSIONS: '1', COLD: '1', INPUTS: 'script', OVERHEAD: '0', ...extra },
  })
  return { code: r.status, out, ...summarise(out), log: String(r.stdout) + String(r.stderr) }
}
test('a clean run exits 0, covers both tabs, and splits first from repeat', () => {
  const r = bench('ok')
  assert.equal(r.code, 0, r.log)
  assert.equal(r.incomplete.length, 0)
  assert.deepEqual([...new Set(r.manifest.cells.map((c) => c.tab))].sort(), ['lyrics', 'queue'])
  assert.match(r.text, /repeat open/)
  assert.match(r.text, /first open/)
  assert.match(r.text, /new process/)
})
test('a crashed cell: log kept, listed, the rest still measured, exit 1', () => {
  const r = bench('crash')
  assert.equal(r.code, 1)
  assert.equal(r.incomplete.length, 8, 'home × 2 themes × 2 tabs × 2 builds')
  assert.match(fs.readFileSync(path.join(r.out, r.incomplete[0].log), 'utf8'), /boom/)
  assert.match(r.text, /## Incomplete/)
  assert.match(r.text, /· albums ·/)
})
for (const [mode, reason] of [['nofile', /no result file/], ['garbage', /malformed result/], ['badrow', /malformed row 2/]])
  test(`${mode}: incomplete, exit 1`, () => {
    const r = bench(mode)
    assert.equal(r.code, 1)
    assert.match(r.incomplete[0].reason, reason)
  })
test('a failed reversal check fails the run', () => {
  const r = bench('reversal')
  assert.equal(r.code, 1)
  assert.deepEqual(r.incomplete.map((c) => c.id), ['reversals-A', 'reversals-B'])
})
test('no presentation events: dashes in the table', () => {
  const r = bench('nopresentation')
  const line = r.text.split('\n').find((l) => l.startsWith('| repeat open | A'))
  assert.match(line, /\| 1 \| 1 \| – \| – \| – \|/)
})
test('build B not built: every B cell incomplete, exit 1', () => {
  const out = path.join(tmp, 'nob')
  const r = spawnSync(process.execPath, [path.join(here, 'perf/panel-bench.mjs')], { env: { ...process.env, OUT: out, A: path.join(tmp, 'x'), B: '', PAGES: 'albums', SESSIONS: '1', COLD: '0', INPUTS: 'script', OVERHEAD: '0' } })
  assert.equal(r.status, 1)
  const s = summarise(out)
  assert.ok(s.incomplete.every((c) => c.reason === 'build missing'))
  assert.ok(s.incomplete.some((c) => c.id.startsWith('B-')))
})
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`${n} passed`)
