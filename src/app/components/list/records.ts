import type { CSSProperties, ReactNode } from 'react'

/**
 * What a table shows and in which order (0.8.0). Pure rules, checked by
 * tools/dev-rig/list-rows-unit.mjs. A record is known by its place in the
 * page's own list, whatever the table's order: the number in front of a song
 * stays its number, and "play" plays the page's list from there.
 */
export interface Column<T> {
  id: string
  /** Its title. */
  header?: ReactNode | (() => ReactNode)
  headerClassName?: string
  className?: string
  style?: CSSProperties
  /** Orders the table by this column; without it the title is only a title. */
  sort?: (a: T, b: T) => number
  /** What the table's search box looks in. */
  text?: (record: T) => string | undefined
  cell: (record: T, row: RowInfo) => ReactNode
}

/** What a cell can show besides its record. */
export interface RowInfo {
  /** The record's place in the page's list, from 0. */
  index: number
  /** It is the song (album, playlist …) in the player. */
  active: boolean
  /** … and it is playing, not paused. */
  playing: boolean
  /** The song in the player is a favorite (only asked for the active row). */
  starred: boolean
}

export interface TableSort {
  id: string
  desc: boolean
}

/** By text, as the language orders it; a record without one comes last. */
export const byText =
  <T>(text: (record: T) => string | undefined) =>
  (a: T, b: T) => {
    const x = text(a)
    const y = text(b)
    if (x === undefined || y === undefined)
      return Number(x === undefined) - Number(y === undefined)
    return x.localeCompare(y)
  }

/** By number. `missing`: 1 puts records without one last, -1 first. */
export const byNumber =
  <T>(number: (record: T) => number | undefined, missing: 1 | -1 = 1) =>
  (a: T, b: T) => {
    const x = number(a)
    const y = number(b)
    if (x === undefined || y === undefined)
      return missing * (Number(x === undefined) - Number(y === undefined))
    return x - y
  }

/** The places of the records that pass the search, in the table's order. */
export function tableOrder<T>(
  data: T[],
  columns: Column<T>[],
  { sort, search }: { sort?: TableSort; search?: { id: string; text: string } },
): number[] {
  let order = data.map((_, i) => i)
  const column = (id?: string) => columns.find((c) => c.id === id)
  const text = search?.text ? column(search.id)?.text : undefined
  if (text) {
    const want = search?.text.toLowerCase() ?? ''
    order = order.filter((i) => text(data[i])?.toLowerCase().includes(want))
  }
  const compare = column(sort?.id)?.sort
  if (compare) {
    const sign = sort?.desc ? -1 : 1
    // Equal ones keep the page's order, upwards and downwards.
    order.sort((a, b) => sign * compare(data[a], data[b]) || a - b)
  }
  return order
}

/** Upwards, downwards, back to the page's own order. */
export function nextSort(
  now: TableSort | undefined,
  id: string,
): TableSort | undefined {
  if (now?.id !== id) return { id, desc: false }
  return now.desc ? undefined : { id, desc: true }
}

/** One line of a table: a record, or the title of a disc above its songs. */
export type Line = { place: number } | { disc: number }

/** Every disc has its title above its first song, if there are several. */
export function withDiscs<T extends { discNumber?: number }>(
  data: T[],
  order: number[],
): Line[] {
  const seen = new Set<number>()
  const lines: Line[] = []
  for (const place of order) {
    const disc = data[place].discNumber
    if (disc !== undefined && !seen.has(disc)) {
      seen.add(disc)
      // Disc 0: a server without disc numbers. It has never had a title.
      if (disc) lines.push({ disc })
    }
    lines.push({ place })
  }
  return seen.size > 1 ? lines : order.map((place) => ({ place }))
}
