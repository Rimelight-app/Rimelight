/**
 * The playback clock (0.7.1): where playback is right now, between the
 * engine's reports. The built-in engine reports the time about 4 times a
 * second, mpv at most every 200 ms, and the player store keeps whole seconds;
 * the progress bars and synced lyrics need the time at the screen's refresh
 * rate. Pure (no imports), so tools/dev-rig/playback-clock-unit.mjs runs it
 * under plain Node.
 *
 * The clock is a run of segments. A segment starts at wall time `at` (ms) at
 * playback position `from` (s) and moves at `rate` (playback seconds per
 * second; 0 while paused). For the first `adjustMs` it moves `adjust` s/s
 * faster or slower than that, which is how a small difference from a report
 * is taken out smoothly: a little faster when behind, a little slower when
 * ahead — never backwards. Only a real jump (a seek, a song change, a report
 * far away) moves it back, at once.
 */

export interface ClockSegment {
  /** Wall time (ms, performance.now()) the segment starts. */
  at: number
  /** Playback position at `at` (seconds). */
  from: number
  /** Playback seconds per second (0 = not moving). */
  rate: number
  /** Extra speed during the first adjustMs (s/s, can be negative). */
  adjust: number
  adjustMs: number
  /** True when this segment began with a jump (seek, song change). */
  jumped: boolean
  /** Changes with every new segment. */
  seq: number
}

export interface ClockReport {
  /** The engine's position (seconds). */
  time: number
  /** Playing (not paused, not waiting for data). */
  playing: boolean
  /** Playback rate (1 = normal). */
  rate: number
  /** Wall time of the report (ms, performance.now()). */
  now: number
  /** A seek or a song change: go there at once, even backwards. */
  jump?: boolean
}

/** Differences smaller than this are left alone (s). */
export const DEADBAND_S = 0.03
/** A report this far ahead or behind is taken as a jump (s). */
export const JUMP_S = 1
/** Being ahead of a report by more than this is taken as a jump back (s). */
export const AHEAD_MAX_S = 0.3
/** A difference is taken out over this long (ms). */
export const ADJUST_MS = 1000

export const STOPPED: ClockSegment = {
  at: 0,
  from: 0,
  rate: 0,
  adjust: 0,
  adjustMs: 0,
  jumped: true,
  seq: 0,
}

/** Position of segment `s` at wall time `now` (ms). */
export function positionAt(s: ClockSegment, now: number): number {
  const dt = Math.max(0, now - s.at) / 1000
  const adj = Math.min(dt, s.adjustMs / 1000) * s.adjust
  return s.from + s.rate * dt + adj
}

/** Speed of segment `s` at wall time `now` (s/s). */
export function speedAt(s: ClockSegment, now: number): number {
  return s.rate + (now - s.at < s.adjustMs ? s.adjust : 0)
}

/**
 * Wall time (ms) when segment `s` reaches `target` seconds, or Infinity
 * when it never does (paused, or already past it: then it's `now`).
 */
export function timeToReach(
  s: ClockSegment,
  target: number,
  now: number,
): number {
  const pos = positionAt(s, now)
  if (pos >= target) return now
  const end = s.at + s.adjustMs
  if (now < end) {
    const v = s.rate + s.adjust
    const atEnd = positionAt(s, end)
    if (atEnd >= target)
      return v > 0 ? now + ((target - pos) / v) * 1000 : Infinity
    return s.rate > 0 ? end + ((target - atEnd) / s.rate) * 1000 : Infinity
  }
  return s.rate > 0 ? now + ((target - pos) / s.rate) * 1000 : Infinity
}

/**
 * The clock's next segment after a report, or null when nothing changes
 * (the report agrees with the clock within DEADBAND_S).
 */
