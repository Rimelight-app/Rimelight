// The numbers behind perf/panel-trace.mjs (0.7.5), kept apart from the
// browser driving so they can be tested on small made-up traces
// (panel-bench-unit.mjs).
//
// Three kinds of evidence, never mixed:
//   callbacks     requestAnimationFrame timestamps from the page: when the
//                 renderer was asked for a frame, not when one was shown
//   compositor    Chromium's own frame reporter (PipelineReporter): what
//                 happened to each frame (complete, partial, dropped)
//   presentation  the end time of a reporter slice. On a real display that is
//                 the time the platform reported for the frame; under
//                 software compositing (Xvfb) it is only when Chromium
//                 finished drawing, and the result says `simulated`.
// A measurement the trace doesn't have is null, never 0.
import { framesFromTrace } from './trace-frames.mjs'

export const SCHEMA = 'rimelight-panel-trace'
export const VERSION = 3

/** Page marks (performance.mark names) in the order they can happen. */
export const MARKS = [
  'input', // the pointer, key or scripted click
  'intent', // the store's panel state changed
  'contentReady', // the tab's rows or lyric lines are in the panel
  'shown', // the slide's direction is decided (data-shown)
  'slideRun', // the panel's transform transition was created
  'slideStart', // … and started
  'slideEnd', // it ended (or slideCancel)
  'slideCancel',
  'pageEnd', // the page inset's padding transition ended
  'lensHandoff', // Liquid Glass: live lens → settled sample (data-settled)
  'gridCommit', // the grid's React catch-up (last one)
]

const num = (x) => (Number.isFinite(x) ? x : null)
const r2 = (x) => (x === null ? null : Math.round(x * 100) / 100)

export function percentile(values, p) {
  const s = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (!s.length) return null
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))]
}

/** P50/P95/P99/max of frame intervals, or all null without any. */
export function intervalStats(values) {
  const v = values.filter(Number.isFinite)
  return {
    n: v.length,
    p50: r2(percentile(v, 0.5)),
    p95: r2(percentile(v, 0.95)),
    p99: r2(percentile(v, 0.99)),
    max: v.length ? r2(Math.max(...v)) : null,
  }
}

/**
 * The page's marks in trace time (µs). Marks are named rl:<token>:<name>, so
 * another window's or an earlier action's marks are never picked up. The
 * first of each counts; of the ends and the grid commit, the last.
 */
const LAST = new Set(['gridCommit', 'slideEnd', 'pageEnd'])
export function readMarks(events, token) {
  const prefix = `rl:${token}:`
  const marks = {}
  let pid = null
  for (const e of events) {
    if (typeof e.name !== 'string' || !e.name.startsWith(prefix)) continue
    const name = e.name.slice(prefix.length)
    pid = e.pid
    if (LAST.has(name)) marks[name] = Math.max(marks[name] ?? 0, e.ts)
    else if (marks[name] === undefined || e.ts < marks[name]) marks[name] = e.ts
  }
  return { marks, pid }
}

const FATE = {
  STATE_PRESENTED_ALL: 'complete',
  STATE_PRESENTED_PARTIAL: 'partial',
  STATE_DROPPED: 'dropped',
  STATE_NO_UPDATE_DESIRED: 'idle',
}

/** Two reports of one picture on screen end at the same moment. */
const SAME_PICTURE_US = 1000

/**
 * Every frame of the window's layer tree. The renderer process is the one
 * the page's marks came from; in it, the layer tree with the most frames is
 * the window (`hosts` lists all candidates so the choice can be checked).
 * Null when the trace has no frame reporter events at all.
 *
 * Chromium can report one frame twice: the compositor's own part on time,
 * and the main thread's part later, in the picture of a following frame.
 * Both reports carry the frame's sequence number; they are one frame here,
 * and its fate is what happened first: `partial` when it was shown without
 * the main thread's part, `dropped` when nothing of it was shown in time.
 */
