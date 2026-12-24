import {
  CSSProperties,
  memo,
  ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { useLocation } from 'react-router-dom'
import {
  followPage,
  pageHasPanel,
  panelRoom,
} from '@/app/components/glass/page-glide'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { type Rows, useRows } from '@/app/components/list/use-rows'
import {
  GridViewWrapperType,
  getGridSpot,
  saveGridSpot,
} from '@/utils/gridTools'
import { getMainScrollElement } from '@/utils/scrollPageToTop'
import {
  claimScroll,
  findSpot,
  recallEntry,
  rememberEntry,
  type ViewSpot,
} from '@/utils/view-memory'
import { anchorRow, pushPerPixel, scrollForItem } from './grid-anchor'

/**
 * One card. While the page is resized (the right-hand panel sliding in or
 * out, the window being dragged) the grid re-renders every frame with new
 * card sizes; the card itself only needs to re-render when its item changes,
 * so only the positioned box around it updates (0.6.8).
 */
const GridItem = memo(function GridItem<T>({
  child,
  render,
}: {
  child: T
  render: (child: T) => ReactNode
}) {
  return render(child)
}) as <T>(props: { child: T; render: (child: T) => ReactNode }) => ReactNode

/** The grid's scroll position is saved once scrolling pauses this long. */
const GRID_SAVE_PAUSE_MS = 250

/**
 * 0.7.1: while the page's width changes (the window being dragged; for the
 * right-hand panel it jumps, page-glide.ts) the cards are placed by CSS from
 * one variable, --gw
 * (a card's width), written straight to the grid on each frame. React and the
 * virtualizers catch up once the width has been still this long. Until 0.7.0
 * the grid rendered again on every frame of it. Same positions: the CSS
 * below is @virtual-grid's own layout (padding, gaps, the gap on the leading
 * side of every card but the first in a row or column).
 */
const GRID_SETTLE_MS = 150

/** How far the list may be scrolled before the catch-up stops waiting for
 * the scrolling to pause: well inside the rows drawn past the edges. */
const GRID_MAX_LAG_ROWS = 12

const px = (n: number) => `${n}px`

/** 2xl, lg, default. */
const columnsFor = (width: number) =>
  width >= 1536 ? 8 : width >= 1024 ? 6 : 4

type GridLayout = { padding: number; gap: number; titleHeight: number }

function itemStyle(
  row: number,
  col: number,
  { padding, gap, titleHeight }: GridLayout,
): CSSProperties {
  const x =
    col === 0
      ? px(padding)
      : `calc(${px(padding)} + ${col} * var(--gw) + ${px((col - 1) * gap)})`
  const y =
    row === 0
      ? '0px'
      : `calc(${row} * (var(--gw) + ${px(titleHeight)}) + ${px((row - 1) * gap)})`
  return {
    // --gw is registered as not inherited (index.css): only these boxes take it.
    '--gw': 'inherit',
    position: 'absolute',
    top: 0,
    left: 0,
    width: col === 0 ? 'var(--gw)' : `calc(var(--gw) + ${px(gap)})`,
    height:
      row === 0
        ? `calc(var(--gw) + ${px(titleHeight)})`
        : `calc(var(--gw) + ${px(titleHeight + gap)})`,
    transform: `translateX(${x}) translateY(${y})`,
    padding: `${row === 0 ? 0 : gap}px 0px 0px ${col === 0 ? 0 : gap}px`,
    boxSizing: 'border-box',
    readingOrder: `${row * 100 + col}`,
  } as CSSProperties
}

/** What has the page's width: beside the right-hand panel it gets narrower. */
const pageOf = (scroll: HTMLElement) =>
  scroll.querySelector<HTMLElement>('.cp-page-in') ?? scroll

/** Without its padding: Liquid Glass keeps its distance from the glass so. */
function innerWidth(page: HTMLElement) {
  const st = getComputedStyle(page)
  return (
    page.clientWidth -
    (Number.parseFloat(st.paddingLeft) || 0) -
    (Number.parseFloat(st.paddingRight) || 0)
  )
}

const keyOf = (item: unknown) => String((item as { id?: string })?.id ?? '')

/** One place of the grid. Scrolling gives it the next card. */
const GridCell = memo(function GridCell<T>({
  row,
  col,
  layout,
  child,
  render,
}: {
  row: number
  col: number
  layout: GridLayout
  child: T
  render: (child: T) => ReactNode
}) {
  return (
    <div
      data-row-index={row}
      data-grid-key={keyOf(child)}
      style={itemStyle(row, col, layout)}
    >
      <GridItem child={child} render={render} />
    </div>
  )
}) as <T>(props: {
  row: number
  col: number
  layout: GridLayout
  child: T
  render: (child: T) => ReactNode
}) => ReactNode

type GridViewWrapperProps<T> = {
  list: T[]
  children: (child: T) => ReactNode
  titleHeight?: number
  gap?: number
  padding?: number
  defaultWidth?: number
  type: GridViewWrapperType
  /** There is more to load: loads it. */
  more?: () => void
}

export function GridViewWrapper<T>({
  list,
  children,
  titleHeight = 40,
  gap = 16,
  padding = 32,
  defaultWidth = 181,
  type,
  more,
}: GridViewWrapperProps<T>) {
  const scrollDivRef = useRef<HTMLDivElement | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)
  // Known before the first render (0.7.5): starting with four and correcting
  // it drew the whole grid twice, and a place restored in between was wrong.
  const [gridColumnsSize, setGridColumnsSize] = useState(() =>
    columnsFor(window.innerWidth),
  )
  const [size, setSize] = useState({
    width: defaultWidth,
    height: defaultWidth + titleHeight,
    /** The height beside the right-hand panel: the lowest it gets. */
    least: defaultWidth + titleHeight,
  })
  const initialScrollRestored = useRef(false)

  // The router's location: until 0.7.4 this read the window's own, which is
  // the same for every page of the app, so all album filters shared one place.
  const { pathname, search, key: entry, state } = useLocation()
  const routeKey = pathname + search

  const rows = useMemo(
    () => Math.ceil(list.length / gridColumnsSize),
    [gridColumnsSize, list.length],
  )

  // Another theme has another padding on the page.
  const liquid = useIsLiquid()
  const calculateSize = useCallback(() => {
    if (!scrollDivRef.current) {
      const height = defaultWidth + titleHeight
      return { width: defaultWidth, height, least: height }
    }
    const width =
      (innerWidth(pageOf(scrollDivRef.current)) -
        padding * 2 -
        (gridColumnsSize - 1) * gap) /
      gridColumnsSize
    const height = width + titleHeight
    return {
      width,
      height,
      least: pageHasPanel() ? height : height - panelRoom() / gridColumnsSize,
    }
  }, [defaultWidth, gap, gridColumnsSize, padding, titleHeight])

  // The card held in place while the width changes (grid-anchor.ts): `card`
  // is the card width it started from, `per` the push per pixel. Kept outside
  // React: it lives in one style on the grid and ends with the next commit.
  const hold = useRef<{ card: number; per: number; from: number } | null>(null)
  const isHeld = useCallback(() => hold.current !== null, [])
  // The row held last and where that left the page: opening and closing the
  // panel without scrolling in between hold the same one, so they cancel out.
  const lastHeld = useRef<{ row: number; columns: number; at: number } | null>(
    null,
  )
  /** The page's width that is taken care of. */
  const width = useRef(-1)
  const sizeRef = useRef(size)
  sizeRef.current = size
  const drawnRef = useRef<Rows | null>(null)
  const metrics = useCallback(
    (card: number) => {
      const scroll = scrollDivRef.current
      const el = gridRef.current
      if (!scroll || !el) return null
      const pushed = hold.current
        ? hold.current.per * (hold.current.card - card)
        : 0
      return {
        card,
        titleHeight,
        gap,
        rows,
        top:
          el.getBoundingClientRect().top -
          scroll.getBoundingClientRect().top +
          scroll.scrollTop -
          pushed,
      }
    },
    [gap, rows, titleHeight],
  )
  /** Starts holding the first visible row. `narrower`: how much narrower the
   * page is about to get (negative: wider), when that is known. */
  const startHold = useCallback(
    (narrower?: number) => {
      const scroll = scrollDivRef.current
      const el = gridRef.current
      if (hold.current || !scroll || !el || scroll.scrollTop <= 0) return
      const card = sizeRef.current.width
      const g = metrics(card)
      if (!g) return
      // At the top of the page the grid starts right under the header, so
      // its own top says how much of the view the header covers.
      const covered = Math.min(g.top, scroll.clientHeight / 3)
      const last = lastHeld.current
      const row =
        last?.columns === gridColumnsSize &&
        Math.abs(last.at - scroll.scrollTop) < 1
          ? last.row
          : anchorRow(g, scroll.scrollTop, covered, scroll.clientHeight)
      lastHeld.current = { row, columns: gridColumnsSize, at: -1 }
      const cards = narrower === undefined ? 0 : narrower / gridColumnsSize
      const per = pushPerPixel(
        row,
        scroll.scrollTop,
        cards
          ? {
              narrower: cards,
              maxScrollTop:
                scroll.scrollHeight - scroll.clientHeight - rows * cards,
              dpr: window.devicePixelRatio || 1,
            }
          : undefined,
      )
      if (!per) return
      hold.current = { card, per, from: scroll.scrollTop }
      el.style.top = `calc(${per} * (${px(card)} - var(--gw)))`
    },
    [gridColumnsSize, metrics, rows],
  )
  /** Turns the push into scroll position for card width `card`. */
  const endHold = useCallback((card: number) => {
    const h = hold.current
    const scroll = scrollDivRef.current
    const el = gridRef.current
    if (!h || !scroll || !el) return
    hold.current = null
    const top = scroll.scrollTop - h.per * (h.card - card)
    el.style.top = ''
    scroll.scrollTop = top
    if (lastHeld.current) lastHeld.current.at = scroll.scrollTop
  }, [])
  /** The page has its new width: the cards' size, the place, the rows. */
  const take = useCallback(() => {
    const next = calculateSize()
    endHold(next.width)
    if (scrollDivRef.current)
      width.current = innerWidth(pageOf(scrollDivRef.current))
    const last = sizeRef.current
    // The scroll event comes a frame later; the rows for this place now.
    if (last.width === next.width && last.least === next.least) {
      drawnRef.current?.placed()
      return
    }
    drawnRef.current?.look()
    setSize(next)
  }, [calculateSize, endHold])

  // The right-hand panel comes or goes: the page's width jumps, and with it
  // the cards, their number stays. The row at the top is held over the jump,
  // and the rows for the new size are there before anything is drawn.
  useLayoutEffect(
    () => followPage({ before: (wider) => startHold(-wider), after: take }),
    [startHold, take],
  )

  // The columns changed (the window crossed a breakpoint): the card that was
  // first stays first, in its new row.
  const refind = useRef<{ index: number; offset: number } | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs for the new column count only
  useLayoutEffect(() => {
    const want = refind.current
    refind.current = null
    const scroll = scrollDivRef.current
    const g = metrics(calculateSize().width)
    if (!want || !scroll || !g) return
    scroll.scrollTop = scrollForItem(
      g,
      gridColumnsSize,
      want.index,
      want.offset,
    )
    drawnRef.current?.placed()
  }, [gridColumnsSize])

  // biome-ignore lint/correctness/useExhaustiveDependencies: liquid: the theme decides which element carries the page width (0.7.4)
  useLayoutEffect(() => {
    scrollDivRef.current = getMainScrollElement()
    const scroll = scrollDivRef.current

    let settleTimer = 0
    let first = true
    // The cards follow the page's width in CSS (the grid's --gw is a calc()
    // of its container's width, see the render below), in the browser's own
    // layout pass of every frame; nothing here writes to the page while it
    // narrows. React and the virtualizers catch up once (0.7.4 follow-up).
    let idle = 0
    let lastScroll = 0
    const commitSize = () => {
      idle = 0
      // The user is scrolling: moving the scroll position now would stop a
      // wheel's glide. The held card is right meanwhile; wait for a pause,
      // unless the rows drawn so far are about to run out.
      const h = hold.current
      if (
        h &&
        scroll &&
        performance.now() - lastScroll < GRID_SETTLE_MS &&
        Math.abs(scroll.scrollTop - h.from) <
          GRID_MAX_LAG_ROWS * sizeRef.current.height
      ) {
        settle()
        return
      }
      flushSync(take)
    }
    // The catch-up re-renders the visible cards (about 10 ms on a slow
    // machine). Once the width has been still for GRID_SETTLE_MS it waits
    // for an idle moment, so it doesn't land in a frame of the Liquid Glass
    // hand-over, a lyric glide or a cover fade (0.7.4 follow-up). What is on
    // screen is already right (CSS), so waiting shows nothing wrong.
    const cancel = () => {
      window.clearTimeout(settleTimer)
      if (idle) window.cancelIdleCallback(idle)
      idle = 0
    }
    const settle = () => {
      cancel()
      settleTimer = window.setTimeout(() => {
        idle = window.requestIdleCallback(commitSize, { timeout: 400 })
      }, GRID_SETTLE_MS)
    }
    const handleResize = () => {
      const columns = columnsFor(window.innerWidth)
      if (first || columns !== gridColumnsSize) {
        cancel()
        if (!first && scroll) {
          const card = calculateSize().width
          // This frame's resize observers haven't run yet: hold from the old
          // width, or the row under the header is read off the new cards.
          startHold()
          endHold(card)
          const g = metrics(card)
          if (g && scroll.scrollTop > 0) {
            const row = anchorRow(
              g,
              scroll.scrollTop,
              Math.min(g.top, scroll.clientHeight / 3),
              scroll.clientHeight,
            )
            refind.current = {
              index: row * gridColumnsSize,
              offset: scrollForItem(g, 1, row, 0) - scroll.scrollTop,
            }
          }
        }
        const catchUp = () => {
          setGridColumnsSize(columns)
          take()
        }
        // In this very frame, before the observer below sees the new width
        // and holds a row of the old columns.
        if (first) catchUp()
        else flushSync(catchUp)
        first = false
      } else settle()
    }

    let animationFrameId: number

    const resizeHandler = () => {
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId)
      }
      animationFrameId = requestAnimationFrame(handleResize)
    }
    const scrolled = () => {
      lastScroll = performance.now()
    }

    handleResize()
    window.addEventListener('resize', resizeHandler)
    scroll?.addEventListener('scroll', scrolled, { passive: true })

    // The page changing its width (a dragged window edge): hold the first
    // card, before this frame is drawn, and restart the catch-up timer. A
    // change of its height needs nothing, nor does the width that was already
    // followed beside the panel (above).
    const page = scroll && pageOf(scroll)
    const resizeObserver = new ResizeObserver(() => {
      const now = page ? innerWidth(page) : -1
      const last = width.current
      if (now === last) return
      width.current = now
      if (last >= 0) startHold()
      settle()
    })
    if (page) resizeObserver.observe(page)

    return () => {
      window.removeEventListener('resize', resizeHandler)
      scroll?.removeEventListener('scroll', scrolled)
      cancelAnimationFrame(animationFrameId)
      cancel()
      resizeObserver.disconnect()
    }
  }, [calculateSize, gridColumnsSize, liquid, take])

  const drawn = useRows({
    scroller: getMainScrollElement,
    box: gridRef,
    held: isHeld,
    more,
    count: rows,
    size: size.height + gap,
    least: size.least + gap,
    ahead: 5,
    behind: 1,
  })
  drawnRef.current = drawn
  const layout = useMemo(
    () => ({ padding, gap, titleHeight }),
    [padding, gap, titleHeight],
  )

  // Back at the place this page was left: the same record at the same height
  // (0.7.5). Before the first drawing, so the page never shows its top first.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, for the page as it opens
  useLayoutEffect(() => {
    if (initialScrollRestored.current) return
    initialScrollRestored.current = true
    // A genre opened again starts at its top, as it always did; going Back to
    // it returns to the place.
    const spot =
      recallEntry(type, entry) ??
      (type === 'genre' || state?.fromTop
        ? undefined
        : getGridSpot(type, routeKey))
    const scroll = scrollDivRef.current
    const g = metrics(calculateSize().width)
    if (!scroll || !g) return
    if (!spot) {
      // Another filter of the same page: the page itself didn't change.
      scroll.scrollTop = 0
      return
    }
    if (spot.top <= 0 && !spot.focus) return
    const index = findSpot(spot, (k) => list.findIndex((x) => keyOf(x) === k))
    const top =
      index >= 0
        ? scrollForItem(g, gridColumnsSize, index, spot.offset)
        : spot.top
    if (spot.top > 0) {
      scroll.scrollTop = top
      drawn.placed()
      claimScroll(pathname)
    }
    if (!spot.focus) return
    // The card that was opened gets the keyboard back once it is drawn,
    // unless something else has taken it.
    const raf = requestAnimationFrame(() => {
      const card = gridRef.current?.querySelector<HTMLElement>(
        `[data-grid-key="${CSS.escape(spot.focus ?? '')}"] a[href], [data-grid-key="${CSS.escape(spot.focus ?? '')}"] button`,
      )
      if (document.activeElement === document.body)
        card?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(raf)
  }, [])

  // Saving the place: when scrolling pauses and when leaving the page
  // (0.7.1). Until 0.7.0 it was written to localStorage on every frame.
  const latest = useRef({ list, columns: gridColumnsSize, routeKey, entry })
  const pendingSave = useRef(false)
  const saveTimer = useRef(0)
  const spotNow = useCallback((): ViewSpot | null => {
    const scroll = scrollDivRef.current
    const g = metrics(calculateSize().width)
    if (!scroll || !g) return null
    const { list, columns } = latest.current
    const row = anchorRow(
      g,
      scroll.scrollTop,
      Math.min(g.top, scroll.clientHeight / 3),
      scroll.clientHeight,
    )
    const focused = document.activeElement
      ?.closest<HTMLElement>('[data-grid-key]')
      ?.getAttribute('data-grid-key')
    return {
      top: scroll.scrollTop,
      keys: list
        .slice(row * columns, row * columns + 12)
        .map((x) => String((x as { id?: string })?.id ?? '')),
      offset: scrollForItem(g, 1, row, 0) - scroll.scrollTop,
      focus: focused ?? undefined,
    }
  }, [calculateSize, metrics])
  const spotRef = useRef<ViewSpot | null>(null)
  const flushSave = useCallback(() => {
    window.clearTimeout(saveTimer.current)
    const spot = spotRef.current
    if (!pendingSave.current || !spot) return
    pendingSave.current = false
    const { routeKey, entry } = latest.current
    rememberEntry(type, entry, spot)
    saveGridSpot({ name: type, routeKey, spot })
  }, [type])
  /** Reads the place now (the page is still there) and saves it soon. */
  const note = useCallback(() => {
    spotRef.current = spotNow()
    pendingSave.current = true
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(flushSave, GRID_SAVE_PAUSE_MS)
  }, [flushSave, spotNow])

  // Always the newest one: more albums arriving must not take the listeners
  // below away and with them the place that is about to be saved (0.8.0).
  const noteRef = useRef(note)
  noteRef.current = note
  /** The timer of a scroll whose place isn't worked out yet. */
  const scrolling = useRef(0)
  // Left right after a scroll: where the page stands now, not where it stood
  // before (until 0.7.5 it was a matter of luck). Runs before the one below.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another page
  useLayoutEffect(
    () => () => {
      if (!scrolling.current) return
      window.clearTimeout(scrolling.current)
      scrolling.current = 0
      noteRef.current()
    },
    [entry, routeKey],
  )

  // Leaving the page (or its filter changing under the same grid) saves what
  // is still waiting, for the page it belongs to.
  useLayoutEffect(() => {
    latest.current = { list, columns: gridColumnsSize, routeKey, entry }
    return flushSave
  }, [entry, flushSave, gridColumnsSize, list, routeKey])
  useEffect(() => {
    const scroll = scrollDivRef.current
    // A return to the top is saved too (0.7.4). The place is worked out once
    // the scrolling pauses, not on every event.
    const onScroll = () => {
      window.clearTimeout(scrolling.current)
      scrolling.current = window.setTimeout(() => {
        scrolling.current = 0
        noteRef.current()
      }, 80)
    }
    // A card opened by click or key: where we are at that moment.
    const onOpen = () => noteRef.current()
    const grid = gridRef.current
    scroll?.addEventListener('scroll', onScroll, { passive: true })
    grid?.addEventListener('focusin', onOpen)
    grid?.addEventListener('click', onOpen, true)
    window.addEventListener('pagehide', flushSave)
    return () => {
      window.clearTimeout(scrolling.current)
      scrolling.current = 0
      scroll?.removeEventListener('scroll', onScroll)
      grid?.removeEventListener('focusin', onOpen)
      grid?.removeEventListener('click', onOpen, true)
      window.removeEventListener('pagehide', flushSave)
    }
  }, [flushSave])

  // The grid's own box is a size container, so 100cqw is the width the
  // cards share: the same width calculateSize() reads, without JavaScript.
  const fixed = 2 * padding + (gridColumnsSize - 1) * gap
  return (
    // The browser's own scroll anchoring would move the page as well while a
    // card is held (and picks a card of its own choice): off for the grid.
    <div style={{ containerType: 'inline-size', overflowAnchor: 'none' }}>
      <div
        ref={gridRef}
        style={
          {
            '--gw': `calc((100cqw - ${px(fixed)}) / ${gridColumnsSize})`,
            width: `calc(${px(2 * padding + (gridColumnsSize - 1) * gap)} + ${gridColumnsSize} * var(--gw))`,
            height:
              rows > 0
                ? `calc(${rows} * (var(--gw) + ${px(titleHeight)}) + ${px((rows - 1) * gap)})`
                : 0,
            position: 'relative',
            readingFlow: 'source-order',
          } as CSSProperties
        }
      >
        {/* One flat list: in a list of lists React names the rows by their
            place, and every step made all cards anew. */}
        {drawn.rows.flatMap((row) =>
          list
            .slice(row * gridColumnsSize, (row + 1) * gridColumnsSize)
            .map((child, col) => (
              <GridCell
                // The element's own name, not the record's: it is reused.
                key={`${row % drawn.pool}-${col}`}
                row={row}
                col={col}
                layout={layout}
                child={child}
                render={children}
              />
            )),
        )}
      </div>
    </div>
  )
}
