import { useAppStore } from '@/store/app.store'

/**
 * Where the user was on a page (0.7.5): the first record on screen and how
 * far below the top it was, so coming back shows the same record at the same
 * place even if the window, the columns or the list changed meanwhile.
 *
 * Kept per history entry for this session (Back and Forward), and per page
 * for the next visit. Always for one account on one server: signing in as
 * somebody else starts at the top.
 */
export interface ViewSpot {
  /** Scroll position, for lists whose records can't be found again. */
  top: number
  /** The first record on screen and the ones after it (surviving neighbours
   * when it has been deleted). */
  keys: string[]
  /** The first record's distance from the top of the view. */
  offset: number
  /** The record that had the keyboard focus. */
  focus?: string
}

/** Names the signed-in account; no part of it is a secret. */
export function viewAccount() {
  const { url, username } = useAppStore.getState().data
  return `${username ?? ''}@${url ?? ''}`
}

const MAX_ENTRIES = 200
const entries = new Map<string, ViewSpot>()

const entryKey = (view: string, key: string) =>
  `${viewAccount()}\n${view}\n${key}`

/** `key`: react-router's location.key, one per history entry. */
export function rememberEntry(view: string, key: string, spot: ViewSpot) {
  const k = entryKey(view, key)
  entries.delete(k)
  entries.set(k, spot)
  if (entries.size > MAX_ENTRIES)
    entries.delete(entries.keys().next().value as string)
}

export const recallEntry = (view: string, key: string) =>
  entries.get(entryKey(view, key))

/** The saved record's index in a list now: itself, or its next survivor. */
export function findSpot(spot: ViewSpot, indexOf: (key: string) => number) {
  for (const key of spot.keys) {
    const i = indexOf(key)
    if (i >= 0) return i
  }
  return -1
}

/**
 * A page that puts its own scroll position back says so, and the layout then
 * doesn't send it to the top (layout/main.tsx). Both happen before the page
 * is drawn, so it never shows its top first.
 */
let claimed: string | null = null
export const claimScroll = (pathname: string) => {
  claimed = pathname
}
export function takeScrollClaim(pathname: string) {
  const mine = claimed === pathname
  claimed = null
  return mine
}

/** Small bits of a page's state (sort order, a table's filter, its page). */
const states = new Map<string, unknown>()
export const recallState = <T>(view: string, key: string) =>
  states.get(entryKey(view, key)) as T | undefined
export function rememberState(view: string, key: string, value: unknown) {
  const k = entryKey(view, key)
  states.delete(k)
  states.set(k, value)
  if (states.size > MAX_ENTRIES)
    states.delete(states.keys().next().value as string)
}

/** Navigation options for a new filter or search on the same page: it starts
 * at the top, also when that list was visited before. */
export const FROM_TOP = { state: { fromTop: true } }
