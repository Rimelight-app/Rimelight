/**
 * When the library is read from the server, how much of it, and when a read
 * may replace the stored one (docs/library.md). Pure decisions, shared with
 * Rimelight for Android: both run tools/dev-rig/library-sync-cases.json.
 * Change that file first, in both apps, when a rule changes.
 */

/** More songs than this: an unchanged number is read again once a day. */
export const BIG = 5_000
export const OPENED_AGAIN_MS = 5 * 60_000
export const DAY_MS = 24 * 3600_000

export type SyncEvent =
  | 'signIn'
  /** The app starts, its window comes back, or is still being looked at. */
  | 'appOpened'
  | 'serverBack'
  | 'scanFinished'
  /** Android's only. */
  | 'carConnected'
  | 'reload'

/** May a check start now? `checkAfter`: once the running one is done. */
export function start(o: {
  event: SyncEvent
  msSinceLastCheck: number | null
  serverAnswers: boolean
  running: boolean
}): 'check' | 'checkAfter' | 'skip' {
  if (!o.serverAnswers) return 'skip'
  if (o.running)
    return o.event === 'scanFinished' || o.event === 'reload'
      ? 'checkAfter'
      : 'skip'
  const ago = o.msSinceLastCheck
  if (
    o.event === 'appOpened' &&
    ago !== null &&
    ago >= 0 &&
    ago < OPENED_AGAIN_MS
  )
    return 'skip'
  return 'check'
}

/** What the last accepted full read was made of. */
export interface StoredRead {
  serverVersion: string | null
  lastScan: string | null
  songs: number
  msSinceFullRead: number
}

/** What the server says now (getScanStatus). */
export interface ServerNow {
  serverVersion: string | null
  lastScan: string | null
  songs: number
  scanning: boolean
}

export type Plan = 'wait' | 'waitForUnmetered' | 'light' | 'full'

export function plan(o: {
  stored: StoredRead | null
  server: ServerNow
  /** A computer's network counts as free: always true here. */
  unmetered: boolean
  reload: boolean
}): Plan {
  const { stored, server } = o
  const big = server.songs > BIG
  const ago = stored?.msSinceFullRead ?? -1
  const readToday = stored !== null && ago >= 0 && ago < DAY_MS
  if (server.scanning) return 'wait'
  if (o.reload) return 'full'
  if (!stored) return big && !o.unmetered ? 'waitForUnmetered' : 'full'
  if (
    server.serverVersion !== null &&
    stored.serverVersion !== null &&
    server.serverVersion !== stored.serverVersion
  )
    return 'full'
  if (server.lastScan === null) return readToday ? 'light' : 'full'
  if (server.lastScan === stored.lastScan) return 'light'
  if (big && server.songs === stored.songs && readToday) return 'light'
  return 'full'
}

/**
 * The server names its covers some time after a scan, in the background, and
 * nothing says when it has finished. So they are looked at again: soon after a
 * full read, and with each check until one finds nothing new. Not one of the
 * shared cases yet: Android reads the same names.
 */
export const COVER_LOOKS = 2
export const COVERS_SOON_MS = 30_000
/** A server may scan every minute, and not every scan is read in full. */
export const COVERS_AGAIN_MS = 3600_000

export const lookAtCovers = (o: {
  looksLeft: number
  /** The server has scanned since these looks began. */
  scannedSince: boolean
  msSinceLook: number
}) =>
  o.looksLeft > 0 ||
  (o.scannedSince && (o.msSinceLook < 0 || o.msSinceLook >= COVERS_AGAIN_MS))

export const coverLooksLeft = (o: { before: number; found: boolean }) =>
  Math.max(o.found ? 1 : 0, o.before - 1)

/**
 * An empty page proves nothing (search3 answers "ok" with nothing when the
 * search failed inside the server); two in a row end the reading.
 */
export const songPages = (o: {
  expected: number
  read: number
  emptyPagesInARow: number
}) =>
  o.read < o.expected && o.emptyPagesInARow < 2
    ? ('readOn' as const)
    : ('stop' as const)

export function accept(o: {
  albumsRead: number
  albumsTotal: number | null
  songsRead: number
  songsInAlbums: number
  attempt: number
  songsReadBefore: number | null
  sameScan: boolean
  scanning: boolean
}): 'accept' | 'acceptAndLog' | 'readSongsAgain' | 'discard' {
  if (!o.sameScan || o.scanning) return 'discard'
  if (o.albumsTotal === null || o.albumsRead !== o.albumsTotal) return 'discard'
  if (o.songsRead === o.songsInAlbums) return 'accept'
  if (o.attempt < 2) return 'readSongsAgain'
  return o.songsRead > 0 && o.songsRead === o.songsReadBefore
    ? 'acceptAndLog'
    : 'discard'
}

export interface ListState {
  changed: string | null
  songCount: number
}

/** One playlist; `expired`: a smart one whose time is up. */
export function playlist(o: {
  stored: ListState | null
  server: ListState | null
  expired?: boolean
}): 'keep' | 'read' | 'delete' {
  const { stored, server } = o
  if (!server) return 'delete'
  if (!stored || o.expired) return 'read'
  return stored.changed === server.changed &&
    stored.songCount === server.songCount
    ? 'keep'
    : 'read'
}

/** A like and a rating; left out: not part of it. */
export interface Change {
  liked?: boolean
  rating?: number
}

/**
 * What a song shows when the server says `song` and a change made here isn't
 * in that answer yet. (Here such a change waits only while a read is running:
 * the desktop sends a like at once and says so if that fails.)
 */
export const shown = (
  song: Required<Change>,
  waiting: Change | null,
): Required<Change> => ({
  liked: waiting?.liked ?? song.liked,
  rating: waiting?.rating ?? song.rating,
})

/** Changes to one song in order: the last one of each kind counts. */
export const merge = (changes: Change[]): Change =>
  Object.assign({}, ...changes)
