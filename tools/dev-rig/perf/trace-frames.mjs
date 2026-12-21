// Main-thread work per frame from a Chromium trace (devtools.timeline
// categories), for perf/scenarios.mjs (0.7.1).
//
// The renderer's main thread (CrRendererMain) is split into frame intervals
// at each BeginMainThreadFrame. Every complete event's *self* time (its
// duration minus its children's) is put in one of script / style / layout /
// paint / other by its name, and added to the interval it started in. Per
// interval "work" = script + style + layout + paint.

const SCRIPT = new Set([
  'FunctionCall',
  'EvaluateScript',
  'v8.compile',
  'v8.compileModule',
  'v8.evaluateModule',
  'v8.produceCache',
  'V8.CompileCode',
  'TimerFire',
  'FireAnimationFrame',
  'FireIdleCallback',
  'EventDispatch',
  'RunMicrotasks',
  'XHRReadyStateChange',
  'XHRLoad',
  'MajorGC',
  'MinorGC',
  'V8.GC_SCAVENGER',
  'V8.GC_MARK_COMPACTOR',
  'V8.GCScavenger',
  'V8.GCFinalizeMC',
  'V8.GCIncrementalMarking',
  'ResizeObserverController::BroadcastObservations',
  'HandlePostMessage',
  'ParseHTML',
])
const STYLE = new Set([
  'UpdateLayoutTree',
  'RecalculateStyles',
  'ParseAuthorStyleSheet',
  'ScheduleStyleRecalculation',
  'StyleInvalidatorInvalidationTracking',
])
const LAYOUT = new Set([
  'Layout',
  'IntersectionObserverController::computeIntersections',
  'UpdateLayout',
])
const PAINT = new Set([
  'Paint',
  'PrePaint',
  'Layerize',
  'UpdateLayer',
  'UpdateLayerTree',
  'CompositeLayers',
  'Commit',
  'PaintImage',
  'Decode Image',
  'Decode LazyPixelRef',
  'ImageDecodeTask',
  'Draw LazyPixelRef',
  'PaintSetup',
])

export function categoryOf(name) {
  if (SCRIPT.has(name) || name.startsWith('V8.GC')) return 'script'
  if (STYLE.has(name)) return 'style'
  if (LAYOUT.has(name)) return 'layout'
  if (PAINT.has(name)) return 'paint'
  return 'other'
}

/** The renderer main thread with the most events: { pid, tid } or null. */
export function rendererMain(events) {
  const names = new Map()
  for (const e of events)
    if (
      e.ph === 'M' &&
      e.name === 'thread_name' &&
      e.args?.name === 'CrRendererMain'
    )
      names.set(`${e.pid}:${e.tid}`, { pid: e.pid, tid: e.tid, n: 0 })
  for (const e of events) {
    const k = names.get(`${e.pid}:${e.tid}`)
    if (k) k.n++
  }
  let best = null
  for (const v of names.values()) if (!best || v.n > best.n) best = v
  return best
}

function quantile(sorted, q) {
  if (!sorted.length) return 0
  return sorted[
    Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))
  ]
}

const r1 = (x) => Math.round(x * 10) / 10

/**
 * events: the trace's events (Tracing.dataCollected values).
 * Returns per-frame stats and counters (ms; counts are plain numbers).
 */
