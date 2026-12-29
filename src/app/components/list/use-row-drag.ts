import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  queueAutoScroll,
  queueAutoScrollSpeed,
  queueAutoScrollStep,
  queueDragPosition,
} from '@/app/components/fullscreen/queue-drag'
import { times } from '@/design/tokens'

/** Pixels the pointer must move before a press becomes a drag. */
const DRAG_THRESHOLD = 5
/** Distance from the list edge where dragging scrolls the list. */
const EDGE = 48
/** How long a row takes to its new place. */
export const GLIDE_MS = times.rowGlide
/** A list that still has its old order then keeps it. */
const LANDING_MS = 1000

interface DragState {
  from: number
  to: number
  offset: number
}

/** What lies over the scrolling element at its top and its bottom, pixels. */
export interface Covered {
  top: number
  bottom: number
}
const NOTHING: Covered = { top: 0, bottom: 0 }
const AT_THE_TOP = () => 0

interface UseRowDrag {
  /** The entries: another one means that they changed. */
  list: readonly unknown[]
  /** What an entry is known by, also at another place. */
  keyOf: (index: number) => unknown
  /** Row height in px. */
  size: number
  /** The element that scrolls. */
  scroller: () => HTMLElement | null
  /** Where the first row is while that is at its top (use-rows.ts). */
  start?: () => number
  covered?: () => Covered
  /** False: it stays where it was. */
  onDrop: (from: number, to: number) => unknown
}

/**
 * Dragging the rows of a list into another order (0.8.2; until then in the
 * Queue alone): the row follows the pointer, the others make room, near an
 * edge the list scrolls, and Escape puts everything back. The list places its
 * rows by `place`, in the elements that `elements` gives them.
 */