export function nextSegment(
  s: ClockSegment,
  r: ClockReport,
): ClockSegment | null {
  const rate = r.playing ? Math.max(0, r.rate) : 0
  const seq = s.seq + 1
  const jumpTo = (time: number): ClockSegment => ({
    at: r.now,
    from: Math.max(0, time),
    rate,
    adjust: 0,
    adjustMs: 0,
    jumped: true,
    seq,
  })
  if (r.jump) return jumpTo(r.time)
  const cur = positionAt(s, r.now)
  const diff = r.time - cur // > 0: the clock is behind
  if (diff > JUMP_S || diff < -AHEAD_MAX_S) return jumpTo(r.time)

  const moving = s.rate > 0
  if (!r.playing) {
    // Stopping: stay where the bar is when it's at or a little ahead of the
    // report (mpv's last report can be 200 ms old); go forward to the
    // report when behind.
    if (!moving && Math.abs(diff) < DEADBAND_S) return null
    return {
      at: r.now,
      from: Math.max(cur, r.time),
      rate: 0,
      adjust: 0,
      adjustMs: 0,
      jumped: false,
      seq,
    }
  }
  const rateChanged = Math.abs(s.rate - rate) > 1e-6
  if (!rateChanged && Math.abs(diff) < DEADBAND_S && speedAt(s, r.now) === rate)
    return null
  if (Math.abs(diff) < DEADBAND_S)
    return {
      at: r.now,
      from: cur,
      rate,
      adjust: 0,
      adjustMs: 0,
      jumped: false,
      seq,
    }
  // Take the difference out over ADJUST_MS; when ahead, never slower than
  // 10 % of the rate (so it never stands still or goes back).
  let adjust = diff / (ADJUST_MS / 1000)
  let adjustMs = ADJUST_MS
  if (rate + adjust < rate * 0.1) {
    adjust = rate * 0.1 - rate
    adjustMs = (diff / adjust) * 1000
  }
  return { at: r.now, from: cur, rate, adjust, adjustMs, jumped: false, seq }
}

/**
 * Keyframes for an element that shows the position as a fraction of
 * `duration`, from wall time `now` to the end of the song: [offset, fraction]
 * pairs (offset 0..1 of the returned duration in ms). Linear between them.
 * duration 0 / unknown: nothing to animate (null).
 */
export function progressKeyframes(
  s: ClockSegment,
  duration: number,
  now: number,
): { frames: [number, number][]; ms: number } | null {
  if (!(duration > 0)) return null
  const clamp = (x: number) => Math.min(1, Math.max(0, x / duration))
  const pos = positionAt(s, now)
  if (s.rate <= 0 || pos >= duration)
    return {
      frames: [
        [0, clamp(pos)],
        [1, clamp(pos)],
      ],
      ms: 0,
    }
  const points: [number, number][] = [[0, pos]]
  const adjEnd = s.at + s.adjustMs
  let t = 0
  if (now < adjEnd) {
    const v = s.rate + s.adjust
    const left = (adjEnd - now) / 1000
    const p1 = pos + v * left
    if (p1 >= duration) {
      t = ((duration - pos) / v) * 1000
      points.push([t, duration])
      return toFrames(points, clamp)
    }
    t = left * 1000
    points.push([t, p1])
  }
  const [, last] = points[points.length - 1]
  t += ((duration - last) / s.rate) * 1000
  points.push([t, duration])
  return toFrames(points, clamp)
}

type ProgressFrames = NonNullable<ReturnType<typeof progressKeyframes>>

/** How many whole pixels a bar of `px` pixels moves between two frames. */
export const pixelSteps = (from: number, to: number, px: number) =>
  Math.round(Math.abs(to - from) * px)

/** Pixels per second at the fastest. */
export const pixelSpeed = ({ frames, ms }: ProgressFrames, px: number) =>
  Math.max(
    0,
    ...frames.slice(1).map(([offset, f], i) => {
      const [before, from] = frames[i]
      const seconds = ((offset - before) * ms) / 1000
      return seconds > 0 ? (Math.abs(f - from) * px) / seconds : 0
    }),
  )

/**
 * Where a bar that moves in whole pixels is after `at` ms, and in how many ms
 * it moves next (null: never again). The same places at the same moments as
 * CSS `steps(n, jump-end)` with one step per pixel between two frames.
 */
export function pixelAt(
  { frames, ms }: ProgressFrames,
  px: number,
  at: number,
): { fraction: number; next: number | null } {
  for (let i = 1; i < frames.length; i++) {
    const [start, from] = frames[i - 1]
    const [end, to] = frames[i]
    if (at >= end * ms) continue
    const steps = pixelSteps(from, to, px)
    const length = (end - start) * ms
    if (!steps) return { fraction: from, next: end * ms - at }
    // A hair more: a timer that comes exactly on the step has reached it.
    const done = Math.floor(((at - start * ms) / length) * steps + 1e-6)
    return {
      fraction: from + (done / steps) * (to - from),
      next: start * ms + ((done + 1) / steps) * length - at,
    }
  }
  return { fraction: frames[frames.length - 1][1], next: null }
}

function toFrames(points: [number, number][], clamp: (x: number) => number) {
  const ms = points[points.length - 1][0]
  return {
    ms,
    frames: points.map(
      ([t, p]) => [ms > 0 ? t / ms : 0, clamp(p)] as [number, number],
    ),
  }
}
