import {
  defaultRangeExtractor,
  type Range,
  type Virtualizer,
} from '@tanstack/react-virtual'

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

/** For use inside a scroll listener of `el`. */
export const scrolledTo = (el: Element) => places.get(el)?.top ?? el.scrollTop

/**
 * The compositor moves a list without waiting for the page (index.css), so
 * in a fast scroll it can get to rows that aren't there yet. The faster it
 * goes, the further ahead they are drawn: as far as it gets in this time.
 */
const LEAD_MS = 100
/** But never more than one screen: drawing them takes time, too. */
const LEAD_SCREENS = 1

/** `rangeExtractor` of a list whose rows are `size()` pixels high. */
export const withLead =
  (list: () => Element | null, size: () => number) => (range: Range) => {
    const el = list()
    const speed = (el && places.get(el)?.speed) || 0
    if (!el || !speed) return defaultRangeExtractor(range)
    const most = LEAD_SCREENS * window.innerHeight
    const lead = Math.ceil(
      Math.min(Math.abs(speed) * LEAD_MS, most) / Math.max(1, size()),
    )
    return defaultRangeExtractor({
      ...range,
      startIndex: Math.max(0, range.startIndex - (speed < 0 ? lead : 0)),
      endIndex: Math.min(
        range.count - 1,
        range.endIndex + (speed > 0 ? lead : 0),
      ),
    })
  }

/** As the virtualizer does it by itself, with the position from above. */
export function observeScrollTop<S extends Element, I extends Element>(
  list: Virtualizer<S, I>,
  changed: (top: number, scrolling: boolean) => void,
) {
  const el = list.scrollElement
  if (!el) return
  let timer = 0
  const scrolled = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(
      () => changed(el.scrollTop, false),
      list.options.isScrollingResetDelay,
    )
    changed(scrolledTo(el), true)
  }
  el.addEventListener('scroll', scrolled, { passive: true })
  return () => {
    window.clearTimeout(timer)
    el.removeEventListener('scroll', scrolled)
  }
}
