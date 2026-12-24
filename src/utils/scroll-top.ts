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
    },
    // Before every listener of the element itself.
    { capture: true, passive: true },
  )

/** Both for use inside a scroll listener of `el`. */
export const scrollSpeed = (el: Element) => places.get(el)?.speed ?? 0
export const scrolledTo = (el: Element) => places.get(el)?.top ?? el.scrollTop
