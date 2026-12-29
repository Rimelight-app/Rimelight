import clsx from 'clsx'
import {
  ChevronDownIcon,
  ChevronsUpDownIcon,
  ChevronUpIcon,
  XIcon,
} from 'lucide-react'
import {
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useHotkeys } from 'react-hotkeys-hook'
import { useLocation } from 'react-router-dom'
import { AlbumDiscNumber } from '@/app/components/album/disc-number'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { PlaylistOptions } from '@/app/components/playlist/options'
import {
  SongMenuOptions,
  type SongsFrom,
} from '@/app/components/song/menu-options'
import { SelectedSongsMenuOptions } from '@/app/components/song/selected-options'
import { Button } from '@/app/components/ui/button'
import { Input } from '@/app/components/ui/input'
import {
  ScrollArea,
  scrollAreaViewportSelector,
} from '@/app/components/ui/scroll-area'
import { useEntryState } from '@/app/hooks/use-entry-state'
import { curve } from '@/design/tokens'
import { useTranslation } from '@/i18n'
import { shortcuts } from '@/shortcuts'
import {
  useActiveRecordId,
  usePlayerActions,
  usePlayerIsPlaying,
  usePlayerSongStarred,
} from '@/store/player.store'
import type { Playlist } from '@/types/responses/playlist'
import type { ISong } from '@/types/responses/song'
import { scrolledTo } from '@/utils/scroll-top'
import { moveItem } from '@/utils/songListFunctions'
import {
  claimScroll,
  findSpot,
  recallEntry,
  rememberEntry,
} from '@/utils/view-memory'
import { QualityTip } from './cells'
import {
  type Column,
  type Entry,
  entriesOf,
  nextSort,
  placesAfter,
  type RowInfo,
  type TableSort,
  tableOrder,
  withDiscs,
} from './records'
import { type MoreMenu, RowContextMenu, RowMoreMenu } from './row-menus'
import { TablePages } from './table-pages'
import { Tips } from './tips'
import { GLIDE_MS, useRowDrag } from './use-row-drag'
import { type Rows, useRows } from './use-rows'

/** What the records are: decides the menus and what "in the player" means. */
type TableKind = 'song' | 'artist' | 'playlist' | 'genre'

interface TableProps<T> {
  columns: Column<T>[]
  data: T[]
  /** The columns this page shows; all without it. */
  show?: string[]
  kind?: TableKind
  /** 'library': Songs and Favorites, a page that is one long list. */
  look?: 'page' | 'library'
  /** Plays the page's list from a record; its place is the record's in `data`. */
  onPlay?: (place: number, record: T) => void
  /** A click opens the record, instead of selecting its row. */
  onOpen?: (record: T) => void
  selectable?: boolean
  /** The column the search box above the table looks in. */
  searchIn?: string
  /** Shown in pages of 10 to 50. */
  paged?: boolean
  /** A title above every disc of an album. */
  discs?: boolean
  emptyText?: string
  /** After the last row (a page that couldn't be loaded, with Retry). */
  footer?: ReactNode
  /** The songs are this playlist's: their menu can take them out of it. */
  playlist?: string
  /**
   * The rows can be dragged into another order (0.8.2), while the table shows
   * the page's own: not sorted, not searched. `data` changes after it, or it
   * says false.
   */
  onMove?: (from: number, to: number) => boolean
  /** Names this list, so Back returns to the same row (0.7.5). */
  viewKey?: string
  /** There is more to load: loads it. */
  more?: () => void
}

/** A row and the selected ones, as they were when its menu was opened. */
interface Clicked<T> {
  place: number
  record: T
  /** In a list that can be put in another order. */
  entry?: Entry
  chosen: { place: number; record: T }[]
}

/** A row's height, and a disc title's. Genres have no cover: they are lower. */
const ROW = 56
const LOW_ROW = 52
/** Rows kept ready ahead of a scroll, and behind it. */
const AHEAD = 14
const BEHIND = 3

const idOf = (record: unknown) => String((record as { id?: string })?.id ?? '')

