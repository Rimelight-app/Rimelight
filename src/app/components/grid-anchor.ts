/**
 * Keeping the same card under the eye while the grid's width changes (0.7.5).
 *
 * Cards are square, so when the page narrows (the right-hand panel opening,
 * the window being dragged) every row gets shorter and everything below the
 * first row moves up: deep in Albums the visible card used to be replaced by
 * one from many rows further down. The row at the top now keeps its place.
 *
 * Row r starts at r × (card + title + gap), so a card that gets d pixels
 * narrower moves it up by r × d. The grid is pushed down by the same amount
 * with one CSS expression of the card's own width, worked out by the browser
 * in the layout it does anyway: no script per frame. Once the width is still,
 * the push is turned into scroll position in a single step, with nothing
 * moving on screen.
 *
 * Plain numbers only (tools/dev-rig/grid-anchor-unit.mjs).
 */
export interface GridMetrics {
  /** A card's width (= its picture's height). */
  card: number
  titleHeight: number
  gap: number
  rows: number
  /** The first row's top inside the scrolled content, at rest. */
  top: number
}

const rowHeight = (g: GridMetrics) => g.card + g.titleHeight + g.gap

/**
 * The row to hold: the first one that starts below `covered` (the pinned
 * header), or the one already passing under it when none does.
 */
export function anchorRow(
  g: GridMetrics,
  scrollTop: number,
  covered: number,
  view: number,
) {
  const r = (scrollTop + covered - g.top) / rowHeight(g)
  const next = Math.ceil(r - 0.01)
  const row =
    g.top + next * rowHeight(g) - scrollTop < view ? next : Math.floor(r)
  return Math.min(Math.max(0, row), Math.max(0, g.rows - 1))
}

/**
 * How far the grid is pushed down per pixel a card gets narrower, for row
 * `row`. With a known end width it is trimmed so the scroll position it turns
 * into exists (not above the top, not past the end) and is a whole device
 * pixel, so the last step moves nothing.
 */
export function pushPerPixel(
  row: number,
  scrollTop: number,
  end?: { narrower: number; maxScrollTop: number; dpr: number },
) {
  if (!end || !end.narrower) return row
  const { narrower, maxScrollTop, dpr } = end
  let push = row * narrower
  push = Math.min(push, scrollTop)
  push = Math.max(push, scrollTop - Math.max(0, maxScrollTop))
  push = Math.round(push * dpr) / dpr
  return push / narrower
}

/** The scroll position that shows item `index` at `offset` from the top. */
export function scrollForItem(
  g: GridMetrics,
  columns: number,
  index: number,
  offset: number,
) {
  return Math.max(
    0,
    g.top + Math.floor(index / columns) * rowHeight(g) - offset,
  )
}
