// Performance info (0.7.1): the overlay's numbers (src/utils/frame-stats.ts)
// and the scenario runner's per-frame trace parsing (perf/trace-frames.mjs).
// Usage: node tools/dev-rig/frame-stats-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const { FrameWindow, refreshIntervalFrom, frameStats, formatHz, loafCulprit, LATE_FACTOR } =
  await import(pathToFileURL(path.join(root, 'src/utils/frame-stats.ts')).href)
const { framesFromTrace, categoryOf } = await import(
  pathToFileURL(path.join(here, 'perf/trace-frames.mjs')).href
)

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
// Frame intervals with a little jitter, like real rAF timestamps.
const frames = (ms, n, jitter = 0.15) =>
  Array.from(
    { length: n },
    (_, i) => ms + (((i * 7919) % 11) / 10 - 0.5) * jitter,
  )

t('60 Hz is measured as 60 Hz', () => {
  assert.equal(formatHz(refreshIntervalFrom(frames(16.667, 120))), '60 Hz')
})
t('200 Hz is measured as 200 Hz', () => {
  assert.equal(formatHz(refreshIntervalFrom(frames(5, 400, 0.05))), '200 Hz')
})
t('59.94 Hz stays 59.94 Hz', () => {
  assert.equal(
    formatHz(refreshIntervalFrom(frames(1000 / 59.94, 120, 0.01))),
    '59.94 Hz',
  )
})
t('late frames do not change the measured rate', () => {
  const iv = frames(5, 300, 0.05)
  for (let i = 0; i < 60; i++) iv[i * 5] = 10 + i
  assert.equal(formatHz(refreshIntervalFrom(iv)), '200 Hz')
})
t('an unusual rate is not snapped to a far one', () => {
  const hz = 1000 / refreshIntervalFrom(frames(1000 / 85, 200, 0.01))
  assert.ok(Math.abs(hz - 85) < 0.5, String(hz))
})
t('too few frames: no rate', () => {
  assert.ok(Number.isNaN(refreshIntervalFrom([16, 17, 16])))
  assert.equal(formatHz(Number.NaN), '…')
})
t('late means over 1.5 × the refresh interval', () => {
  assert.equal(LATE_FACTOR, 1.5)
  const s = frameStats([5, 5, 7.4, 7.6, 10, 5], 5)
  assert.equal(s.late, 2)
  assert.equal(Math.round(s.onTimePct * 10) / 10, 66.7)
})
t('every frame on time at 60 Hz = 100 %', () => {
  const s = frameStats(frames(16.667, 600), 16.667)
  assert.equal(s.onTimePct, 100)
  assert.ok(s.p99 < 17)
})
t('two slow frames in 100 show in p99 and worst', () => {
  const iv = frames(5, 100, 0.05)
  iv[30] = 50
  iv[70] = 40
  const s = frameStats(iv, 5)
  assert.equal(s.worst, 50)
  assert.equal(s.p99, 40)
  assert.equal(s.late, 2)
})
t('missed intervals: a 3-interval gap = 2 missed; median and p95', () => {
  const s = frameStats([5, 5, 15, 5, 10, 5.2], 5)
  assert.equal(s.missed, 3)
  assert.equal(s.median, 5) // nearest rank
  assert.ok(s.p95 > 10 && s.p95 <= 15)
})
t('no frames: no numbers, no crash', () => {
  const s = frameStats([], 5)
  assert.equal(s.frames, 0)
  assert.ok(Number.isNaN(s.onTimePct))
})
t('the long frame culprit is the longest script', () => {
  const c = loafCulprit([
    {
      duration: 12,
      invoker: 'TimerHandler:setTimeout',
      sourceURL: 'app://x/assets/a.js',
      sourceCharPosition: 5,
    },
    {
      duration: 40,
      sourceFunctionName: 'saveGrid',
      sourceURL: 'file:///o/assets/grid-ABC.js?x',
      sourceCharPosition: 1234,
    },
  ])
  assert.equal(c, 'saveGrid (grid-ABC.js:1234) 40 ms')
  assert.match(loafCulprit([]), /no script/)
})
t('the culprit never carries a URL (server, sign-in parameters)', () => {
  const c = loafCulprit([
    {
      duration: 70,
      invoker:
        'https://music.example.org:4533/rest/getCoverArt.view?id=1&u=me&t=tok&s=salt',
    },
  ])
  assert.equal(c, 'getCoverArt.view 70 ms')
})

// ---- trace parsing (scenario runner) ----
const M = (pid, tid, name) => ({
  ph: 'M',
  name: 'thread_name',
  pid,
  tid,
  args: { name },
})
const X = (name, ts, dur, args) => ({
  ph: 'X',
  name,
  pid: 1,
  tid: 2,
  ts,
  dur,
  args,
})
const I = (name, ts) => ({ ph: 'I', name, pid: 1, tid: 2, ts })
t('categories', () => {
  assert.equal(categoryOf('FunctionCall'), 'script')
  assert.equal(categoryOf('UpdateLayoutTree'), 'style')
  assert.equal(categoryOf('Layout'), 'layout')
  assert.equal(categoryOf('Paint'), 'paint')
  assert.equal(categoryOf('ThreadControllerImpl::RunTask'), 'other')
})
t('self time per frame, nested events not counted twice', () => {
  const ev = [
    M(1, 2, 'CrRendererMain'),
    M(1, 3, 'Compositor'),
    I('BeginMainThreadFrame', 0),
    X('ThreadControllerImpl::RunTask', 0, 10_000),
    X('FunctionCall', 100, 4000),
    X('UpdateLayoutTree', 1000, 1000, { elementCount: 30 }), // inside the call
    X('Layout', 5000, 2000, { beginData: { dirtyObjects: 7 } }),
    X('Paint', 8000, 1000),
    I('BeginMainThreadFrame', 16_000),
    X('FunctionCall', 16_100, 500),
    { ...X('FunctionCall', 0, 99_000), tid: 3 }, // another thread
  ]
  const r = framesFromTrace(ev)
  assert.equal(r.frames, 2)
  assert.equal(r.script.total, 3.5) // 3 ms self + 0.5 ms
  assert.equal(r.style.total, 1)
  assert.equal(r.layout.total, 2)
  assert.equal(r.paint.total, 1)
  assert.equal(r.work.worst, 7) // first frame: 3 + 1 + 2 + 1
  assert.equal(r.counters.styleElements, 30)
  assert.equal(r.counters.layoutObjects, 7)
})

t('rolling window wraps in order, reset drops old samples', () => {
  const w = new FrameWindow(3)
  for (const x of [1,2,3,4,5]) w.push(x)
  assert.equal(w.total, 5)
  assert.deepEqual(w.values(), [3,4,5])
  w.clear()
  assert.equal(w.total, 0)
  w.push(7)
  assert.deepEqual(w.values(), [7])
})

t('a fixed 200 Hz target exposes every second refresh missed', () => {
  const samples = new Array(400).fill(10)
  assert.equal(refreshIntervalFrom(samples), 10)
  assert.equal(frameStats(samples, 1000 / 200).late, 400)
})

const { lyricTravelMs } = await import('../../src/app/components/fullscreen/lrc.ts')
t('lyrics settle before fast lines, respect speed and cap long gaps', () => {
  assert.equal(lyricTravelMs(400, 1), 260)
  assert.equal(lyricTravelMs(400, 2), 130)
  assert.equal(lyricTravelMs(2000, 1), 680)
  assert.equal(lyricTravelMs(100, 1), 0)
  assert.equal(lyricTravelMs(NaN, 1), 420)
})

console.log(`\n${passed} passed, ${failed} failed`)
