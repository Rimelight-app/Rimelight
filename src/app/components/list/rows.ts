/**
 * Which rows of a list are drawn (0.8.0). Pure rules, checked by
 * tools/dev-rig/list-rows-unit.mjs; `use-rows.ts` applies them.
 *
 * A list draws a fixed number of rows, its pool: the ones in view and a few
 * more. Scrolling makes none and throws none away: the row that is furthest
 * behind gets the next record and moves ahead.
 */
export interface RowWindow {
  first: number
  /** Inclusive; `last < first`: nothing to draw. */
  last: number
}

export interface RowRules {
  /** All rows of the list. */
  count: number
  /** From the top of one row to the top of the next, pixels. */
  size: number
  /**
   * The shortest the rows will be, if the page's width decides: beside the
   * right-hand panel. The pool is made for that, so it is always the same one
   * and no row is thrown away when the panel comes or goes.
   */
  least?: number
  /** The least kept ready in the direction of the scroll, rows. */
  ahead: number
  /** The least kept ready on the other side. */
  behind: number
}

export interface RowView {
  /** The upper edge of the view, from the first row's top. */
  top: number
  height: number
  /** Pixels per millisecond, down is positive; 0 at rest. */
  speed: number
}

/**
 * The compositor moves a list without waiting for the page (index.css), so a
 * fast scroll can reach rows that aren't drawn yet. The faster it goes, the
 * further ahead they are kept ready: as far as it gets in this time.
 */
const LEAD_MS = 100
/**
 * How far the reserve grows in one step beyond what it needs right now. A turn
 * would otherwise move all of it to the other side at once: a long block in
 * the very moment the hand changes direction.
 */
const GROW_PX = 100

/** How many rows are drawn, whatever the position. */
export const poolSize = (
  height: number,
  {
    size,
    least = size,
    ahead,
    behind,
  }: Pick<RowRules, 'size' | 'least' | 'ahead' | 'behind'>,
) => Math.ceil(height / Math.min(size, least)) + 1 + ahead + behind

export function rowsInView(
  { top, height }: Pick<RowView, 'top' | 'height'>,
  { count, size }: Pick<RowRules, 'count' | 'size'>,
): RowWindow {
  const row = (y: number) =>
    Math.min(count - 1, Math.max(0, Math.floor(y / size)))
  return count > 0 && height > 0
    ? { first: row(top), last: row(top + height - 1) }
    : { first: 0, last: -1 }
}

/** The nearest window of `pool` rows that has both of these. */
const reach = (first: number, pool: number, from: number, to: number) =>
  Math.min(from, Math.max(first, to - pool + 1))

/**
 * The next window. It moves no further than it has to, so rows are reused
 * one at a time, and turning round finds the last ones still there.
 */
export function moveRows(
  now: RowWindow,
  view: RowView,
  rules: RowRules,
): RowWindow {
  const { count, size, ahead, behind } = rules
  const pool = Math.min(count, poolSize(view.height, rules))
  if (pool <= 0) return { first: 0, last: -1 }
  const seen = rowsInView(view, rules)
  const spare = pool - (seen.last - seen.first + 1)
  const inside = (first: number) =>
    Math.min(count - pool, Math.max(0, Math.round(first)))
  const window = (first: number) => ({ first, last: first + pool - 1 })
  /** With this many rows more in the direction it goes, the rest behind it. */
  const withReserve = (from: number, more: number) => {
    const lead = Math.min(spare, more)
    const rest = Math.min(behind, spare - lead)
    const [above, below] = view.speed < 0 ? [lead, rest] : [rest, lead]
    return inside(reach(from, pool, seen.first - above, seen.last + below))
  }
  if (!view.speed) return window(withReserve(now.first, behind))
  const needed = 1 + Math.ceil((Math.abs(view.speed) * LEAD_MS) / size)
  const must = withReserve(now.first, needed)
  const wish = withReserve(must, Math.max(ahead, needed))
  const step = Math.ceil(GROW_PX / size)
  return window(must + Math.min(step, Math.max(-step, wish - must)))
}
