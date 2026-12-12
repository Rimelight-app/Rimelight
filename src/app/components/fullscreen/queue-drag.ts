/**
 * Where a dragged queue row is drawn and where it would land (0.6.8). Pure,
 * so tools/dev-rig/queue-drag-unit.mjs can check it under plain Node.
 *
 * The row follows the pointer, but stays between the first and the last
 * place, and inside the visible part of the list: past an edge it waits
 * there while the list scrolls under it. (Before 0.6.8 it kept going: below
 * the list it made the list taller every frame, so the panel scrolled away
 * from the songs, and in a long queue it left the drawn range and vanished.)
 */
export function queueDragPosition(p: {
  /** Index of the dragged song. */
  from: number
  /** Songs in the queue. */
  count: number
  /** Row height in px. */
  row: number
  /** Pointer y now and when the drag started. */
  clientY: number
  startY: number
  /** List scroll now and when the drag started. */
  scrollTop: number
  startScroll: number
  /** Height of the visible part of the list. */
  viewportHeight: number
}): { offset: number; to: number } {
  const { from, count, row, clientY, startY, scrollTop, startScroll } = p
  const top = Math.max(0, scrollTop)
  const bottom = Math.min((count - 1) * row, scrollTop + p.viewportHeight - row)
  const wanted = from * row + clientY - startY + (scrollTop - startScroll)
  const rowTop = Math.min(Math.max(top, bottom), Math.max(top, wanted))
  const offset = rowTop - from * row
  const to = Math.min(count - 1, Math.max(0, from + Math.round(offset / row)))
  return { offset, to }
}

/** The list's scroll position after one auto-scroll step, never past it. */
export function queueAutoScroll(p: {
  scrollTop: number
  speed: number
  count: number
  row: number
  viewportHeight: number
}): number {
  const max = Math.max(0, p.count * p.row - p.viewportHeight)
  return Math.min(max, Math.max(0, p.scrollTop + p.speed))
}
