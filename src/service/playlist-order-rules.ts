/**
 * May a playlist's songs be taken out or put in another order right now?
 * (0.8.2) Pure rules, checked by tools/dev-rig/playlist-order-unit.mjs;
 * `playlist-order.ts` asks the server and applies them.
 *
 * Both name a song by its place in the list, or send the whole list anew. So
 * they are only safe while the server has exactly the list that is on screen.
 * Whenever that isn't sure, nothing is written.
 */
export type Refusal =
  /** Somebody else's, a smart one, or one that comes from a file. */
  | 'readonly'
  /** The file of a song in it is missing: the server leaves it out. */
  | 'missing'
  /** It was changed elsewhere since it was shown. */
  | 'changed'

export interface ServerPlaylist {
  /** The songs its page answers with, in order. */
  ids: string[]
  /** How many the list of playlists counts. */
  counted: number
  readonly?: boolean
  /** The server's version: "0.64.2 (10114574)". */
  version?: string
}

/** Which of these songs are in the playlist already, and which aren't? */
export function splitByList<T extends { id: string }>(
  songs: T[],
  ids: string[],
) {
  const has = new Set(ids)
  const others = songs.filter((song) => !has.has(song.id))
  return { there: songs.length - others.length, others }
}

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id, i) => id === b[i])

const hidesSongs = ({ ids, counted }: ServerPlaylist) => ids.length !== counted

/**
 * Up to 0.64 Navidrome counts the songs it leaves out, too, when it is told
 * which places to remove, and so removes other ones. An unknown version is
 * taken for such a one.
 */
export function countsHidden(version?: string) {
  // "Music on this computer": the app's own server.
  if (version === 'local') return false
  const [, major, minor] = /^v?(\d+)\.(\d+)/.exec(version ?? '') ?? []
  return !major || (Number(major) === 0 && Number(minor) < 65)
}

/** `shown`: the list that the places to remove were taken from. */
export function mayRemove(
  shown: string[],
  server: ServerPlaylist,
): Refusal | null {
  if (server.readonly) return 'readonly'
  if (hidesSongs(server) && countsHidden(server.version)) return 'missing'
  return sameList(shown, server.ids) ? null : 'changed'
}
