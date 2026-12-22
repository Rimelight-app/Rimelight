import {
  FADE_EASING,
  FADE_IN_MS,
  FADE_OUT_MS,
  TRAVEL_EASING,
  tripMs,
} from './cover-flight-rules'
import { fly, landFlight, stopFlight } from './cover-flight'

/**
 * The fullscreen player's slide (0.7.5): the only thing that moves the sheet.
 * It starts the travelling cover (cover-flight.ts) in the same task with the
 * same duration and curve, so the browser runs both from the same frame.
 *
 * Pressing the other way half-way turns round from where the sheet is, in the
 * time that part of the way takes. A generation number makes a late "finished"
 * of an earlier trip harmless.
 */
const place = (p: number) => `translate3d(0, ${((1 - p) * 100).toFixed(4)}%, 0)`

export function createSheetMotion(onArrive: (to: 0 | 1) => void) {
  let sheet: HTMLElement | null = null
  let slide: Animation | null = null
  let fade: Animation | null = null
  let trip = { from: 0, to: 0 as 0 | 1 }
  let rest: 0 | 1 = 0
  let generation = 0
  let timer = 0

  const progress = () => {
    if (!slide) return rest
    const done = slide.effect?.getComputedTiming().progress ?? 0
    return trip.from + (trip.to - trip.from) * done
  }
  const park = (to: 0 | 1) => {
    rest = to
    if (sheet) {
      sheet.style.transform = to ? '' : place(0)
      sheet.style.opacity = to ? '' : '0'
    }
    slide?.cancel()
    fade?.cancel()
    slide = null
    fade = null
  }
  const arrive = (g: number) => {
    if (g !== generation || !slide) return
    window.clearTimeout(timer)
    const { to } = trip
    park(to)
    landFlight(to)
    onArrive(to)
  }

  return {
    /** The sheet has been put in the page (closed, out of sight), or gone. */
    attach(node: HTMLElement | null) {
      generation++
      window.clearTimeout(timer)
      if (!node) {
        stopFlight('player gone')
        slide?.cancel()
        fade?.cancel()
        slide = null
        fade = null
        rest = 0
      }
      sheet = node
      if (node) park(0)
    },
    progress,
    moving: () => slide !== null,
    go(to: 0 | 1, { still }: { still: boolean }) {
      if (!sheet || (slide ? trip.to === to : rest === to)) return
      const g = ++generation
      window.clearTimeout(timer)
      const from = progress()
      if (still) {
        // Reduced motion: there, at once, also from half-way.
        slide ??= sheet.animate([], 0)
        trip = { from, to }
        stopFlight('reduced motion')
        fly({ from, to }, { still, sheetShift: 0 })
        arrive(g)
        return
      }
      const opacity = Number(getComputedStyle(sheet).opacity)
      const last = [slide, fade]
      const ms = tripMs(from, to)
      trip = { from, to }
      slide = sheet.animate(
        [{ transform: place(from) }, { transform: place(to) }],
        { duration: ms, easing: TRAVEL_EASING, fill: 'both' },
      )
      fade = sheet.animate([{ opacity }, { opacity: to }], {
        duration: tripMs(from, to, to ? FADE_IN_MS : FADE_OUT_MS),
        easing: FADE_EASING,
        fill: 'both',
      })
      fly({ from, to }, { still, sheetShift: (1 - from) * sheet.offsetHeight })
      for (const a of last) a?.cancel()
      slide.finished.then(
        () => arrive(g),
        () => undefined,
      )
      // A hidden window may never report the end.
      timer = window.setTimeout(() => arrive(g), ms + 500)
    },
    /** Reduced motion turned on half-way: finish where it was going. */
    finish() {
      if (slide) arrive(generation)
    },
  }
}
