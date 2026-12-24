import { type Range, useVirtualizer } from '@tanstack/react-virtual'
import {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { ScrollArea } from '@/app/components/ui/scroll-area'
import { useTranslation } from '@/i18n'
import { QUEUE_RESTORED, removeFromQueue } from '@/service/queue-undo'
import {
  usePlayerActions,
  usePlayerIsPlaying,
  usePlayerSonglist,
  usePlayerStore,
} from '@/store/player.store'
import { observeScrollTop, withLead } from '@/utils/scroll-top'
import {
  queueAutoScroll,
  queueAutoScrollSpeed,
  queueAutoScrollStep,
  queueDragPosition,
} from './queue-drag'
import { QueueItem } from './queue-item'

const ROW = 64
/** Pixels the pointer must move before a press becomes a drag. */
const DRAG_THRESHOLD = 5
/** Distance from the list edge where dragging scrolls the list. */
const EDGE = 48

type DragState = { from: number; to: number; offset: number }

export function FullscreenSongQueue() {
  const { t } = useTranslation()
  const { setSongList, moveInQueue } = usePlayerActions()
  const { currentList, currentSongIndex } = usePlayerSonglist()
  const isPlaying = usePlayerIsPlaying()

  const parentRef = useRef<HTMLDivElement>(null)
  const [drag, setDragState] = useState<DragState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const setDrag = useCallback((next: DragState | null) => {
    dragRef.current = next
    setDragState(next)
  }, [])
  const dragging = drag !== null
  const pressRef = useRef<{
    from: number
    pointerId: number
    startY: number
    startScroll: number
    lastY: number
    active: boolean
  } | null>(null)
  const suppressClick = useRef(false)
  const scrollFrame = useRef(0)
  /** One pending pointer update per frame (0.7.4); 0 when none. */
  const moveFrame = useRef(0)
  /** Removes the listeners of a press that isn't a drag yet. */
  const releasePress = useRef<(() => void) | null>(null)

  const getScrollElement = useCallback(
    () =>
      parentRef.current?.querySelector<HTMLElement>(
        '[data-radix-scroll-area-viewport]',
      ) ?? null,
    [],
  )

  const virtualizer = useVirtualizer({
    count: currentList.length,
    getScrollElement,
    estimateSize: () => ROW,
    observeElementOffset: observeScrollTop,
    overscan: 5,
    // The dragged row is always drawn, also once the list has scrolled far
    // from where it started (it used to vanish when dragged to the top or
    // bottom of a long queue).
    rangeExtractor: useCallback(
      (range: Range) => {
        const indexes = withLead(getScrollElement, () => ROW)(range)
        const from = dragRef.current?.from
        if (from === undefined || from >= range.count || indexes.includes(from))
          return indexes
        return [...indexes, from].sort((a, b) => a - b)
      },
      [getScrollElement],
    ),
  })

  // Follow the playing song when it changes (not when the queue is
  // reordered around it, which would make the list jump after a drag).
  // By its own entry (0.7.5): the same song further down is another row.
  const playing = currentList[currentSongIndex]
  const currentKey = playing?.queueKey ?? playing?.id
  const indexRef = useRef(currentSongIndex)
  indexRef.current = currentSongIndex
  useEffect(() => {
    if (currentKey)
      virtualizer.scrollToIndex(indexRef.current, { align: 'start' })
  }, [currentKey, virtualizer])

  const count = currentList.length

  const update = useCallback(
    (clientY: number) => {
      const press = pressRef.current
      const viewport = getScrollElement()
      if (!press || !viewport) return
      press.lastY = clientY
      // Viewport metrics read together, before any write.
      const { scrollTop, clientHeight } = viewport
      const { offset, to } = queueDragPosition({
        from: press.from,
        count,
        row: ROW,
        clientY,
        startY: press.startY,
        scrollTop,
        startScroll: press.startScroll,
        viewportHeight: clientHeight,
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
    [count, getScrollElement, setDrag],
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
      const viewport = getScrollElement()
      if (!press?.active || !viewport) {
        autoPos.current = null
        return
      }
      const rect = viewport.getBoundingClientRect()
      const speed = queueAutoScrollSpeed({
        pointerY: press.lastY,
        top: rect.top,
        bottom: rect.bottom,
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
      const next = queueAutoScroll({
        scrollTop: pos,
        speed: step,
        count,
        row: ROW,
        viewportHeight: viewport.clientHeight,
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
    [count, getScrollElement, update],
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
   * cancel (pointercancel, Escape, the window losing focus, the queue
   * changing underneath, unmount) leaves the queue as it was (0.7.4: a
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
        moveInQueue(current.from, current.to)
      }
      if (press?.active) {
        // The release also fires a click on the row; don't play it.
        suppressClick.current = true
        window.setTimeout(() => {
          suppressClick.current = false
        }, 0)
      }
    },
    [flushMove, moveInQueue, setDrag],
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
    const viewport = getScrollElement()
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
  }, [dragging, queueMove, endDrag, getScrollElement])

  // The queue changed under the drag (a song added or removed elsewhere):
  // its indexes no longer mean the same songs, so cancel.
  const dragList = useRef(currentList)
  useEffect(() => {
    if (dragList.current !== currentList && pressRef.current) endDrag(false)
    dragList.current = currentList
  }, [currentList, endDrag])

  // Unmount: cancel, never commit, and drop every listener and frame.
  const endRef = useRef(endDrag)
  endRef.current = endDrag
  useEffect(() => () => endRef.current(false), [])

  function onPointerDown(e: ReactPointerEvent, index: number) {
    if (e.button !== 0 || pressRef.current?.active) return
    // A press whose release never arrived (focus moved away): drop it.
    releasePress.current?.()
    const viewport = getScrollElement()
    if (!viewport) return
    const pointerId = e.pointerId
    pressRef.current = {
      from: index,
      pointerId,
      startY: e.clientY,
      startScroll: viewport.scrollTop,
      lastY: e.clientY,
      active: false,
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

  // The keyboard in the list (0.7.5): one row takes Tab, the arrows move,
  // Enter plays, Delete removes. `focusKey` is that row's entry.
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const wantFocus = useRef(false)
  const focusIndex = Math.max(
    0,
    focusKey
      ? currentList.findIndex((s) => s.queueKey === focusKey)
      : currentSongIndex,
  )
  const focusRow = useCallback(
    (index: number) => {
      const entry = usePlayerStore.getState().songlist.currentList[index]
      if (!entry?.queueKey) return
      wantFocus.current = true
      setFocusKey(entry.queueKey)
      virtualizer.scrollToIndex(index)
    },
    [virtualizer],
  )
  // Once the row is drawn (it may have been scrolled to just now).
  useEffect(() => {
    if (!wantFocus.current) return
    const row = parentRef.current?.querySelector<HTMLElement>(
      `[data-row-index="${focusIndex}"]`,
    )
    if (!row) return
    wantFocus.current = false
    row.focus({ preventScroll: true })
  })

  const remove = (index: number) => {
    const entry = currentList[index]
    if (!entry?.queueKey) return
    // The keyboard stays in the list: on the row that takes its place.
    const inList = parentRef.current?.contains(document.activeElement)
    if (!removeFromQueue(entry.queueKey)) return
    const left = usePlayerStore.getState().songlist.currentList.length
    if (inList && left) focusRow(Math.min(index, left - 1))
  }
  // Undo from the message: the row that came back.
  useEffect(() => {
    const back = (e: Event) => {
      const key = (e as CustomEvent<string>).detail
      focusRow(
        usePlayerStore
          .getState()
          .songlist.currentList.findIndex((s) => s.queueKey === key),
      )
    }
    window.addEventListener(QUEUE_RESTORED, back)
    return () => window.removeEventListener(QUEUE_RESTORED, back)
  }, [focusRow])

  const play = (index: number) => {
    if (index !== currentSongIndex) setSongList(currentList, index)
  }
  const onRowKey = (e: ReactKeyboardEvent, index: number) => {
    if (e.ctrlKey || e.metaKey || e.altKey || drag) return
    const target = e.target as HTMLElement
    if (target.closest('button') && e.key !== 'Delete') return
    const page = Math.max(
      1,
      Math.floor((getScrollElement()?.clientHeight ?? ROW) / ROW) - 1,
    )
    const to = {
      ArrowUp: index - 1,
      ArrowDown: index + 1,
      PageUp: index - page,
      PageDown: index + page,
      Home: 0,
      End: count - 1,
    }[e.key]
    if (to !== undefined) focusRow(Math.min(count - 1, Math.max(0, to)))
    else if (e.key === 'Enter') play(index)
    else if (e.key === 'Delete') remove(index)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  if (currentList.length === 0)
    return (
      <div className="flex justify-center items-center">
        <span>{t('rimelight.queue.empty')}</span>
      </div>
    )

  return (
    <ScrollArea
      ref={parentRef}
      type="always"
      className="min-h-full h-full overflow-auto"
      thumbClassName="secondary-thumb-bar"
      // Dragging a song must not drag the fullscreen sheet closed.
      data-vaul-no-drag=""
    >
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
        className={drag ? 'select-none cursor-grabbing' : undefined}
        role="list"
        aria-label={t('fullscreen.queue')}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const index = virtualRow.index
          const entry = currentList[index]
          if (!entry) return null
          const isDragged = drag?.from === index
          let y = virtualRow.start
          if (drag && !isDragged) {
            // Make room where the dragged song would land.
            if (drag.from < drag.to && index > drag.from && index <= drag.to) {
              y -= ROW
            } else if (
              drag.to < drag.from &&
              index >= drag.to &&
              index < drag.from
            ) {
              y += ROW
            }
          } else if (isDragged && drag) {
            y += drag.offset
          }
          return (
            <QueueItem
              key={entry.queueKey ?? `${entry.id}-${index}`}
              data-row-index={index}
              data-state={index === currentSongIndex ? 'active' : 'inactive'}
              data-dragging={isDragged ? '' : undefined}
              index={index}
              song={entry}
              isPlaying={index === currentSongIndex && isPlaying}
              role="listitem"
              aria-current={index === currentSongIndex || undefined}
              aria-label={`${index + 1}. ${entry.title} – ${entry.artist}`}
              aria-posinset={index + 1}
              aria-setsize={count}
              tabIndex={index === focusIndex ? 0 : -1}
              onFocus={() => setFocusKey(entry.queueKey ?? null)}
              onKeyDown={(e) => onRowKey(e, index)}
              onRemove={() => remove(index)}
              onPointerDown={(e) => onPointerDown(e, index)}
              onClick={() => {
                if (!suppressClick.current) play(index)
              }}
              style={{
                position: 'absolute',
                top: 0,
                transform: `translate3d(0, ${y}px, 0)`,
                zIndex: isDragged ? 10 : undefined,
                // The dragged row follows the pointer exactly; the others
                // (and the dropped row) glide into place.
                transition: isDragged
                  ? 'none'
                  : 'transform 150ms cubic-bezier(0.2, 0, 0, 1)',
              }}
            />
          )
        })}
      </div>
    </ScrollArea>
  )
}