/** What lies over a page where it scrolls: the pieces of glass, or its own bar. */
function coveredIn(scroller: HTMLElement | null) {
  const page = scroller?.querySelector('.lg-page')
  if (!page) {
    const bar = scroller?.querySelector<HTMLElement>('[data-page-bar]')
    return { top: bar?.offsetHeight ?? 0, bottom: 0 }
  }
  const { paddingTop, paddingBottom } = getComputedStyle(page)
  return {
    top: Number.parseFloat(paddingTop),
    bottom: Number.parseFloat(paddingBottom),
  }
}

const placeOf = (target: EventTarget | null) => {
  const row = (target as Element | null)?.closest?.<HTMLElement>('[data-place]')
  return row ? Number(row.dataset.place) : -1
}

/**
 * The one table of the app (0.8.0): songs, playlists, artists and genres, in a
 * page or as a page. Its rows are reused while it scrolls (use-rows.ts); the
 * menus, the tooltips and the clicks belong to the table, not to every row.
 */
export function Table<T>({
  columns,
  data,
  show,
  kind = 'song',
  look = 'page',
  onPlay,
  onOpen,
  selectable = true,
  searchIn,
  paged = false,
  discs = false,
  emptyText = 'No results.',
  footer,
  playlist,
  onMove,
  viewKey,
  more: loadMore,
}: TableProps<T>) {
  const library = look === 'library'
  // Liquid Glass (0.7.0): a page that is one list scrolls as a page (its rows
  // pass under the player bar); in Glass it scrolls inside its own card. The
  // tables of the other pages always scroll with their page.
  const liquid = useIsLiquid()
  const ownScroll = library && !liquid

  const showKey = show?.join()
  // biome-ignore lint/correctness/useExhaustiveDependencies: the names of the columns, not the array they come in
  const shown = useMemo(
    () => (show ? columns.filter((c) => show.includes(c.id)) : columns),
    [columns, showKey],
  )

  // Order, search and page come back with Back and Forward (0.7.5).
  const view = `table-${kind}`
  const size = kind === 'genre' ? LOW_ROW : ROW
  const [search, setSearch] = useEntryState(`${view}-filter`, '')
  const [sort, setSort] = useEntryState<TableSort | null>(`${view}-sort`, null)
  const [page, setPage] = useEntryState(`${view}-page`, { index: 0, size: 10 })

  const order = useMemo(
    () =>
      tableOrder(data, columns, {
        sort: sort ?? undefined,
        search: searchIn ? { id: searchIn, text: search } : undefined,
      }),
    [data, columns, sort, search, searchIn],
  )
  const pages = Math.max(1, Math.ceil(order.length / page.size))
  const pageIndex = Math.min(page.index, pages - 1)
  const lines = useMemo(() => {
    const here = paged
      ? order.slice(pageIndex * page.size, (pageIndex + 1) * page.size)
      : order
    return discs
      ? withDiscs(data as { discNumber?: number }[], here)
      : here.map((place) => ({ place }))
  }, [data, discs, order, paged, pageIndex, page.size])

  // ---- where it scrolls

  const box = useRef<HTMLDivElement>(null)
  // `ownScroll`: another theme, another element that scrolls.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  const scroller = useCallback(
    () => box.current?.closest<HTMLElement>(scrollAreaViewportSelector) ?? null,
    [ownScroll],
  )
  const drawn = useRows({
    scroller,
    box,
    count: lines.length,
    size,
    ahead: AHEAD,
    behind: BEHIND,
    more: loadMore,
  })
  useRemembered({ viewKey, size, data, order, scroller, drawn })

  // ---- another order, by hand

  const canMove =
    Boolean(onMove) && !sort && !(searchIn && search) && !paged && !discs
  const entriesRef = useRef<Entry[]>([])
  const movedEntries = useRef<Entry[] | undefined>(undefined)
  const entries = useMemo(() => {
    if (!onMove) return entriesRef.current
    const now = entriesOf(
      data.map(idOf),
      entriesRef.current,
      movedEntries.current,
    )
    entriesRef.current = now
    movedEntries.current = undefined
    return now
  }, [data, onMove])
  const move = useCallback(
    (from: number, to: number) => {
      movedEntries.current = moveItem(entriesRef.current, from, to)
      return onMove?.(from, to) ?? false
    },
    [onMove],
  )
  const covered = useCallback(() => coveredIn(scroller()), [scroller])
  const placeAt = (index: number) =>
    (lines[index] as { place: number } | undefined)?.place ?? -1
  const { dragging, press, elements, place, isDragsClick } = useRowDrag({
    list: entries,
    keyOf: (index) => entries[placeAt(index)],
    size,
    scroller,
    start: drawn.start,
    covered,
    onDrop: move,
  })

  // ---- the selected rows, by their places in the page's list

  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set())
  const lastSelected = useRef<number | null>(null)
  const clear = useCallback(() => setSelected(new Set()), [])
  // The list has changed under them: at these places stand other songs now.
  const chosenFrom = useRef({ data, entries })
  if (chosenFrom.current.data !== data) {
    const was = chosenFrom.current
    chosenFrom.current = { data, entries }
    if ([...selected].some((i) => idOf(data[i]) !== idOf(was.data[i]))) {
      // Only another order: the same songs stay the selected ones.
      const now = onMove && placesAfter(selected, was.entries, entries)
      lastSelected.current = null
      setSelected(new Set(now ?? []))
    }
  }
  const inOrder = useMemo(
    () => (selected.size ? order.filter((i) => selected.has(i)) : []),
    [order, selected],
  )
  const all = order.length > 0 && inOrder.length === order.length
  useHotkeys(
    shortcuts.selectAll.keys,
    () => selectable && setSelected(new Set(order)),
    {
      preventDefault: true,
      enabled: !all,
    },
  )
  useHotkeys(shortcuts.selectNone.keys, clear, {
    preventDefault: true,
    enabled: selected.size > 0,
  })

  const pressRow = (e: MouseEvent, place: number) => {
    if (onOpen) return onOpen(data[place])
    if (!selectable) return
    if (e.ctrlKey) {
      const next = new Set(selected)
      if (!next.delete(place)) next.add(place)
      setSelected(next)
    } else if (e.shiftKey && lastSelected.current !== null) {
      // Everything between the two as it is on screen: ordered, searched. The
      // first may have left the table since; then it is only this one.
      const from = order.indexOf(lastSelected.current)
      const to = order.indexOf(place)
      if (from >= 0) {
        setSelected(
          new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1)),
        )
        return
      }
      setSelected(new Set([place]))
    } else setSelected(new Set([place]))
    lastSelected.current = place
  }

  // ---- the menus

  const more = useRef<MoreMenu>(null)
  /** What was clicked. The list may change while the menu is open. */
  const [menuFor, setMenuFor] = useState<Clicked<T> | null>(null)
  const moreFor = useRef<Omit<Clicked<T>, 'chosen'> | null>(null)
  const songMenu = kind === 'song'
  /** For the entry that was clicked, wherever it stands by now. */
  const fromList = (entry?: Entry): SongsFrom | undefined => {
    if (!playlist) return undefined
    if (!canMove || !entry) return { playlist }
    const go = (toEnd: boolean) => () => {
      const now = entriesRef.current
      const from = now.indexOf(entry)
      if (from < 0) return
      movedBy.current = from
      move(from, toEnd ? now.length - 1 : 0)
    }
    const at = entries.indexOf(entry)
    return {
      playlist,
      toTop: at > 0 ? go(false) : undefined,
      toEnd: at >= 0 && at < entries.length - 1 ? go(true) : undefined,
    }
  }
  /** The place that the menu has just moved a song from. */
  const movedBy = useRef<number | null>(null)
  /** The keyboard stays there; its song may be far away by now. */
  const onMenuClosed = (e: Event) => {
    const at = movedBy.current
    movedBy.current = null
    if (at === null) return
    const more = box.current?.querySelector<HTMLElement>(
      `[data-row-index="${at}"] [data-act=more]`,
    )
    if (!more) return
    e.preventDefault()
    more.focus({ preventScroll: true })
  }
  const buildMenu =
    songMenu || kind === 'playlist'
      ? () => {
          if (!menuFor) return null
          const { record, place, entry, chosen } = menuFor
          if (!songMenu)
            return (
              <PlaylistOptions
                variant="context"
                playlist={record as unknown as Playlist}
                showPlay
              />
            )
          if (chosen.length)
            return (
              <SelectedSongsMenuOptions
                from={fromList(entry)}
                songs={chosen.map((c) => c.record as unknown as ISong)}
                places={chosen.map((c) => c.place)}
                clear={clear}
              />
            )
          return (
            <SongMenuOptions
              variant="context"
              from={fromList(entry)}
              songs={[record as unknown as ISong]}
              places={[place]}
            />
          )
        }
      : undefined

  // ---- pointer and keyboard, for all rows at once

  const { togglePlayPause } = usePlayerActions()
  const play = (place: number) => {
    if (place >= 0) onPlay?.(place, data[place])
  }
  const actOf = (e: { target: EventTarget }) =>
    (e.target as Element).closest<HTMLElement>('[data-act]')
  const openMore = (button: HTMLElement) => {
    const place = placeOf(button)
    moreFor.current = { place, record: data[place], entry: entries[place] }
    more.current?.open(button, place)
  }

  const onClick = (e: MouseEvent) => {
    const place = placeOf(e.target)
    if (place < 0 || isDragsClick()) return
    const button = actOf(e)
    if (!button) return pressRow(e, place)
    const act = button.dataset.act
    if (act === 'play') play(place)
    else if (act === 'toggle') togglePlayPause()
    // By the keyboard; the pointer opened it when it went down.
    else if (act === 'more' && !e.detail) openMore(button)
  }
  const onContextMenu = (e: MouseEvent) => {
    const place = placeOf(e.target)
    if (
      place < 0 ||
      dragging ||
      (e.target as Element).closest('[data-no-menu]')
    ) {
      // Neither ours nor the browser's.
      e.preventDefault()
      return
    }
    // Another row than the selected ones: this one instead of them.
    const now = selected.has(place) ? selected : new Set([place])
    setMenuFor({
      place,
      record: data[place],
      entry: entries[place],
      chosen: selectable
        ? order
            .filter((i) => now.has(i))
            .sort((a, b) => a - b)
            .map((i) => ({ place: i, record: data[i] }))
        : [],
    })
    if (!selectable) return
    setSelected(now)
    lastSelected.current = place
  }
  const onPointerDown = (e: PointerEvent) => {
    const button = actOf(e)
    if (button?.dataset.act === 'more' && e.button === 0 && !e.ctrlKey) {
      // The menu takes the focus, not the button.
      e.preventDefault()
      openMore(button)
      return
    }
    // A finger scrolls, and with these keys a press selects.
    if (!canMove || e.pointerType === 'touch') return
    if (e.ctrlKey || e.shiftKey || e.metaKey || e.altKey) return
    const place = placeOf(e.target)
    if (place >= 0 && !(e.target as Element).closest('button, a'))
      press(e, place)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const button = actOf(e)
    if (e.key !== 'ArrowDown' || button?.dataset.act !== 'more') return
    e.preventDefault()
    openMore(button)
  }
  const tap = useRef(0)
  const touch = onPlay && {
    onTouchStart: (e: React.TouchEvent) => {
      tap.current = e.timeStamp
    },
    onTouchMove: () => {
      tap.current = 0
    },
    onTouchCancel: () => {
      tap.current = 0
    },
    onTouchEnd: (e: React.TouchEvent) => {
      if (tap.current && e.timeStamp - tap.current < 500)
        play(placeOf(e.target))
    },
  }

  // ---- what is in the player

  const activeId = useActiveRecordId(kind)
  const playing = usePlayerIsPlaying()
  const starred = usePlayerSongStarred()

  const line = (index: number) => lines[index] as { place?: number }
  const isSelected = (index: number) =>
    selected.has(line(index)?.place ?? Number.NaN)

  const rows = lines.length ? (
    <RowContextMenu build={buildMenu} onClosed={onMenuClosed}>
      <div
        ref={box}
        // Nothing under the pointer answers while a row is dragged.
        className={clsx(
          'relative w-full',
          dragging && 'cursor-grabbing *:pointer-events-none',
        )}
        style={
          {
            height: lines.length * size,
            readingFlow: 'source-order',
          } as CSSProperties
        }
        onClick={onClick}
        onDoubleClick={(e) => play(placeOf(e.target))}
        onContextMenu={onContextMenu}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        {...touch}
      >
        {(onMove
          ? elements(drawn.rows)
          : drawn.rows.map((index) => ({
              element: index % drawn.pool,
              index,
              fresh: false,
            }))
        ).map(({ element, index, fresh }) => {
          const at = lines[index]
          if ('disc' in at)
            return <DiscLine key={element} index={index} disc={at.disc} />
          const record = data[at.place]
          const active = activeId !== undefined && idOf(record) === activeId
          const chosen = selected.has(at.place)
          return (
            <TableRow
              key={element}
              index={index}
              {...(onMove && place(index, fresh))}
              place={at.place}
              record={record}
              columns={shown as Column<unknown>[]}
              look={look}
              size={size}
              chosen={chosen}
              // Neighbours that are selected, too, become one block.
              top={chosen && !isSelected(index - 1)}
              bottom={chosen && !isSelected(index + 1)}
              highlighted={active && kind === 'song'}
              active={active}
              playing={active && playing}
              starred={active && starred}
              clickable={Boolean(onOpen)}
            />
          )
        })}
      </div>
    </RowContextMenu>
  ) : (
    <div role="row">
      <div className="flex h-24 items-center justify-center p-2" role="cell">
        {emptyText}
      </div>
    </div>
  )

  const extras = lines.length > 0 && (
    <>
      <Tips
        key={String(ownScroll)} // another theme, another element for the rows
        list={box}
        tipOf={(what, index) => {
          const place = line(index)?.place
          return what === 'quality' && place !== undefined ? (
            <QualityTip song={data[place] as ISong} />
          ) : null
        }}
      />
      {(songMenu || kind === 'playlist') && (
        <RowMoreMenu menu={more} onClosed={onMenuClosed}>
          {(place) =>
            songMenu ? (
              <SongMenuOptions
                variant="dropdown"
                from={fromList(moreFor.current?.entry)}
                songs={[moreFor.current?.record as ISong]}
                places={[place]}
              />
            ) : (
              <PlaylistMore
                playlist={moreFor.current?.record as unknown as Playlist}
              />
            )
          }
        </RowMoreMenu>
      )}
    </>
  )

  const head = (
    <Titles
      columns={shown as Column<unknown>[]}
      look={look}
      sort={library ? undefined : sort}
      setSort={(id) => {
        setSort((now) => nextSort(now ?? undefined, id) ?? null)
        setPage((now) => ({ ...now, index: 0 }))
      }}
    />
  )

  if (library && liquid)
    return (
      <div className="px-8 pb-4">
        <div
          className="lg-card cp-frame lg-table relative w-full cursor-default caption-bottom rounded-[20px] p-2 text-sm"
          data-testid="data-table"
          role="table"
        >
          <div className="lg-table-head">
            <div aria-hidden className="lg-table-band" />
            <div aria-hidden className="lg-table-bg" />
            {head}
          </div>
          {rows}
          {extras}
          {footer}
        </div>
      </div>
    )

  if (library)
    return (
      <div className="h-full px-8 pb-4">
        {/* Nothing is cut off here: a list inside a frame that has round
            corners and cuts can't be scrolled by the compositor alone. */}
        <div
          className="relative w-full h-full cursor-default caption-bottom text-sm glass-panel cp-frame cp-frame-empty rounded-[20px] p-2"
          data-testid="data-table"
          role="table"
        >
          {head}
          <ScrollArea
            type="always"
            className="[&_div:last-child]:border-0 h-[calc(100%-41px)]"
          >
            {rows}
            {footer}
          </ScrollArea>
          {extras}
        </div>
      </div>
    )

  return (
    <>
      {searchIn && (
        <SearchBox
          text={search}
          setText={(text) => {
            setSearch(text)
            setPage((now) => ({ ...now, index: 0 }))
          }}
        />
      )}
      <div className="glass-panel cp-frame rounded-[20px] p-2">
        <div
          className="cp-cuts relative w-full overflow-hidden rounded-md cursor-default caption-bottom text-sm bg-transparent"
          data-testid="data-table"
          role="table"
        >
          {head}
          <div className="[&_div:last-child]:border-0">{rows}</div>
          {extras}
        </div>
      </div>
      {paged && (
        <TablePages
          index={pageIndex}
          size={page.size}
          pages={pages}
          setIndex={(index) => setPage((now) => ({ ...now, index }))}
          setSize={(size) =>
            // The first row on screen stays on it.
            setPage((now) => ({
              size,
              index: Math.floor((now.index * now.size) / size),
            }))
          }
        />
      )}
    </>
  )
}

