import {
  type CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { RowContextMenu } from '@/app/components/list/row-menus'
import { useRowDrag } from '@/app/components/list/use-row-drag'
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
import { BackToPlaying, useFollowPlaying } from './queue-follow'
import { QueueItem } from './queue-item'

const ROW = 64

/** `compact`: in the side panel, under the queue's buttons. */
export function FullscreenSongQueue({
  compact = false,
}: {
  compact?: boolean
}) {
  const { t } = useTranslation()
  const { setSongList, moveInQueue } = usePlayerActions()
  const { currentList, currentSongIndex } = usePlayerSonglist()
  const isPlaying = usePlayerIsPlaying()

  const parentRef = useRef<HTMLDivElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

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
  const { placed, view } = drawn
  /** Brings a row just into view. */
  const scrollToRow = useCallback(
    (index: number) => {
      const viewport = getScrollElement()
      if (!viewport || index < 0) return
      const top = index * ROW
      const { scrollTop, clientHeight } = viewport
      const to =
        top < scrollTop ? top : Math.max(scrollTop, top + ROW - clientHeight)
      if (to === scrollTop) return
      viewport.scrollTop = to
      // Drawn with this change, not a frame later.
      placed()
    },
    [getScrollElement, placed],
  )

  const count = currentList.length

  const { dragging, press, elements, place, isDragsClick } = useRowDrag({
    list: currentList,
    keyOf: (index) =>
      currentList[index].queueKey ?? `${currentList[index].id}-${index}`,
    size: ROW,
    scroller: getScrollElement,
    onDrop: moveInQueue,
  })

  // The menu (0.8.2) is for an entry, not for a place: the queue may move on
  // while it is open.
  const [menuFor, setMenuFor] = useState<ISong | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)

  const playing = currentList[currentSongIndex]
  const { go, inSight, choose } = useFollowPlaying({
    playing: playing?.queueKey ?? playing?.id,
    index: currentSongIndex,
    indexOf: (entry) =>
      currentList.findIndex((s) => (s.queueKey ?? s.id) === entry),
    row: ROW,
    scroller: getScrollElement,
    view,
    placed,
    busy: dragging || menuOpen,
  })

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
      scrollToRow(index)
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
    if (index === currentSongIndex) return
    choose(currentList[index].queueKey)
    setSongList(currentList, index)
  }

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
    if (e.ctrlKey || e.metaKey || e.altKey || dragging) return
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

  const rowIndex = (e: { target: EventTarget }) =>
    Number(
      (e.target as Element).closest<HTMLElement>('[data-row-index]')?.dataset
        .rowIndex ?? -1,
    )
  const onRemoveButton = (e: { target: EventTarget }) =>
    (e.target as Element).closest('[data-testid=queue-remove]') !== null

  return (
    <div className="relative h-full min-h-full">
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
            className={dragging ? 'select-none cursor-grabbing' : undefined}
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
              else if (index >= 0) press(e, index)
            }}
            onContextMenu={(e) => {
              const index = rowIndex(e)
              // Neither ours nor the browser's, also not while a row is dragged.
              if (index < 0 || dragging) e.preventDefault()
              else setMenuFor(currentList[index])
            }}
            onClick={(e) => {
              const index = rowIndex(e)
              if (index < 0) return
              if (onRemoveButton(e)) {
                e.stopPropagation()
                remove(index)
              } else if (!isDragsClick()) play(index)
            }}
          >
            {elements(drawn.rows).map(({ element, index, fresh }) => (
              <QueueItem
                key={element}
                song={currentList[index]}
                index={index}
                count={count}
                {...place(index, fresh)}
                isCurrent={index === currentSongIndex}
                isPlaying={index === currentSongIndex && isPlaying}
                hasFocus={index === focusIndex}
                hasMenu={
                  menuOpen && currentList[index].queueKey === menuFor?.queueKey
                }
              />
            ))}
          </div>
        </RowContextMenu>
      </ScrollArea>
      <BackToPlaying
        index={currentSongIndex}
        hidden={dragging}
        above={compact}
        inSight={inSight}
        scroller={getScrollElement}
        onClick={(keyboard) => {
          go(true)
          if (!keyboard || !playing?.queueKey) return
          wantFocus.current = true
          setFocusKey(playing.queueKey)
        }}
      />
    </div>
  )
}
