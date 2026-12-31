import {
  type RefObject,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { followPage } from '@/app/components/glass/page-glide'
import { runningGlide } from '@/app/components/glass/running-glide'
import { scrolledTo, scrollSpeed } from '@/utils/scroll-top'
import {
  moveRows,
  poolSize,
  type RowRules,
  type RowView,
  type RowWindow,
  rowsInView,
} from './rows'

const NONE: RowWindow = { first: 0, last: -1 }

/** What each list shows right now, for its own covers (cover.tsx). */
const inView = new WeakMap<Element, () => RowWindow>()

/** Is the row around `el` in view? Asks no layout. Unknown counts as yes. */
export function rowInView(el: Element) {
  const row = el.closest<HTMLElement>('[data-row-index]')
  const seen = row?.parentElement && inView.get(row.parentElement)?.()
  if (!row || !seen) return true
  const index = Number(row.dataset.rowIndex)
  return index >= seen.first && index <= seen.last
}

/** The next records are asked for while this much of the list is left. */
const NEAR_END_PX = 3000

interface UseRows extends RowRules {
  /**
   * There is more to load: called again and again while a scroll is near the
   * end, so it must do nothing while it is loading. Until 0.7.5 a list only
   * asked once the scroll had paused.
   */
  more?: () => void
  /** The element that scrolls. */
  scroller: () => HTMLElement | null
  /**
   * The list is being held in place while its page changes its width: where it
   * is says nothing until it has settled and calls `placed`.
   */
  held?: () => boolean
  /** The box the rows are placed in. Each row carries its number: data-row-index. */
  box: RefObject<HTMLElement | null>
}

export interface Rows {
  /**
   * The rows to draw, in the order of their elements: a row keeps its place in
   * the document when it moves in the list, which costs far less than taking
   * it out and putting it in again. So the box needs `reading-flow:
   * source-order` and each row its `reading-order`, for the keyboard and
   * screen readers.
   */
  rows: number[]
  /** `index % pool` is the key of a row: the same element for the next one. */
  pool: number
  /** The list moved itself: draws the rows for that place now. */
  placed: () => void
  /** The same without drawing: a render with other sizes follows. */
  look: () => void
  /** Where the first row is while the list is at its top, pixels. */
  start: () => number
  /** What part of the rows is in view, pixels. Asks no layout. */
  view: () => { top: number; height: number }
}

function byElement({ first, last }: RowWindow, pool: number) {
  const rows: number[] = []
  for (let element = 0; element < pool; element++) {
    const row = first + ((((element - first) % pool) + pool) % pool)
    if (row <= last) rows.push(row)
  }
  return rows
}

/** Follows the scrolling of a list and says which rows to draw. */
export function useRows({
  scroller,
  box,
  held,
  more,
  ...rules
}: UseRows): Rows {
  const { count, size, ahead, behind } = rules
  const latest = useRef(rules)
  latest.current = rules
  const heldRef = useRef(held)
  heldRef.current = held
  const moreRef = useRef(more)
  moreRef.current = more
  /** Read once and then told by observers: never measured while scrolling. */
  const view = useRef({ top: 0, height: window.innerHeight, start: 0 })
  const [first] = useState(() =>
    moveRows(NONE, { top: 0, height: window.innerHeight, speed: 0 }, rules),
  )
  const drawnRef = useRef(first)
  const [, draw] = useState(first)

  const look = useCallback(
    (speed: number) => {
      const v = view.current
      const at: RowView = { top: v.top - v.start, height: v.height, speed }
      const now = drawnRef.current
      const next = moveRows(now, at, latest.current)
      if (next.first === now.first && next.last === now.last) return false
      drawnRef.current = next
      // The keyboard's place goes with its row; it must not land on the
      // record that takes the element over.
      const focused = document.activeElement
      const row =
        focused instanceof HTMLElement && box.current?.contains(focused)
          ? Number(
              focused.closest<HTMLElement>('[data-row-index]')?.dataset
                .rowIndex,
            )
          : Number.NaN
      if (row < next.first || row > next.last) (focused as HTMLElement).blur()
      draw(next)
      return true
    },
    [box],
  )

  const readRef = useRef(() => undefined as void)

  // More or fewer records, or other row heights: before this render is drawn.
  const shape = `${count} ${size} ${rules.least} ${ahead} ${behind}`
  const lastShape = useRef(shape)
  if (lastShape.current !== shape) {
    lastShape.current = shape
    const v = view.current
    drawnRef.current = moveRows(
      drawnRef.current,
      { top: v.top - v.start, height: v.height, speed: 0 },
      rules,
    )
  }
  const shown = drawnRef.current

  // biome-ignore lint/correctness/useExhaustiveDependencies: an empty list has no box
  useLayoutEffect(() => {
    const el = scroller()
    const list = box.current
    if (!list) return
    if (!el) {
      // Nothing scrolls here: all of it.
      drawnRef.current = { first: 0, last: latest.current.count - 1 }
      draw(drawnRef.current)
      return
    }
    readRef.current = () => {
      const v = view.current
      v.top = el.scrollTop
      v.height = el.clientHeight
      v.start =
        list.getBoundingClientRect().top -
        el.getBoundingClientRect().top +
        v.top
    }
    const measure = () => {
      // Beside the panel things aren't where they look to be: at its end.
      if (heldRef.current?.() || runningGlide().length) return
      readRef.current()
      look(0)
    }
    measure()
    inView.set(list, () => {
      const v = view.current
      return rowsInView(
        { top: v.top - v.start, height: v.height },
        latest.current,
      )
    })
    const scrolled = () => {
      view.current.top = scrolledTo(el)
      const speed = scrollSpeed(el)
      // In this frame: the rows have to be there when it is drawn.
      flushSync(() => look(speed))
      const { count, size } = latest.current
      const v = view.current
      const left = v.start + count * size - v.top - v.height
      if (left < Math.max(NEAR_END_PX, 2 * v.height)) moreRef.current?.()
    }
    el.addEventListener('scroll', scrolled, { passive: true })
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    // What stands above the list may change its height.
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    const unfollow = followPage({ rest: measure })
    return () => {
      unfollow()
      el.removeEventListener('scroll', scrolled)
      ro.disconnect()
    }
  }, [scroller, box, look, count > 0])

  const placed = useCallback(() => {
    readRef.current()
    look(0)
  }, [look])
  const read = useCallback(() => readRef.current(), [])
  const start = useCallback(() => view.current.start, [])
  const inSight = useCallback(() => {
    const { top, height, start } = view.current
    return { top: top - start, height }
  }, [])

  const pool = Math.max(
    1,
    shown.last - shown.first + 1,
    Math.min(count, poolSize(view.current.height, rules)),
  )
  return useMemo(
    () => ({
      rows: byElement(shown, pool),
      pool,
      placed,
      look: read,
      start,
      view: inSight,
    }),
    [shown, pool, placed, read, start, inSight],
  )
}