function PlaylistMore({ playlist }: { playlist: Playlist }) {
  const empty = playlist.songCount === 0
  return (
    <PlaylistOptions
      playlist={playlist}
      disablePlayNext={empty}
      disableAddLast={empty}
      disableDownload={empty}
    />
  )
}

interface TableRowProps extends RowInfo {
  /** Its line in the table; `place`: its record in the page's list. */
  place: number
  /** Where it is drawn, in a list that can be put in another order. */
  y?: number
  glide?: boolean
  isDragged?: boolean
  record: unknown
  columns: Column<unknown>[]
  look: 'page' | 'library'
  size: number
  chosen: boolean
  top: boolean
  bottom: boolean
  highlighted: boolean
  clickable: boolean
}

/** One row. Scrolling gives it the next record. */
const TableRow = memo(function TableRow({
  index,
  place,
  y,
  glide,
  isDragged,
  record,
  columns,
  look,
  size,
  chosen,
  top,
  bottom,
  highlighted,
  active,
  playing,
  starred,
  clickable,
}: TableRowProps) {
  const info = { index: place, active, playing, starred }
  return (
    <div
      role="row"
      data-test-id="table-row"
      data-row-index={index}
      data-place={place}
      data-state={chosen && 'selected'}
      data-dragging={isDragged ? '' : undefined}
      className={
        look === 'library'
          ? clsx(
              'cp-row group/tablerow w-[calc(100%-10px)] transition-colors',
              'data-[state=selected]:bg-foreground/30 hover:bg-foreground/20',
              highlighted && 'row-active bg-foreground/20',
            )
          : clsx(
              'cp-row group/tablerow w-full transition-colors duration-150',
              top && 'rounded-t-xl',
              bottom && 'rounded-b-xl',
              !chosen && 'rounded-xl',
              'hover:bg-white/[0.06] data-[state=selected]:bg-white/[0.11]',
              clickable && 'cursor-pointer',
              highlighted && 'row-active bg-white/[0.08]',
              isDragged &&
                'z-10 rounded-xl !bg-white/[0.16] ring-1 ring-inset ring-white/15 shadow-row-lifted',
            )
      }
      style={
        y === undefined
          ? rowStyle(index, size)
          : movingStyle(index, size, y, glide)
      }
    >
      {columns.map((column) => (
        <div
          key={column.id}
          className={clsx(
            'p-2 flex flex-row items-center justify-start',
            column.className,
          )}
          style={column.style}
          role="cell"
        >
          {column.cell(record, info)}
        </div>
      ))}
    </div>
  )
})