export function useRowDrag({
  list,
  keyOf,
  size,
  scroller,
  start = AT_THE_TOP,
  covered,
  onDrop,
}: UseRowDrag) {
  const count = list.length
  const [drag, setDragState] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const setDrag = useCallback((next: DragState | null) => {
    dragRef.current = next
    setDragState(next)
  }, [])
  const dragging = drag !== null
  // Dropped, and the list isn't in its new order yet: a playlist's page hears
  // of it a moment later. Until then the rows go there as if it were.
  const [dropped, setDropped] = useState<{
    from: number
    to: number
    list: readonly unknown[]
  } | null>(null)
  const landing = dropped?.list === list ? dropped : null
  useEffect(() => {
    if (!landing) return
    const timer = window.setTimeout(() => setDropped(null), LANDING_MS)
    return () => window.clearTimeout(timer)
  }, [landing])
  const pressRef = useRef<{
    from: number
    pointerId: number
    startY: number
    startScroll: number
    lastY: number
    active: boolean
    covered: Covered
  } | null>(null)
  const suppressClick = useRef(false)
  const scrollFrame = useRef(0)
  /** One pending pointer update per frame (0.7.4); 0 when none. */
  const moveFrame = useRef(0)
  /** Removes the listeners of a press that isn't a drag yet. */
  const releasePress = useRef<(() => void) | null>(null)

  const update = useCallback(
    (clientY: number) => {
      const press = pressRef.current
      const viewport = scroller()
      if (!press || !viewport) return
      press.lastY = clientY
      // Viewport metrics read together, before any write.
      const { scrollTop, clientHeight } = viewport
      const free = press.covered
      const { offset, to } = queueDragPosition({
        from: press.from,
        count,
        row: size,
        clientY,
        startY: press.startY,
        // The free part of the list, and where that begins in the list.
        scrollTop: scrollTop + free.top - start(),
        startScroll: press.startScroll + free.top - start(),
        viewportHeight: clientHeight - free.top - free.bottom,
      })
      if (!press.active) {
        if (Math.abs(clientY - press.startY) < DRAG_THRESHOLD) return
        press.active = true
      }
      const last = dragRef.current
      if (
        last &&
        last.from === press.from &&
        last.to === to &&
        last.offset === offset
      )
        return
      setDrag({ from: press.from, to, offset })
    },
    [count, size, scroller, start, setDrag],
  )

  // While dragging near the top or bottom edge, scroll the list: time-based
  // (0.7.1), the same speed on a 60 Hz and a 200 Hz screen. `pos` keeps the
  // fractional position (a 200 Hz frame moves less than a pixel at the
  // slowest speed); `last` is the previous frame's time. 0.7.4: the loop
  // stops when it has nothing to do (pointer away from the edges, or the
  // list already at its end) and restarts on the next pointer move or
  // scroll, instead of asking for a frame on every frame of the drag.
  const autoPos = useRef<{ pos: number; last: number } | null>(null)
  const autoScroll = useCallback(
    (now: number) => {
      scrollFrame.current = 0
      const press = pressRef.current
      const viewport = scroller()
      if (!press?.active || !viewport) {
        autoPos.current = null
        return
      }
      const free = press.covered
      const rect = viewport.getBoundingClientRect()
      const speed = queueAutoScrollSpeed({
        pointerY: press.lastY,
        top: rect.top + free.top,
        bottom: rect.bottom - free.bottom,
        edge: EDGE,
      })
      const st = autoPos.current
      // Start from where the list is (or was moved to by the wheel).
      const pos =
        st && Math.abs(st.pos - viewport.scrollTop) < 2
          ? st.pos
          : viewport.scrollTop
      const step = st ? queueAutoScrollStep(speed, now - st.last) : 0
      // Never past the songs (the list's own height, not whatever is drawn).
      const begins = start() - free.top
      const next =
        begins +
        queueAutoScroll({
          scrollTop: pos - begins,
          speed: step,
          count,
          row: size,
          viewportHeight: viewport.clientHeight - free.top - free.bottom,
        })
      // Nothing to scroll: stop, and start again from a fresh time later.
      if (speed === 0 || (st && step !== 0 && next === pos)) {
        autoPos.current = null
        return
      }
      autoPos.current = { pos: next, last: now }
      if (Math.round(next) !== Math.round(viewport.scrollTop)) {
        viewport.scrollTop = next
        update(press.lastY)
      }
      scrollFrame.current = requestAnimationFrame(autoScroll)
    },
    [count, size, scroller, start, update],
  )
  const armAutoScroll = useCallback(() => {
    if (!scrollFrame.current && pressRef.current?.active)
      scrollFrame.current = requestAnimationFrame(autoScroll)
  }, [autoScroll])

  /** Applies the latest pointer position now (a frame may be pending). */
  const flushMove = useCallback(() => {
    if (!moveFrame.current) return
    cancelAnimationFrame(moveFrame.current)
    moveFrame.current = 0
    const press = pressRef.current
    if (press) update(press.lastY)
  }, [update])
  /** Coalesces pointer moves into one update per frame. */
  const queueMove = useCallback(
    (clientY: number) => {
      const press = pressRef.current
      if (!press) return
      press.lastY = clientY
      if (!moveFrame.current)
        moveFrame.current = requestAnimationFrame(() => {
          moveFrame.current = 0
          const p = pressRef.current
          if (!p) return
          update(p.lastY)
          armAutoScroll()
        })
    },
    [update, armAutoScroll],
  )

  /**
   * Ends a press or drag. Only a release (`commit`) moves the song; a
   * cancel (pointercancel, Escape, the window losing focus, the list
   * changing underneath, unmount) leaves the list as it was (0.7.4: a
   * pointercancel used to commit the move).
   */
  const endDrag = useCallback(
    (commit: boolean) => {
      if (commit) flushMove()
      else {
        cancelAnimationFrame(moveFrame.current)
        moveFrame.current = 0
      }
      cancelAnimationFrame(scrollFrame.current)
      scrollFrame.current = 0
      autoPos.current = null
      releasePress.current?.()
      releasePress.current = null
      const press = pressRef.current
      const current = dragRef.current
      pressRef.current = null
      if (current) setDrag(null)
      if (commit && press?.active && current && current.from !== current.to) {
        const { from, to } = current
        if (onDrop(from, to) !== false) setDropped({ from, to, list })
      }
      if (press?.active) {
        // The release also fires a click on the row; don't act on it.
        suppressClick.current = true
        window.setTimeout(() => {
          suppressClick.current = false
        }, 0)
      }
    },
    [flushMove, list, onDrop, setDrag],
  )

  useEffect(() => {
    if (!dragging) return
    const mine = (e: PointerEvent) =>
      e.pointerId === pressRef.current?.pointerId
    const onMove = (e: PointerEvent) => {
      if (mine(e)) queueMove(e.clientY)
    }
    const onUp = (e: PointerEvent) => {
      if (mine(e)) endDrag(true)
    }
    const onCancel = (e: PointerEvent) => {
      if (mine(e)) endDrag(false)
    }
    // Escape is the drag's alone: it doesn't also close the panel or the
    // fullscreen player (0.7.5).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      endDrag(false)
    }
    const onBlur = () => endDrag(false)
    // The wheel moves the list under a still pointer: place the row again.
    const viewport = scroller()
    const onScroll = () => {
      const press = pressRef.current
      if (press) queueMove(press.lastY)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    viewport?.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onBlur)
      viewport?.removeEventListener('scroll', onScroll)
    }
  }, [dragging, queueMove, endDrag, scroller])

  // The list changed under the drag (a song added or removed elsewhere): its
  // indexes no longer mean the same songs, so cancel.
  const dragList = useRef(list)
  useEffect(() => {
    if (dragList.current !== list && pressRef.current) endDrag(false)
    dragList.current = list
  }, [list, endDrag])

  // Unmount: cancel, never commit, and drop every listener and frame.
  const endRef = useRef(endDrag)
  endRef.current = endDrag
  useEffect(() => () => endRef.current(false), [])

  /** The pointer went down on a row: the start of a drag, or of a click. */
  function press(e: ReactPointerEvent, index: number) {
    if (e.button !== 0 || pressRef.current?.active) return
    // A press whose release never arrived (focus moved away): drop it.
    releasePress.current?.()
    const viewport = scroller()
    if (!viewport) return
    const pointerId = e.pointerId
    pressRef.current = {
      from: index,
      pointerId,
      startY: e.clientY,
      startScroll: viewport.scrollTop,
      lastY: e.clientY,
      active: false,
      covered: covered?.() ?? NOTHING,
    }
    // Watch the first moves here; once it is a drag the window listeners
    // above take over (they also catch moves outside the list).
    const release = () => {
      window.removeEventListener('pointermove', onFirstMove)
      window.removeEventListener('pointerup', onFirstUp)
      window.removeEventListener('pointercancel', onFirstUp)
      if (releasePress.current === release) releasePress.current = null
    }
    const onFirstMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      update(ev.clientY)
      if (pressRef.current?.active) {
        release()
        armAutoScroll()
      }
    }
    // Released or cancelled before it became a drag: a plain press.
    const onFirstUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      release()
      if (!pressRef.current?.active) pressRef.current = null
    }
    window.addEventListener('pointermove', onFirstMove)
    window.addEventListener('pointerup', onFirstUp)
    window.addEventListener('pointercancel', onFirstUp)
    releasePress.current = release
  }

  // For a moment after the list has changed: the rows glide to their places.
  const [gliding, setGliding] = useState(false)
  const lastList = useRef(list)
  if (lastList.current !== list) {
    lastList.current = list
    if (!gliding) setGliding(true)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for every change
  useEffect(() => {
    if (!gliding) return
    const timer = window.setTimeout(() => setGliding(false), 2 * GLIDE_MS)
    return () => window.clearTimeout(timer)
  }, [gliding, list, dragging])
  // Between drags and changes of the list nothing glides: a row that got
  // another song would slide there from its old place.
  const glide = dragging || gliding || landing !== null

  // An entry keeps its element while it is drawn, also at another place: it
  // glides there. The elements of the entries that scrolled out of view go to
  // the ones that come in.
  const shown = useRef<unknown[]>([])
  const elements = (rows: number[]) => {
    // The dragged one stays, also while its own place is out of view.
    const from = (drag ?? landing)?.from
    const drawn =
      from === undefined || from >= count || rows.includes(from)
        ? rows
        : [...rows, from]
    return giveElements(shown.current, drawn, count, keyOf)
  }

  /** Where a row is drawn: `y` from the top of the list. */
  const place = (index: number, fresh: boolean) => {
    const isDragged = drag?.from === index
    const way = drag ?? landing
    let y = index * size
    if (drag && isDragged) y += drag.offset
    else if (landing?.from === index) y = landing.to * size
    // The others make room where the dragged one would land.
    else if (way && index > way.from && index <= way.to) y -= size
    else if (way && index < way.from && index >= way.to) y += size
    return {
      y,
      isDragged,
      // The dragged row follows the pointer exactly; the others (and the
      // dropped row) glide into place.
      glide: glide && !isDragged && !fresh,
    }
  }

  return {
    dragging,
    press,
    elements,
    place,
    /** The click that ends a drag: it means nothing. */
    isDragsClick: () => suppressClick.current,
  }
}

interface RowElement {
  element: number
  index: number
  /** It showed another entry, or none. */
  fresh: boolean
}

/** `shown`: which entry each element shows, by its number. */
function giveElements(
  shown: unknown[],
  indexes: number[],
  count: number,
  keyOf: (index: number) => unknown,
) {
  const wanted = new Map<unknown, number>()
  for (const index of indexes)
    if (index < count) wanted.set(keyOf(index), index)
  const rows: (RowElement | null)[] = []
  shown.forEach((key, element) => {
    const index = key === undefined ? undefined : wanted.get(key)
    rows[element] =
      index === undefined ? null : { element, index, fresh: false }
    if (index === undefined) shown[element] = undefined
    else wanted.delete(key)
  })
  let element = 0
  for (const [key, index] of wanted) {
    while (rows[element]) element++
    rows[element] = { element, index, fresh: true }
    shown[element] = key
  }
  return rows.filter((row) => row !== null && row !== undefined)
}
