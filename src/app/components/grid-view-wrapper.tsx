import { useGrid, useVirtualizer } from '@virtual-grid/react'
import {
  CSSProperties,
  Fragment,
  memo,
  ReactNode,
  RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { usePanelMotion } from '@/app/components/glass/panel-motion'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import {
  GridViewWrapperType,
  getGridSpot,
  saveGridSpot,
} from '@/utils/gridTools'
import { observeScrollTop, withLead } from '@/utils/scroll-top'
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
 * 0.7.1: while the page's width changes (the right-hand panel sliding, the
 * window being dragged) the cards are placed by CSS from one variable, --gw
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

/** The row virtualizer only needs the scroll area's height. */
function observeHeightOnly(
  instance: { scrollElement: Element | Window | null },
  cb: (rect: { width: number; height: number }) => void,
) {
  const el = instance.scrollElement
  if (!(el instanceof Element)) return
  let height = -1
  const report = () => {
    const h = el.clientHeight
    if (h === height) return
    height = h
    cb({ width: el.clientWidth, height: h })
  }
  report()
  const ro = new ResizeObserver(report)
  ro.observe(el)
  return () => ro.disconnect()
}

/** Columns are all drawn (8 at most): no need to follow the width. */
function observeAllColumns(
  _instance: unknown,
  cb: (rect: { width: number; height: number }) => void,
) {
  cb({ width: 1e7, height: 1 })
  return () => undefined
}

const noOffset = () => undefined

const px = (n: number) => `${n}px`

/** 2xl, lg, default. */
const columnsFor = (width: number) =>
  width >= 1536 ? 8 : width >= 1024 ? 6 : 4

function itemStyle(
  row: number,
  col: number,
  {
    padding,
    gap,
    titleHeight,
  }: { padding: number; gap: number; titleHeight: number },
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
  } as CSSProperties
}

function liquidPage(scroll: HTMLElement) {
  return scroll.querySelector<HTMLElement>('.lg-page')
}

function pagePadding(page: HTMLElement) {
  const st = getComputedStyle(page)
  return (
    (Number.parseFloat(st.paddingLeft) || 0) +
    (Number.parseFloat(st.paddingRight) || 0)
  )
}

type GridViewWrapperProps<T> = {
  list: T[]
  children: (child: T) => ReactNode
  titleHeight?: number
  gap?: number
  padding?: number
  defaultWidth?: number
  type: GridViewWrapperType
}