const rowStyle = (index: number, size: number) =>
  ({
    top: index * size,
    height: size,
    readingOrder: `${index}`,
  }) as CSSProperties

/** The same place by `transform`: it can glide to another one. */
const movingStyle = (index: number, size: number, y: number, glide = false) =>
  ({
    top: 0,
    height: size,
    transform: `translateY(${y}px)`,
    transition: glide
      ? `transform ${GLIDE_MS}ms ${curve('press')}, background-color 150ms`
      : undefined,
    readingOrder: `${index}`,
  }) as CSSProperties

const DiscLine = memo(({ index, disc }: { index: number; disc: number }) => {
  const { t } = useTranslation()
  return (
    <AlbumDiscNumber
      className="cp-row"
      data-row-index={index}
      style={rowStyle(index, ROW)}
    >
      {t('album.table.discNumber', { number: disc })}
    </AlbumDiscNumber>
  )
})

/** The titles of the columns; where the table can be ordered, buttons. */
const Titles = ({
  columns,
  look,
  sort,
  setSort,
}: {
  columns: Column<unknown>[]
  look: 'page' | 'library'
  /** undefined: this table keeps its order. */
  sort?: TableSort | null
  setSort: (id: string) => void
}) => (
  <div
    className={clsx(
      'w-full flex flex-row border-b border-white/[0.06]',
      look === 'library' ? 'pr-[10px]' : 'mb-1',
    )}
    role="row"
  >
    {columns.map((column) => {
      const title =
        typeof column.header === 'function' ? column.header() : column.header
      const sorted = sort?.id === column.id ? sort : null
      const Arrow = !sorted
        ? ChevronsUpDownIcon
        : sorted.desc
          ? ChevronDownIcon
          : ChevronUpIcon
      return (
        <div
          key={column.id}
          className={clsx(
            'p-2 h-10 flex items-center justify-start align-middle text-[12px] font-medium text-white/50',
            column.className,
          )}
          style={column.style}
          role="columnheader"
        >
          {!column.sort || sort === undefined ? (
            <div className={clsx('contents', column.headerClassName)}>
              {title}
            </div>
          ) : (
            <div
              className={clsx(
                'flex items-center space-x-2',
                column.headerClassName,
              )}
            >
              <Button
                variant="ghost"
                size="sm"
                className="px-0 h-8 text-[12px] group hover:bg-transparent transition-colors duration-150"
                onClick={() => setSort(column.id)}
              >
                {typeof title === 'string' ? (
                  <span className="group-hover:underline">{title}</span>
                ) : (
                  title
                )}
                <div className="opacity-0 group-hover:opacity-100 transition-opacity duration-150 ml-1">
                  <Arrow className="h-4 w-4" />
                </div>
              </Button>
            </div>
          )}
        </div>
      )
    })}
  </div>
)

