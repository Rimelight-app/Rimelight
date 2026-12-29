import {
  type CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { RowContextMenu } from '@/app/components/list/row-menus'
import { useRows } from '@/app/components/list/use-rows'
import { SongMenuOptions } from '@/app/components/song/menu-options'
import { ScrollArea } from '@/app/components/ui/scroll-area'
import { useTranslation } from '@/i18n'
import { QUEUE_RESTORED, removeFromQueue } from '@/service/queue-undo'
import { isKey, shortcuts } from '@/shortcuts'
import {
  usePlayerActions,
  usePlayerIsPlaying,
  usePlayerSonglist,
  usePlayerStore,
} from '@/store/player.store'
import type { ISong } from '@/types/responses/song'
import {
  queueAutoScroll,
  queueAutoScrollSpeed,
  queueAutoScrollStep,
  queueDragPosition,
} from './queue-drag'
import { GLIDE_MS, QueueItem } from './queue-item'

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
  const boxRef = useRef<HTMLDivElement>(null)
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

  const drawn = useRows({
    scroller: getScrollElement,
    box: boxRef,
    count: currentList.length,
    size: ROW,
    ahead: 8,
    behind: 3,
  })
  const { placed } = drawn
  /** Puts a row at the top, or with 'nearest' just into view. */
  const scrollToRow = useCallback(
    (index: number, where: 'top' | 'nearest') => {
      const viewport = getScrollElement()
      if (!viewport || index < 0) return
      const top = index * ROW
      const { scrollTop, clientHeight } = viewport
      const to =
        where === 'top' || top < scrollTop
          ? top
          : Math.max(scrollTop, top + ROW - clientHeight)
      if (to === scrollTop) return
      viewport.scrollTop = to
      // Drawn with this change, not a frame later.
      placed()
    },
    [getScrollElement, placed],
  )

  // Follow the playing song when it changes (not when the queue is
  // reordered around it, which would make the list jump after a drag).
  // By its own entry (0.7.5): the same song further down is another row.
  const playing = currentList[currentSongIndex]
  const currentKey = playing?.queueKey ?? playing?.id
  const indexRef = useRef(currentSongIndex)
  indexRef.current = currentSongIndex
  useEffect(() => {
    if (currentKey) scrollToRow(indexRef.current, 'top')
  }, [currentKey, scrollToRow])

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

  // For a moment after the queue has changed: the rows glide to their places.
  const [gliding, setGliding] = useState(false)
  const lastList = useRef(currentList)
  if (lastList.current !== currentList) {
    lastList.current = currentList
    if (!gliding) setGliding(true)
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: again for every change
  useEffect(() => {
    if (!gliding) return
    const timer = window.setTimeout(() => setGliding(false), 2 * GLIDE_MS)
    return () => window.clearTimeout(timer)
  }, [gliding, currentList, dragging])
  const elementsRef = useRef<Elements>([])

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
      scrollToRow(index, 'nearest')
    },
    [scrollToRow],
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

  // The menu (0.8.2) is for an entry, not for a place: the queue may move on
  // while it is open.
  const [menuFor, setMenuFor] = useState<ISong | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const next = useRef<number | null>(null)
  const removeByMenu = ({ queueKey }: ISong) => {
    const index = () =>
      usePlayerStore
        .getState()
        .songlist.currentList.findIndex((s) => s.queueKey === queueKey)
    const was = index()
    if (was >= 0 && queueKey && removeFromQueue(queueKey)) next.current = was
  }
  /** The keyboard goes to the row that takes the removed one's place. */
  const onMenuClosed = (e: Event) => {
    const { length } = usePlayerStore.getState().songlist.currentList
    if (next.current === null || !length) return
    e.preventDefault()
    focusRow(Math.min(next.current, length - 1))
    next.current = null
  }
  const buildMenu = () =>
    menuFor && (
      <SongMenuOptions
        variant="context"
        from={{ queue: () => removeByMenu(menuFor) }}
        songs={[menuFor]}
        places={[]}
      />
    )
  const onRowKey = (e: ReactKeyboardEvent, index: number) => {
    if (e.ctrlKey || e.metaKey || e.altKey || drag) return
    const target = e.target as HTMLElement
    if (target.closest('button') && !isKey(e, shortcuts.queueRemove)) return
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
    else if (isKey(e, shortcuts.queuePlay)) play(index)
    else if (isKey(e, shortcuts.queueRemove)) remove(index)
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

  // ---- the rows' elements

  // An entry keeps its element while it is drawn, also at another place: it
  // glides there. The elements of the entries that scrolled out of view go to
  // the ones that come in.
  const from = drag?.from
  const indexes =
    from === undefined || from >= count || drawn.rows.includes(from)
      ? drawn.rows
      : [...drawn.rows, from]
  const elements = giveElements(elementsRef.current, indexes, currentList)
  // Between drags and changes of the queue nothing glides: a row that got
  // another song would slide there from its old place.
  const glide = dragging || gliding

  const rowIndex = (e: { target: EventTarget }) =>
    Number(
      (e.target as Element).closest<HTMLElement>('[data-row-index]')?.dataset
        .rowIndex ?? -1,
    )
  const onRemoveButton = (e: { target: EventTarget }) =>
    (e.target as Element).closest('[data-testid=queue-remove]') !== null

  return (
    <ScrollArea
      ref={parentRef}
      type="always"
      className="min-h-full h-full"
      thumbClassName="secondary-thumb-bar"
      // Dragging a song must not drag the fullscreen sheet closed.
      data-vaul-no-drag=""
    >
      <RowContextMenu
        build={buildMenu}
        onOpen={setMenuOpen}
        onClosed={onMenuClosed}
      >
        <div
          ref={boxRef}
          style={
            {
              height: `${count * ROW}px`,
              width: '100%',
              position: 'relative',
              readingFlow: 'source-order',
            } as CSSProperties
          }
          className={drag ? 'select-none cursor-grabbing' : undefined}
          role="list"
          aria-label={t('fullscreen.queue')}
          onFocus={(e) =>
            setFocusKey(currentList[rowIndex(e)]?.queueKey ?? null)
          }
          onKeyDown={(e) => {
            const index = rowIndex(e)
            if (index >= 0) onRowKey(e, index)
          }}
          onPointerDown={(e) => {
            const index = rowIndex(e)
            // A press on Remove is not the start of a drag.
            if (onRemoveButton(e)) e.stopPropagation()
            else if (index >= 0) onPointerDown(e, index)
          }}
          onContextMenu={(e) => {
            const index = rowIndex(e)
            // Neither ours nor the browser's, also not while a row is dragged.
            if (index < 0 || drag) e.preventDefault()
            else setMenuFor(currentList[index])
          }}
          onClick={(e) => {
            const index = rowIndex(e)
            if (index < 0) return
            if (onRemoveButton(e)) {
              e.stopPropagation()
              remove(index)
            } else if (!suppressClick.current) play(index)
          }}
        >
          {elements.map((row) => {
            if (!row) return null
            const { element, index, fresh } = row
            const isDragged = drag?.from === index
            let y = index * ROW
            if (drag && !isDragged) {
              // Make room where the dragged song would land.
              if (
                drag.from < drag.to &&
                index > drag.from &&
                index <= drag.to
              ) {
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
                key={element}
                song={currentList[index]}
                index={index}
                count={count}
                y={y}
                // The dragged row follows the pointer exactly; the others (and
                // the dropped row) glide into place.
                glide={glide && !isDragged && !fresh}
                isDragged={isDragged}
                isCurrent={index === currentSongIndex}
                isPlaying={index === currentSongIndex && isPlaying}
                hasFocus={index === focusIndex}
                hasMenu={
                  menuOpen && currentList[index].queueKey === menuFor?.queueKey
                }
              />
            )
          })}
        </div>
      </RowContextMenu>
    </ScrollArea>
  )
}

/** Which entry each row element shows, by its number. */
type Elements = (string | undefined)[]

const entryKey = (song: ISong, index: number) =>
  song.queueKey ?? `${song.id}-${index}`

function giveElements(shown: Elements, indexes: number[], list: ISong[]) {
  const wanted = new Map<string, number>()
  for (const index of indexes)
    if (list[index]) wanted.set(entryKey(list[index], index), index)
  const rows: ({ element: number; index: number; fresh: boolean } | null)[] = []
  shown.forEach((key, element) => {
    const index = key === undefined ? undefined : wanted.get(key)
    rows[element] =
      index === undefined ? null : { element, index, fresh: false }
    if (index === undefined) shown[element] = undefined
    else wanted.delete(key as string)
  })
  let element = 0
  for (const [key, index] of wanted) {
    while (rows[element]) element++
    rows[element] = { element, index, fresh: true }
    shown[element] = key
  }
  return rows
}
