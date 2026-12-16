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

/**
 * Edge auto-scroll speed while dragging, in px a second (0.7.1: time-based).
 * 0.6.8 moved the list a quarter of the pointer's depth into the edge zone
 * (rounded up) every frame, so it scrolled 3.3× faster at 200 Hz than at
 * 60 Hz. Now it is that 60 Hz speed on every screen. Negative = up, 0
 * outside the edge zones.
 */
export const AUTO_SCROLL_REFERENCE_HZ = 60

export function queueAutoScrollSpeed(p: {
  pointerY: number
  top: number
  bottom: number
  edge: number
}): number {
  const perFrame = (depth: number) => Math.ceil(depth / 4)
  if (p.pointerY < p.top + p.edge)
    return -AUTO_SCROLL_REFERENCE_HZ * perFrame(p.top + p.edge - p.pointerY)
  if (p.pointerY > p.bottom - p.edge)
    return AUTO_SCROLL_REFERENCE_HZ * perFrame(p.pointerY - (p.bottom - p.edge))
  return 0
}

/**
 * px to scroll for one frame `dtMs` after the last one, at `speed` px/s. A
 * frame after a long pause (a stall, the window hidden) moves at most as
 * much as a 50 ms frame, so the list never jumps.
 */
export function queueAutoScrollStep(speed: number, dtMs: number): number {
  const dt = Math.min(50, Math.max(0, dtMs))
  return (speed * dt) / 1000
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