export function windowFrames(events, pid) {
  const open = new Map()
  const hosts = new Map()
  let any = false
  let unnumbered = 0
  for (const e of events) {
    if (e.name !== 'PipelineReporter') continue
    any = true
    const key = `${e.pid}:${e.id ?? e.id2?.local ?? e.id2?.global}`
    if (e.ph === 'b') open.set(key, e)
    else if (e.ph === 'e') {
      const b = open.get(key)
      open.delete(key)
      const fr = b?.args?.frame_reporter ?? b?.args?.chrome_frame_reporter
      if (!fr) continue
      const id = `${b.pid}:${fr.layer_tree_host_id}`
      if (!hosts.has(id)) hosts.set(id, { pid: b.pid, frames: new Map() })
      const { frames } = hosts.get(id)
      const seq = fr.frame_sequence ?? `u${++unnumbered}`
      const fate = FATE[fr.state] ?? 'unknown'
      const animating = Boolean(
        fr.has_compositor_animation ||
          fr.has_main_animation ||
          fr.has_smooth_input_main,
      )
      const was = frames.get(seq)
      if (!was) frames.set(seq, { begin: b.ts, end: e.ts, fate, animating })
      else {
        was.begin = Math.min(was.begin, b.ts)
        was.animating ||= animating
        // "Nothing to show" from one part doesn't speak for the other.
        if (was.fate === 'idle' || (fate !== 'idle' && e.ts < was.end)) {
          was.fate = fate
          was.end = e.ts
        }
      }
    }
  }
  if (!any) return { frames: null, host: null, hosts: [] }
  const list = [...hosts.entries()].map(([id, h]) => ({
    id,
    pid: h.pid,
    frames: [...h.frames.values()].sort((a, b) => a.end - b.end),
  }))
  const mine = list
    .filter((h) => pid === null || h.pid === pid)
    .sort((a, b) => b.frames.length - a.frames.length)
  const chosen = mine[0] ?? null
  return {
    frames: chosen ? chosen.frames : null,
    host: chosen?.id ?? null,
    hosts: list.map((h) => ({
      id: h.id,
      frames: h.frames.length,
      animating: h.frames.filter((f) => f.animating).length,
      marks: h.pid === pid,
      chosen: h.id === chosen?.id,
    })),
  }
}

/**
 * Frame fates and presentation intervals between two times (µs). An interval
 * is measured only inside one run of animation: a frame that wanted no
 * update, or carried no animation, ends the run. Two frames that reached the
 * screen in one picture make no interval of their own.
 */
export function frameWindow(frames, from, to) {
  if (!frames || !Number.isFinite(from) || !Number.isFinite(to)) return null
  const inside = frames.filter((f) => f.end >= from && f.begin <= to)
  const active = inside.filter((f) => f.animating && f.fate !== 'idle')
  const intervals = []
  let prev = null
  for (const f of inside) {
    if (!f.animating || f.fate === 'idle') {
      prev = null
      continue
    }
    if (f.fate === 'dropped' || f.fate === 'unknown') continue
    if (prev && f.end - prev.end < SAME_PICTURE_US) continue
    if (prev) intervals.push(r2((f.end - prev.end) / 1000))
    prev = f
  }
  const count = (fate) => active.filter((f) => f.fate === fate).length
  return {
    complete: count('complete'),
    partial: count('partial'),
    dropped: count('dropped'),
    total: active.length,
    intervals,
    longestStall: intervals.length ? Math.max(...intervals) : null,
  }
}

/** The part of a complete event inside [from, to], in ms. */
const overlap = (e, from, to) =>
  Math.max(0, Math.min(e.ts + (e.dur || 0), to) - Math.max(e.ts, from)) / 1000

function threads(events) {
  const names = new Map()
  for (const e of events)
    if (e.ph === 'M' && e.name === 'thread_name')
      names.set(`${e.pid}:${e.tid}`, e.args?.name ?? '')
  return (e) => names.get(`${e.pid}:${e.tid}`) ?? ''
}

const GPU_WORK =
  /^(GpuChannel::ExecuteDeferredRequest|CommandBufferStub::OnAsyncFlush|SkiaOutputSurfaceImplOnGpu::.*|DisplayScheduler::DrawAndSwap|Graphics\.Pipeline\.DrawAndSwap)/
const VIZ_WORK = /^(Display::DrawAndSwap|DirectRenderer::DrawFrame)$/