function SearchBox({
  text,
  setText,
}: {
  text: string
  setText: (text: string) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center mb-3" data-testid="table-search">
      <div className="w-72 relative">
        <Input
          autoFocus
          className="glass-chip h-9 rounded-full border-white/10 pl-4 text-[13px] placeholder:text-white/50 focus-visible:ring-1 focus-visible:ring-white/30 focus-visible:ring-offset-0"
          placeholder={t('sidebar.search')}
          aria-label={t('sidebar.miniSearch')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoCorrect="false"
          autoCapitalize="false"
          spellCheck="false"
        />
        {text !== '' && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-1.5 top-1.5 w-6 h-6 rounded-full"
            onClick={() => setText('')}
            aria-label={t('rimelight.names.clear')}
          >
            <XIcon className="w-4 h-4" />
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * Back to the row this list was left at (0.7.5): the same record at the same
 * height, or the next one that still exists.
 */
function useRemembered<T>({
  viewKey,
  size,
  data,
  order,
  scroller,
  drawn: { placed, start },
}: {
  viewKey?: string
  size: number
  data: T[]
  order: number[]
  scroller: () => HTMLElement | null
  drawn: Rows
}) {
  const { key: entry, pathname } = useLocation()
  const done = useRef(false)
  const latest = useRef({ data, order })
  latest.current = { data, order }
  const any = order.length > 0

  // biome-ignore lint/correctness/useExhaustiveDependencies: once the rows are there
  useLayoutEffect(() => {
    const el = scroller()
    if (!viewKey || !any || !el || done.current) return
    done.current = true
    const spot = recallEntry(viewKey, entry)
    if (!spot || spot.top <= 0) return
    const ids = new Map(order.map((i, at) => [idOf(data[i]), at]))
    const at = findSpot(spot, (k) => ids.get(k) ?? -1)
    el.scrollTop = at >= 0 ? start() + at * size - spot.offset : spot.top
    placed()
    if (el.closest('#main-scroll-area')) claimScroll(pathname)
  }, [any, scroller])

  // biome-ignore lint/correctness/useExhaustiveDependencies: another element only with another theme
  useEffect(() => {
    const el = scroller()
    if (!viewKey || !el) return
    const save = () => {
      if (!done.current) return
      const { data, order } = latest.current
      const top = scrolledTo(el)
      const first = Math.max(0, Math.ceil((top - start()) / size))
      rememberEntry(viewKey, entry, {
        top,
        keys: order.slice(first, first + 12).map((i) => idOf(data[i])),
        offset: start() + first * size - top,
      })
    }
    el.addEventListener('scroll', save, { passive: true })
    return () => el.removeEventListener('scroll', save)
  }, [entry, viewKey, scroller, any])
}
