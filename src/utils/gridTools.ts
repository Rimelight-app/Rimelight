import { type ViewSpot, viewAccount } from './view-memory'

export type GridViewWrapperType = 'artists' | 'albums' | 'genre'

type SavedGrid = {
  account: string
  spots: Record<string, ViewSpot>
}

const storageName = (name: GridViewWrapperType) => `grid_${name}_last_row_index`

function read(name: GridViewWrapperType): SavedGrid {
  const empty = { account: viewAccount(), spots: {} }
  try {
    const saved = JSON.parse(localStorage.getItem(storageName(name)) ?? 'null')
    // Another account's places, or the bare pixel offsets of 0.7.4 (one for
    // every filter, wrong at another width): start afresh.
    if (saved?.account !== empty.account || !saved.spots) return empty
    return saved
  } catch {
    return empty
  }
}

type SaveGridItemParams = {
  name: GridViewWrapperType
  routeKey: string
  spot: ViewSpot
}

/** Pages remembered per grid (every album filter is one). */
const MAX_PAGES = 40

export function saveGridSpot({ name, routeKey, spot }: SaveGridItemParams) {
  const saved = read(name)
  delete saved.spots[routeKey]
  saved.spots[routeKey] = spot
  const keys = Object.keys(saved.spots)
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_PAGES)))
    delete saved.spots[old]
  localStorage.setItem(storageName(name), JSON.stringify(saved))
}

export const getGridSpot = (name: GridViewWrapperType, routeKey: string) =>
  read(name).spots[routeKey]

export function resetGridClickedItem({ name }: { name: GridViewWrapperType }) {
  localStorage.removeItem(storageName(name))
}