export function framesFromTrace(events) {
  const main = rendererMain(events)
  if (!main) return null
  const mine = events.filter((e) => e.pid === main.pid && e.tid === main.tid)
  const frameStarts = mine
    .filter((e) => e.name === 'BeginMainThreadFrame')
    .map((e) => e.ts)
    .sort((a, b) => a - b)
  // Complete events, with B/E pairs turned into complete ones.
  const complete = []
  const open = []
  for (const e of mine) {
    if (e.ph === 'X' && e.dur != null)
      complete.push({ name: e.name, ts: e.ts, dur: e.dur, args: e.args })
    else if (e.ph === 'B') open.push(e)
    else if (e.ph === 'E') {
      const b = open.pop()
      if (b)
        complete.push({
          name: b.name,
          ts: b.ts,
          dur: e.ts - b.ts,
          args: { ...b.args, ...e.args },
        })
    }
  }
  complete.sort((a, b) => a.ts - b.ts || b.dur - a.dur)
  // Self times through a stack of open events.
  const self = complete.map((e) => e.dur)
  const stack = []
  for (let i = 0; i < complete.length; i++) {
    const e = complete[i]
    while (
      stack.length &&
      complete[stack[stack.length - 1]].ts +
        complete[stack[stack.length - 1]].dur <=
        e.ts
    )
      stack.pop()
    if (stack.length) self[stack[stack.length - 1]] -= e.dur
    stack.push(i)
  }
  const nF = Math.max(1, frameStarts.length)
  const per = Array.from({ length: nF }, () => ({
    script: 0,
    style: 0,
    layout: 0,
    paint: 0,
    other: 0,
  }))
  const totals = { script: 0, style: 0, layout: 0, paint: 0, other: 0 }
  const counters = {
    styleRecalcs: 0,
    styleElements: 0,
    layouts: 0,
    layoutObjects: 0,
    paints: 0,
    rafCallbacks: 0,
    timers: 0,
  }
  // Index of the last frame start at or before ts (binary search).
  const frameOf = (ts) => {
    let lo = 0
    let hi = frameStarts.length - 1
    let ans = 0
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (frameStarts[mid] <= ts) {
        ans = mid
        lo = mid + 1
      } else hi = mid - 1
    }
    return ans
  }
  const byName = {}
  // 0.7.4: per-frame event names, for finding which frame is heavy and why.
  const perNames = Array.from({ length: nF }, () => ({}))
  for (let i = 0; i < complete.length; i++) {
    const e = complete[i]
    const c = categoryOf(e.name)
    const ms = Math.max(0, self[i]) / 1000
    byName[e.name] = (byName[e.name] ?? 0) + ms
    const pn = perNames[frameOf(e.ts)]
    pn[e.name] = (pn[e.name] ?? 0) + ms
    per[frameOf(e.ts)][c] += ms
    totals[c] += ms
    if (e.name === 'UpdateLayoutTree') {
      counters.styleRecalcs++
      counters.styleElements +=
        e.args?.elementCount ?? e.args?.data?.elementCount ?? 0
    } else if (e.name === 'Layout') {
      counters.layouts++
      counters.layoutObjects += e.args?.beginData?.dirtyObjects ?? 0
    } else if (e.name === 'Paint') counters.paints++
    else if (e.name === 'FireAnimationFrame') counters.rafCallbacks++
    else if (e.name === 'TimerFire') counters.timers++
  }
  const work = per.map((f) => f.script + f.style + f.layout + f.paint)
  const sorted = [...work].sort((a, b) => a - b)
  const cat = (k) => {
    const s = per.map((f) => f[k]).sort((a, b) => a - b)
    return {
      p99: r1(quantile(s, 0.99)),
      worst: r1(s[s.length - 1] ?? 0),
      total: r1(totals[k]),
    }
  }
  const perFrame = per.map((f, i) => ({
    ts: frameStarts[i] ?? 0,
    work: r1(f.script + f.style + f.layout + f.paint),
    ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, r1(v)])),
    top: Object.entries(perNames[i])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k, v]) => `${k} ${r1(v)}`),
  }))
  return {
    perFrame,
    frames: frameStarts.length,
    work: {
      p99: r1(quantile(sorted, 0.99)),
      worst: r1(sorted[sorted.length - 1] ?? 0),
      total: r1(work.reduce((a, b) => a + b, 0)),
    },
    script: cat('script'),
    style: cat('style'),
    layout: cat('layout'),
    paint: cat('paint'),
    other: { total: r1(totals.other) },
    counters,
    // Main-thread self time by event name, the biggest first.
    top: Object.fromEntries(
      Object.entries(byName)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 14)
        .map(([k, v]) => [k, r1(v)]),
    ),
  }
}
