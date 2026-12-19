/**
 * Frame statistics for Performance info (0.7.1): pure functions, so the
 * overlay and the unit checks (tools/dev-rig/frame-stats-unit.mjs) share them.
 * No imports: Node runs this file directly.
 */

/** A frame is late when it took over this many refresh intervals. */
export const LATE_FACTOR = 1.5

/** Common display refresh rates, to snap a measured rate to. */
const COMMON_HZ = [
  48, 50, 59.94, 60, 72, 75, 90, 100, 120, 144, 165, 170, 180, 200, 240, 280,
  360,
]

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return Number.NaN
  const i = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(q * sorted.length) - 1),
  )
  return sorted[i]
}

/**
 * The display's refresh interval (ms) from frame intervals: the 25th
 * percentile, so late frames (which are only ever longer) don't pull it up.
 * Snapped to a common rate when within 3 %. NaN with fewer than 10 frames.
 */
export function refreshIntervalFrom(intervals: number[]) {
  const iv = intervals.filter((x) => x > 1 && x < 100).sort((a, b) => a - b)
  if (iv.length < 10) return Number.NaN
  const ms = quantile(iv, 0.25)
  const hz = 1000 / ms
  let best = 0
  for (const c of COMMON_HZ)
    if (
      Math.abs(hz - c) / c < 0.03 &&
      (!best || Math.abs(hz - c) < Math.abs(hz - best))
    )
      best = c
  return best ? 1000 / best : ms
}

export interface FrameStats {
  frames: number
  /** % of frames that came within LATE_FACTOR × the refresh interval. */
  onTimePct: number
  /** Median, 95th- and 99th-percentile frame time (ms). */
  median: number
  p95: number
  p99: number
  /**
   * Refresh intervals that passed without a new frame, estimated from the
   * gaps (a 3-interval gap = 2 missed). With variable refresh this is only an
   * estimate.
   */
  missed: number
  worst: number
  late: number
}

export function frameStats(intervals: number[], refreshMs: number): FrameStats {
  const n = intervals.length
  if (!n || !(refreshMs > 0))
    return {
      frames: n,
      onTimePct: Number.NaN,
      median: Number.NaN,
      p95: Number.NaN,
      p99: Number.NaN,
      missed: 0,
      worst: Number.NaN,
      late: 0,
    }
  const limit = refreshMs * LATE_FACTOR
  let late = 0
  let worst = 0
  let missed = 0
  for (const x of intervals) {
    if (x > limit) late++
    if (x > worst) worst = x
    missed += Math.max(0, Math.round(x / refreshMs) - 1)
  }
  const sorted = [...intervals].sort((a, b) => a - b)
  return {
    frames: n,
    onTimePct: ((n - late) / n) * 100,
    median: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    p99: quantile(sorted, 0.99),
    missed,
    worst,
    late,
  }
}

/** "200 Hz", "59.94 Hz". */
export function formatHz(refreshMs: number) {
  if (!(refreshMs > 0)) return '…'
  const hz = 1000 / refreshMs
  return `${Math.abs(hz - Math.round(hz)) < 0.05 ? Math.round(hz) : hz.toFixed(2)} Hz`
}

/** Where a long animation frame's longest script came from, in one line. */
export function loafCulprit(
  scripts: {
    duration: number
    invoker?: string
    sourceFunctionName?: string
    sourceURL?: string
    sourceCharPosition?: number
  }[],
) {
  if (!scripts.length) return 'style, layout or paint (no script)'
  const s = [...scripts].sort((a, b) => b.duration - a.duration)[0]
  const file = (s.sourceURL ?? '').split(/[?#]/)[0].split('/').pop() || ''
  // An invoker can be a whole URL (a script's or an image's, with a server
  // address and sign-in parameters): only its file name goes in the report.
  const fn = (s.sourceFunctionName || s.invoker || 'script').replace(
    /\b[a-z][\w+.-]*:\/\/[^\s)'"]*/gi,
    (u) => u.split(/[?#]/)[0].split('/').pop() || 'url',
  )
  const pos =
    s.sourceCharPosition != null && s.sourceCharPosition >= 0
      ? `:${s.sourceCharPosition}`
      : ''
  return `${fn}${file ? ` (${file}${pos})` : ''} ${Math.round(s.duration)} ms`
}

/** Bounded time-ordered intervals, with a separate session count. */
export class FrameWindow {
  private readonly data: Float64Array
  total = 0

  constructor(capacity: number) {
    this.data = new Float64Array(capacity)
  }
  clear() {
    this.total = 0
  }
  push(ms: number) {
    this.data[this.total++ % this.data.length] = ms
  }
  values() {
    const n = Math.min(this.total, this.data.length)
    const result = new Array<number>(n)
    for (let i = 0; i < n; i++)
      result[i] = this.data[(this.total - n + i) % this.data.length]
    return result
  }
}
