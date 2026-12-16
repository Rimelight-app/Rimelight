import { useGrid, useVirtualizer } from '@virtual-grid/react'
import {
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

  useLayoutEffect(() => {
    scrollDivRef.current = getMainScrollElement()

    const handleResize = () => {
      const width = window.innerWidth

      if (width >= 1536) {
        setGridColumnsSize(8) // 2xl breakpoint
      } else if (width >= 1024) {
        setGridColumnsSize(6) // lg breakpoint
      } else {
        setGridColumnsSize(4) // default size
      }

      const newSize = calculateSize()
      setSize(newSize)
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

    const resizeObserver = new ResizeObserver(resizeHandler)

    if (scrollDivRef.current) {
      resizeObserver.observe(scrollDivRef.current)
      const page = liquidPage(scrollDivRef.current)
      if (page) resizeObserver.observe(page)
    }

    return () => {
      window.removeEventListener('resize', resizeHandler)
      cancelAnimationFrame(animationFrameId)
      resizeObserver.disconnect()
    }
  }, [calculateSize])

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

  const rowVirtualizer = useVirtualizer(grid.rowVirtualizer)
  const columnVirtualizer = useVirtualizer(grid.columnVirtualizer)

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
    setTimeout(() => {
      rowVirtualizer.scrollToOffset(offsetTop)
      initialScrollRestored.current = true

      // 100ms timeout to allow saving scroll position again avoiding saving wrong offsets
      setTimeout(() => {
        isScrollingSaved.current = false
      }, 100)
    }, 50)

    // Prevent scroll saves while restoring the scroll
    isScrollingSaved.current = true
  }, [routeKey, rowVirtualizer, type])

  // Saving the scroll position: when scrolling pauses and when leaving the
  // page (0.7.1). Until 0.7.0 it was written to localStorage on every
  // frame of a scroll.
  const pendingSave = useRef<{ offsetTop: number; routeKey: string } | null>(
    null,
  )
  const saveTimer = useRef(0)
  const flushSave = useCallback(() => {
    window.clearTimeout(saveTimer.current)
    const p = pendingSave.current
    pendingSave.current = null
    if (p) saveGridClickedItem({ name: type, ...p })
  }, [type])

  useEffect(() => {
    if (isScrollingSaved.current || !initialScrollRestored.current || !routeKey)
      return

    const offsetTop = rowVirtualizer.scrollOffset ?? 0
    if (offsetTop <= 0) return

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

  return (
    <div
      style={{
        width: columnVirtualizer.getTotalSize(),
        height: rowVirtualizer.getTotalSize(),
        position: 'relative',
      }}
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
              <div key={virtualColumn.key} style={item.style}>
                <GridItem child={child} render={children} />
              </div>
            )
          })}
        </Fragment>
      ))}
    </div>
  )
}
