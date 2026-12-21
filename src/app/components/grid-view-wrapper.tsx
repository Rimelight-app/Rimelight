import { useGrid, useVirtualizer } from '@virtual-grid/react'
import {
  CSSProperties,
  Fragment,
  memo,
  ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  GridViewWrapperType,
  getGridClickedItem,
  saveGridClickedItem,
} from '@/utils/gridTools'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { getMainScrollElement } from '@/utils/scrollPageToTop'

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

const px = (n: number) => `${n}px`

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
  const [gridColumnsSize, setGridColumnsSize] = useState(4)
  const [size, setSize] = useState({
    width: defaultWidth,
    height: defaultWidth + titleHeight,
  })
  const initialScrollRestored = useRef(false)
  const isScrollingSaved = useRef(false)
  const initialMeasurementDone = useRef(false)

  const routeKey = location.pathname + location.search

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

  // biome-ignore lint/correctness/useExhaustiveDependencies: liquid: the theme decides which element carries the page width (0.7.4)
  useLayoutEffect(() => {
    scrollDivRef.current = getMainScrollElement()

    let settleTimer = 0
    let first = true
    // 0.7.4 follow-up: the cards follow the page's width in CSS (the grid's
    // --gw is a calc() of its container's width, see the render below), in
    // the browser's own layout pass of every frame. Nothing here writes to
    // the page while it narrows: the observer only restarts the catch-up
    // timer for React and the virtualizers. Before, each frame of the
    // right-hand panel's slide ran this observer, read the page's width and
    // style, wrote --gw and so made the browser lay the page out twice.
    let idle = 0
    const commitSize = () => {
      idle = 0
      const next = calculateSize()
      // Unchanged (the first report after mounting): no React commit.
      setSize((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next,
      )
    }
    // The catch-up re-renders the visible cards (about 10 ms on a slow
    // machine). Once the width has been still for GRID_SETTLE_MS it waits
    // for an idle moment, so it doesn't land in a frame of the Liquid Glass
    // hand-over, a lyric glide or a cover fade (0.7.4 follow-up). Positions
    // are already right (CSS); only the virtualizers' row range catches up.
    const settle = () => {
      window.clearTimeout(settleTimer)
      if (idle) window.cancelIdleCallback(idle)
      idle = 0
      settleTimer = window.setTimeout(() => {
        idle = window.requestIdleCallback(commitSize, { timeout: 400 })
      }, GRID_SETTLE_MS)
    }
    const handleResize = () => {
      const width = window.innerWidth
      const columns = width >= 1536 ? 8 : width >= 1024 ? 6 : 4 // 2xl, lg, default
      if (first || columns !== gridColumnsSize) {
        first = false
        window.clearTimeout(settleTimer)
        if (idle) window.cancelIdleCallback(idle)
        idle = 0
        setGridColumnsSize(columns)
        setSize(calculateSize())
      } else settle()
    }

    let animationFrameId: number

    const resizeHandler = () => {
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId)
      }
      animationFrameId = requestAnimationFrame(handleResize)
    }

    handleResize()
    window.addEventListener('resize', resizeHandler)

    // The page (or, in Liquid Glass, .lg-page) changing width: only the
    // catch-up timer. A height-only change needs nothing.
    let lastWidth = -1
    const resizeObserver = new ResizeObserver((entries) => {
      const w = entries[entries.length - 1]?.contentRect.width ?? -1
      if (w === lastWidth) return
      lastWidth = w
      settle()
    })

    if (scrollDivRef.current) {
      resizeObserver.observe(scrollDivRef.current)
      const page = liquidPage(scrollDivRef.current)
      if (page) resizeObserver.observe(page)
    }

    return () => {
      window.removeEventListener('resize', resizeHandler)
      cancelAnimationFrame(animationFrameId)
      window.clearTimeout(settleTimer)
      if (idle) window.cancelIdleCallback(idle)
      resizeObserver.disconnect()
    }
  }, [calculateSize, gridColumnsSize, liquid])

  const grid = useGrid({
    scrollRef: scrollDivRef,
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

  const rowVirtualizer = useVirtualizer({
    ...grid.rowVirtualizer,
    observeElementRect: observeHeightOnly,
  })
  const columnVirtualizer = useVirtualizer({
    ...grid.columnVirtualizer,
    observeElementRect: observeAllColumns,
  })
  const layout = { padding, gap, titleHeight }

  // biome-ignore lint/correctness/useExhaustiveDependencies: initial grid measurement
  useLayoutEffect(() => {
    rowVirtualizer.measure()
    columnVirtualizer.measure()

    initialMeasurementDone.current = true
  }, [
    rowVirtualizer,
    columnVirtualizer,
    grid.virtualItemHeight,
    grid.virtualItemWidth,
  ])

  // Restoring scroll position
  useLayoutEffect(() => {
    // Awaits initial measurement before restoring
    if (!initialMeasurementDone.current || initialScrollRestored.current) return

    const savedRowPosition = getGridClickedItem({ name: type })
    if (!savedRowPosition) {
      initialScrollRestored.current = true
      return
    }

    const offsetTop = savedRowPosition[routeKey] ?? 0
    if (offsetTop <= 0) {
      initialScrollRestored.current = true
      return
    }

    // 50ms timeout to ensure the grid was rendered
    let unblock = 0
    const restore = window.setTimeout(() => {
      rowVirtualizer.scrollToOffset(offsetTop)
      initialScrollRestored.current = true

      // 100ms timeout to allow saving scroll position again avoiding saving wrong offsets
      unblock = window.setTimeout(() => {
        isScrollingSaved.current = false
      }, 100)
    }, 50)

    // Prevent scroll saves while restoring the scroll
    isScrollingSaved.current = true
    // 0.7.4: leaving before the restore runs cancels it (it used to scroll
    // whatever grid was there 50 ms later).
    return () => {
      window.clearTimeout(restore)
      window.clearTimeout(unblock)
      isScrollingSaved.current = false
    }
  }, [routeKey, rowVirtualizer, type])

  // Saving the scroll position: when scrolling pauses and when leaving the
  // page (0.7.1). Until 0.7.0 it was written to localStorage on every
  // frame of a scroll.
  const pendingSave = useRef<{ offsetTop: number; routeKey: string } | null>(
    null,
  )
  const saveTimer = useRef(0)
  const lastOffset = useRef<{ offsetTop: number; routeKey: string } | null>(
    null,
  )
  const flushSave = useCallback(() => {
    window.clearTimeout(saveTimer.current)
    const p = pendingSave.current
    pendingSave.current = null
    if (p) saveGridClickedItem({ name: type, ...p })
  }, [type])

  useEffect(() => {
    const offsetTop = rowVirtualizer.scrollOffset ?? 0
    // A return to the top is saved too (0.7.4: only offsets above 0 were,
    // so going back to the top and leaving restored the old position).
    // Only after this route has been away from the top (also by a restore),
    // so a fresh page at 0 never overwrites a position saved earlier.
    const scrolledAway =
      lastOffset.current?.routeKey === routeKey &&
      lastOffset.current.offsetTop > 0
    lastOffset.current = { offsetTop, routeKey }
    if (isScrollingSaved.current || !initialScrollRestored.current || !routeKey)
      return
    if (offsetTop < 0 || (offsetTop === 0 && !scrolledAway)) return

    pendingSave.current = { offsetTop, routeKey }
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(flushSave, GRID_SAVE_PAUSE_MS)
  }, [routeKey, rowVirtualizer.scrollOffset, flushSave])

  // Leaving the page (or the route changing under the same grid) saves what
  // is still waiting.
  // biome-ignore lint/correctness/useExhaustiveDependencies: routeKey: also flush when the route changes
  useEffect(() => flushSave, [flushSave, routeKey])
  useEffect(() => {
    window.addEventListener('pagehide', flushSave)
    return () => window.removeEventListener('pagehide', flushSave)
  }, [flushSave])

  // The grid's own box is a size container, so 100cqw is the width the
  // cards share: the same width calculateSize() reads, without JavaScript.
  const fixed = 2 * padding + (gridColumnsSize - 1) * gap
  return (
    <div style={{ containerType: 'inline-size' }}>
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