/** Raster, Viz and GPU-process CPU time between two times (ms). */
export function processWork(events, from, to) {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null
  const thread = threads(events)
  const sum = (pred) => {
    let total = 0
    let seen = false
    for (const e of events) {
      if (e.ph !== 'X' || !pred(e)) continue
      seen = true
      total += overlap(e, from, to)
    }
    return seen ? r2(total) : null
  }
  return {
    raster: sum((e) => e.name === 'RasterTask'),
    vizDraw: sum((e) => VIZ_WORK.test(e.name) && /VizCompositor/.test(thread(e))),
    // CPU time of the GPU process's main thread. Not GPU execution time.
    gpuProcessCpu: sum(
      (e) => GPU_WORK.test(e.name) && /^CrGpuMain$/.test(thread(e)),
    ),
  }
}

/** Main-thread script/style/layout/paint of the frames inside a window. */
export function mainWork(events, from, to) {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null
  const inside = events.filter(
    (e) => e.ph === 'M' || (e.ts >= from && e.ts <= to),
  )
  if (!inside.some((e) => e.name === 'BeginMainThreadFrame')) return null
  const m = framesFromTrace(inside)
  if (!m) return null
  return {
    script: m.script.total,
    style: m.style.total,
    layout: m.layout.total,
    paint: m.paint.total,
    worstFrame: m.work.worst,
    mainFrames: m.frames,
    layouts: m.counters.layouts,
    layoutObjects: m.counters.layoutObjects,
    styleElements: m.counters.styleElements,
  }
}

const SETTLE_US = 600_000

/**
 * One traced action. `token` names its page marks, `quietMs` is how long the
 * trace ran before the input (the page's own activity, e.g. playback).
 * Throws when the trace has no input mark: there is nothing to measure from.
 */
export function analyseAction(events, { token, quietMs = 400 }) {
  if (!Array.isArray(events) || !events.length) throw new Error('empty trace')
  const { marks, pid } = readMarks(events, token)
  if (marks.input === undefined) throw new Error('no input mark in the trace')
  const rel = (k) =>
    marks[k] === undefined ? null : r2((marks[k] - marks.input) / 1000)
  const { frames, host, hosts } = windowFrames(events, pid)
  const start = marks.slideRun ?? null
  const slideEnd =
    Math.max(marks.slideEnd ?? 0, marks.slideCancel ?? 0, marks.pageEnd ?? 0) ||
    null
  // The first frame on screen that carries the slide: begun after the
  // transition was created, animating, and not dropped.
  const first =
    frames && start !== null
      ? frames.find(
          (f) =>
            f.begin >= start - 1000 &&
            f.animating &&
            (f.fate === 'complete' || f.fate === 'partial'),
        )
      : null
  const span = (from, to) =>
    from === null || to === null
      ? { frames: null, work: null, processes: null }
      : {
          ms: r2((to - from) / 1000),
          frames: frameWindow(frames, from, to),
          work: mainWork(events, from, to),
          processes: processWork(events, from, to),
        }
  return {
    marks: Object.fromEntries(MARKS.map((k) => [k, rel(k)])),
    presentationEvents: Boolean(frames),
    firstMotion: first ? r2((first.end - marks.input) / 1000) : null,
    host,
    hosts,
    phases: {
      // What the page did anyway (playback, lyrics) just before the input.
      quiet: span(marks.input - quietMs * 1000, marks.input),
      prepare: span(marks.input, start),
      slide: span(start, slideEnd),
      settle: span(slideEnd, slideEnd === null ? null : slideEnd + SETTLE_US),
    },
  }
}

/** Empty when the action did what it should; otherwise what is missing. */
export function problemsOf(row) {
  const out = []
  const m = row.marks ?? {}
  if (num(m.intent) === null) out.push('no intent mark')
  if (num(m.slideRun) === null && !row.tabChange) out.push('no slide')
  if (!row.tabChange && num(m.slideEnd) === null && num(m.slideCancel) === null)
    out.push('slide never ended')
  if (row.opens && num(m.contentReady) === null) out.push('content never ready')
  if (row.settledAs === false) out.push('did not settle as asked')
  return out
}
