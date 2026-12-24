/**
 * Where a list is scrolled to, read once per scroll event and before anybody
 * changes the page (0.8.0). Reading `scrollTop` after a change makes the
 * browser style and lay out everything at once, and again for the frame: the
 * list redraws its rows in the event, and whoever read it after that paid.
 */
interface Place {
  top: number
  at: number
  /** Pixels per millisecond, down is positive. */
  speed: number
}
const places = new WeakMap<EventTarget, Place>()

/** Faster than this (pixels per millisecond) nobody can make out a cover: it
 * is in view for a tenth of a second. A fast spin of the wheel is about 5. */
const FLYING = 8
/** A list that stands still, also while its scrollbar is held, is calm. */
const CALM_MS = 80
let flying = false
let calmTimer: ReturnType<typeof setTimeout> | undefined
let calmFrame = 0
const waiting = new Set<() => void>()
function fly(on: boolean) {
  clearTimeout(calmTimer)
  cancelAnimationFrame(calmFrame)
  // One frame more: after a long block the timer comes before the next step
  // of a scroll that is still going on, which then calls it off.
  if (on)
    calmTimer = setTimeout(() => {
      calmFrame = requestAnimationFrame(() => fly(false))
    }, CALM_MS)
  if (flying === on) return
  flying = on
  if (on) return
  const now = [...waiting]
  waiting.clear()
  for (const work of now) work()
}
/** Is a list being scrolled so fast that covers aren't worth loading? */
export const flyingPast = () => flying
/** Does `work` as soon as that is over. Returns the way to call it off. */
export function whenCalm(work: () => void) {
  waiting.add(work)
  return () => {
    waiting.delete(work)
  }
}
if (typeof document !== 'undefined')
  document.addEventListener(
    'scroll',
    ({ target, timeStamp }) => {
      if (!(target instanceof Element)) return
      const last = places.get(target)
      const top = target.scrollTop
      const ms = last ? timeStamp - last.at : Number.POSITIVE_INFINITY
      // The first step after a pause says nothing about the speed.
      const speed = last && ms > 0 && ms < 150 ? (top - last.top) / ms : 0
      places.set(target, { top, at: timeStamp, speed })
      fly(Math.abs(speed) > FLYING)
    },
    // Before every listener of the element itself.
    { capture: true, passive: true },
  )

/** Both for use inside a scroll listener of `el`. */
export const scrollSpeed = (el: Element) => places.get(el)?.speed ?? 0
export const scrolledTo = (el: Element) => places.get(el)?.top ?? el.scrollTop