export function GridViewWrapper<T>({
  list,
  children,
  titleHeight = 40,
  gap = 16,
  padding = 32,
  defaultWidth = 181,
  type,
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

  // Liquid Glass moves the page's width into .lg-page: a theme switch on
  // this page must observe the other element (0.7.4: the grid kept the old
  // theme's observer and stopped following the right-hand panel).
  const liquid = useIsLiquid()
  const calculateSize = useCallback(() => {
    if (!scrollDivRef.current) {
      return {
        width: defaultWidth,
        height: defaultWidth + titleHeight,
      }
    }

    // Liquid Glass (0.7.0): the scroll area runs under the glass edge to
    // edge and the page keeps its distance inside it (.lg-page padding, which
    // grows while the right-hand panel is open), so the grid takes the page's
    // inner width. Glass has no .lg-page and keeps using the scroll area.
    const page = liquidPage(scrollDivRef.current)
    const pageWidth = page
      ? page.clientWidth - pagePadding(page)
      : scrollDivRef.current.offsetWidth
    const gapsDifference = (gridColumnsSize - 1) * gap
    const bothSidesPaddingSize = padding * 2
    const remainSpace = pageWidth - bothSidesPaddingSize - gapsDifference

    const width = remainSpace / gridColumnsSize
    const height = width + titleHeight

    return {
      width,
      height,
    }
  }, [defaultWidth, gap, gridColumnsSize, padding, titleHeight])

  // The card held in place while the width changes (grid-anchor.ts): `card`
  // is the card width it started from, `per` the push per pixel. Kept outside
  // React: it lives in one style on the grid and ends with the next commit.
  const hold = useRef<{ card: number; per: number; from: number } | null>(null)
  // The row held last and where that left the page: opening and closing the
  // panel without scrolling in between hold the same one, so they cancel out.
  const lastHeld = useRef<{ row: number; columns: number; at: number } | null>(
    null,
  )
  const sizeRef = useRef(size)
  sizeRef.current = size
  const virtualRef = useRef<{ scrollOffset: number | null } | null>(null)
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
    // The virtualizer hears of it with the scroll event, a frame later; it
    // draws the rows for this place now.
    if (virtualRef.current) virtualRef.current.scrollOffset = scroll.scrollTop
  }, [])

  // The right-hand panel is about to move: hold before the page does. The
  // page's inset changes by the panel's width and its gap (base.tsx).
  useLayoutEffect(
    () =>
      usePanelMotion.subscribe((s, prev) => {
        if (s.shown === prev.shown) return
        const root = getComputedStyle(document.documentElement)
        const width = Number.parseFloat(
          root.getPropertyValue('--side-panel-width'),
        )
        if (Number.isFinite(width)) startHold((s.shown ? 1 : -1) * (width + 12))
      }),
    [startHold],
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
    if (virtualRef.current) virtualRef.current.scrollOffset = scroll.scrollTop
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
    const apply = () => {
      const next = calculateSize()
      endHold(next.width)
      // Unchanged (the first report after mounting): no React commit.
      setSize((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next,
      )
    }
    const commitSize = () => {
      idle = 0
      // The user is scrolling: moving the scroll position now would stop a
      // wheel's glide. The held card is right meanwhile; wait for a pause,
      // unless the rows drawn so far are about to run out.
      const h = hold.current
      // The panel is still sliding, only slowly (a stall longer than the
      // wait): the width isn't final. It always ends (panel-motion.ts).
      const { phase } = usePanelMotion.getState()
      if (phase === 'opening' || phase === 'closing') {
        settle()
        return
      }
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
      flushSync(apply)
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
          apply()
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

    // The page (or, in Liquid Glass, .lg-page) changing width: hold the first
    // card (the panel already did, a dragged window edge starts here, before
    // this frame is drawn) and restart the catch-up timer. A height-only
    // change needs nothing.
    let lastWidth = -1
    const resizeObserver = new ResizeObserver((entries) => {
      const w = entries[entries.length - 1]?.contentRect.width ?? -1
      if (w === lastWidth) return
      if (lastWidth >= 0) startHold()
      lastWidth = w
      settle()
    })

    if (scroll) {
      const page = liquidPage(scroll)
      resizeObserver.observe(page ?? scroll)
    }

    return () => {
      window.removeEventListener('resize', resizeHandler)
      scroll?.removeEventListener('scroll', scrolled)
      cancelAnimationFrame(animationFrameId)
      cancel()
      resizeObserver.disconnect()
    }
  }, [calculateSize, gridColumnsSize, liquid])

  const grid = useGrid({
    // The hook reads it only after the first draw.
    scrollRef: scrollDivRef as RefObject<HTMLElement>,
    count: list.length,
    totalCount: list.length,
    columns: gridColumnsSize,
    rows,
    size,
    padding: {
      x: padding,
    },
    gap,
    overscan: 5,
  })

  const rowHeight = useRef(1)
  rowHeight.current = grid.virtualItemHeight
  const rangeExtractor = useMemo(
    () =>
      withLead(
        () => scrollDivRef.current,
        () => rowHeight.current,
      ),
    [],
  )
  const rowVirtualizer = useVirtualizer({
    ...grid.rowVirtualizer,
    observeElementRect: observeHeightOnly,
    observeElementOffset: observeScrollTop,
    rangeExtractor,
  })
  const columnVirtualizer = useVirtualizer({
    ...grid.columnVirtualizer,
    observeElementRect: observeAllColumns,
    // All columns are always there, and nothing scrolls sideways.
    observeElementOffset: noOffset,
  })
  virtualRef.current = rowVirtualizer
  const layout = { padding, gap, titleHeight }

  // biome-ignore lint/correctness/useExhaustiveDependencies: initial grid measurement
  useLayoutEffect(() => {
    rowVirtualizer.measure()
    columnVirtualizer.measure()
  }, [
    rowVirtualizer,
    columnVirtualizer,
    grid.virtualItemHeight,
    grid.virtualItemWidth,
  ])

  const keyOf = (item: T) => String((item as { id?: string })?.id ?? '')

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
      rowVirtualizer.scrollOffset = scroll.scrollTop
      rowVirtualizer.measure()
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

  // Leaving the page (or its filter changing under the same grid) saves what
  // is still waiting, for the page it belongs to.
  useLayoutEffect(() => {
    latest.current = { list, columns: gridColumnsSize, routeKey, entry }
    return flushSave
  }, [entry, flushSave, gridColumnsSize, list, routeKey])
  useEffect(() => {
    const scroll = scrollDivRef.current
    let timer = 0
    // A return to the top is saved too (0.7.4). The place is worked out once
    // the scrolling pauses, not on every event.
    const onScroll = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(note, 80)
    }
    // A card opened by click or key: where we are at that moment.
    const onOpen = () => note()
    const grid = gridRef.current
    scroll?.addEventListener('scroll', onScroll, { passive: true })
    grid?.addEventListener('focusin', onOpen)
    grid?.addEventListener('click', onOpen, true)
    window.addEventListener('pagehide', flushSave)
    return () => {
      window.clearTimeout(timer)
      scroll?.removeEventListener('scroll', onScroll)
      grid?.removeEventListener('focusin', onOpen)
      grid?.removeEventListener('click', onOpen, true)
      window.removeEventListener('pagehide', flushSave)
    }
  }, [flushSave, note])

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
          } as CSSProperties
        }
      >
        {rowVirtualizer.getVirtualItems().map((virtualRow) => (
          <Fragment key={virtualRow.key}>
            {columnVirtualizer.getVirtualItems().map((virtualColumn) => {
              const item = grid.getVirtualItem({
                row: virtualRow,
                column: virtualColumn,
              })

              if (!item) return null

              const child = list[item.index]

              return (
                <div
                  key={virtualColumn.key}
                  data-grid-key={keyOf(child)}
                  style={itemStyle(
                    virtualRow.index,
                    virtualColumn.index,
                    layout,
                  )}
                >
                  <GridItem child={child} render={children} />
                </div>
              )
            })}
          </Fragment>
        ))}
      </div>
    </div>
  )
}
