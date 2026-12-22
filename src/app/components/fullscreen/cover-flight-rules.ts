/**
 * The cover's trip between the player bar and the fullscreen player (0.7.5),
 * as numbers only (tools/dev-rig/cover-flight-unit.mjs).
 *
 * One progress p moves everything: 0 is the player bar, 1 the fullscreen
 * player at rest. The sheet is (1 − p) of its height below its place, and the
 * picture's centre, side and visible corner radius are mixed by p. Timing is
 * Rimelight for Android 1.7.2's (AppRoot.kt, Theme.kt, BackMotion.kt).
 */

/** The whole trip, either way. */
export const TRAVEL_MS = 300
/** cubic-bezier(0.22, 1, 0.36, 1): fast away, soft landing. */
export const TRAVEL_CURVE = [0.22, 1, 0.36, 1] as const
export const FADE_IN_MS = 200
export const FADE_OUT_MS = 250
/** Compose's default for both fades. */
export const FADE_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)'
export const TRAVEL_EASING = `cubic-bezier(${TRAVEL_CURVE.join(', ')})`
/** The big cover's shadow arrives over the last 3 % of the way. */
export const LAND = 0.97

export interface Box {
  /** Centre and side, in CSS pixels of the window. */
  x: number
  y: number
  side: number
  /** The corner radius that is really visible (at most half the side). */
  radius: number
}

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

const mix = (a: number, b: number, p: number) => a + (b - a) * p
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

export function boxOf(r: Rect, radius: number): Box {
  const side = Math.min(r.width, r.height)
  return {
    x: r.left + r.width / 2,
    y: r.top + r.height / 2,
    side,
    radius: Math.min(radius, side / 2),
  }
}

/** The curve's value for an elapsed fraction (a CSS cubic-bezier). */
export function ease(
  t: number,
  [x1, y1, x2, y2] = TRAVEL_CURVE as readonly number[],
) {
  const x = clamp01(t)
  if (x === 0 || x === 1) return x
  const at = (a: number, b: number, s: number) =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3
  let lo = 0
  let hi = 1
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (at(x1, x2, mid) < x) lo = mid
    else hi = mid
  }
  return at(y1, y2, (lo + hi) / 2)
}

/** Progress `ms` into a trip that started at `from` and ends at `to`. */
export const progressAt = (ms: number, from: 0 | 1 | number, to: 0 | 1) =>
  mix(from, to, ease(ms / tripMs(from, to)))

/** A turned-round trip takes the part of the time its distance is. */
export const tripMs = (from: number, to: 0 | 1, full = TRAVEL_MS) =>
  full * Math.abs(to - from)

export function poseAt(bar: Box, full: Box, p: number) {
  const side = mix(bar.side, full.side, p)
  return {
    x: mix(bar.x, full.x, p),
    y: mix(bar.y, full.y, p),
    side,
    /** Of the picture laid out at its fullscreen size. */
    scale: side / full.side,
    radius: mix(bar.radius, full.radius, p),
    shadow: clamp01((p - LAND) / (1 - LAND)),
  }
}

/** The transform for progress p: laid out at the origin at full size. */
export function transformAt(bar: Box, full: Box, p: number) {
  const { x, y, scale } = poseAt(bar, full, p)
  const h = full.side / 2
  return `translate(${(x - h).toFixed(4)}px, ${(y - h).toFixed(4)}px) scale(${scale.toFixed(6)})`
}

const STEPS = 24

/**
 * Corner keyframes for a trip from p = `from` to `to`. The picture is scaled,
 * so its own radius is the visible one divided by the scale; that isn't a
 * straight line in p, hence the steps. The trip's easing is on the whole
 * animation, so the offsets are plain distance.
 */
export function cornerFrames(bar: Box, full: Box, from: number, to: 0 | 1) {
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const { radius, scale } = poseAt(bar, full, mix(from, to, i / STEPS))
    return {
      offset: i / STEPS,
      borderRadius: `${(radius / scale).toFixed(3)}px`,
    }
  })
}

/** Opacity keyframes of something that depends on p, by plain distance. */
export function opacityFrames(
  from: number,
  to: 0 | 1,
  opacity: (p: number) => number,
  turns: number[],
) {
  const span = to - from
  const at = new Set([0, 1])
  for (const p of turns) {
    const o = span === 0 ? 0 : (p - from) / span
    if (o > 0 && o < 1) at.add(o)
  }
  return [...at]
    .sort((a, b) => a - b)
    .map((offset) => ({
      offset,
      opacity: opacity(mix(from, to, offset)),
    }))
}

/**
 * The small picture (drawn at the bar's size) covers the big one while the
 * picture is about as small as it: shrinking the big one that far would
 * shimmer, and it would change look as it lands in the bar.
 */
export function smallOpacity(bar: Box, full: Box) {
  const pFor = (side: number) =>
    clamp01((side - bar.side) / Math.max(1, full.side - bar.side))
  const a = pFor(bar.side * 1.5)
  const b = Math.max(a + 0.01, pFor(bar.side * 3))
  return {
    turns: [a, b],
    at: (p: number) => (p <= a ? 1 : p >= b ? 0 : 1 - (p - a) / (b - a)),
  }
}

/** Why a cover doesn't travel; null when it does. */
export type StayReason =
  | 'reduced-motion'
  | 'no-song'
  | 'missing-art'
  | 'live-art'
  | 'not-decoded'
  | 'other-song'
  | 'bar-hidden'
  | 'cover-hidden'

export function whyStay(o: {
  still: boolean
  coverArt?: string
  live: boolean
  decoded: boolean
  sameArt: boolean
  bar: Rect | null
  full: Rect | null
  view: { width: number; height: number }
}): StayReason | null {
  const seen = (r: Rect | null) =>
    Boolean(
      r &&
        r.width > 1 &&
        r.height > 1 &&
        r.left >= -1 &&
        r.top >= -1 &&
        r.left + r.width <= o.view.width + 1 &&
        r.top + r.height <= o.view.height + 1,
    )
  if (o.still) return 'reduced-motion'
  if (!o.coverArt) return 'missing-art'
  if (o.live) return 'live-art'
  if (!o.decoded) return 'not-decoded'
  if (!o.sameArt) return 'other-song'
  if (!seen(o.bar)) return 'bar-hidden'
  if (!seen(o.full)) return 'cover-hidden'
  return null
}
