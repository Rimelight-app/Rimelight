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
  /** Too many songs for one request (MOST_SONGS). */
  | 'long'

/**
 * A new order is one request with every song in it. Navidrome takes 10 000
 * values (tried: 0.64 to 0.66), the signature among them; with more it says no
 * and changes nothing.
 */
export const MOST_SONGS = 9900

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

const sameList = (a: readonly string[], b: readonly string[]) =>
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

/**
 * `before`: the order that the new one was made from. A missing file refuses
 * on every version: the whole list is sent, and the song that isn't in it
 * would be gone for good.
 */
export function mayReorder(
  before: string[],
  server: ServerPlaylist,
): Refusal | null {
  if (server.readonly) return 'readonly'
  if (before.length > MOST_SONGS) return 'long'
  if (hidesSongs(server)) return 'missing'
  return sameList(before, server.ids) ? null : 'changed'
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

/** These songs in the order of `ids`. Null: they aren't exactly these. */
export function inOrderOf<T extends { id: string }>(
  songs: readonly T[],
  ids: readonly string[],
): T[] | null {
  if (songs.length !== ids.length) return null
  // The same song may be in it several times.
  const left = new Map<string, T[]>()
  for (const song of songs) {
    const same = left.get(song.id)
    if (same) same.push(song)
    else left.set(song.id, [song])
  }
  for (const same of left.values()) same.reverse()
  const next: T[] = []
  for (const id of ids) {
    const song = left.get(id)?.pop()
    if (!song) return null
    next.push(song)
  }
  return next
}

/** How an order gets to the server (playlist-order.ts). */
export interface OrderSteps {
  ask: () => Promise<ServerPlaylist>
  /** Sends the whole list; answers with the songs the server has then. */
  write: (ids: string[]) => Promise<string[]>
  /** It can't stay: `ids` is the last order that was right. */
  undo: (ids: string[], why: { refused: Refusal } | { failed: unknown }) => void
}

interface Job {
  /** What the server has, as far as we know. */
  saved: string[]
  want: string[]
  /** Every order the list has had since the first drag. */
  known: string[][]
}

/**
 * The orders that are on their way to the server. The page shows a new one at
 * once; it is written behind it. Dragged again meanwhile: only the last order
 * is written.
 */
export function createOrders() {
  const jobs = new Map<string, Job>()
  const turns = new Map<string, Promise<unknown>>()
  const written = new Map<string, number>()

  /**
   * Changes to one playlist, one after the other: a song that is added between
   * the question and the order that follows would be lost.
   */
  function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
    const turn = (turns.get(id) ?? Promise.resolve()).then(work, work)
    turns.set(id, turn)
    const over = () => {
      if (turns.get(id) === turn) turns.delete(id)
    }
    turn.then(over, over)
    return turn
  }

  async function save(id: string, job: Job, { ask, write, undo }: OrderSteps) {
    const end = () => jobs.delete(id)
    try {
      while (!sameList(job.saved, job.want)) {
        const why = mayReorder(job.saved, await ask())
        if (why) {
          end()
          return undo(job.saved, { refused: why })
        }
        const want = job.want
        // Dragged back meanwhile.
        if (sameList(job.saved, want)) break
        job.known.push(want)
        const has = await write(want)
        written.set(id, saves(id) + 1)
        if (!sameList(has, want)) {
          end()
          return undo(job.saved, { refused: 'changed' })
        }
        job.saved = want
      }
      end()
    } catch (failed) {
      end()
      undo(job.saved, { failed })
    }
  }

  /** How many orders of this playlist were written: did one come between? */
  const saves = (id: string) => written.get(id) ?? 0

  return {
    inTurn,
    saves,

    /** `shown`: the order on screen before. Resolves when all is written. */
    order(id: string, shown: string[], want: string[], steps: OrderSteps) {
      const job = jobs.get(id)
      if (job) {
        job.want = want
        job.known.push(want)
        return
      }
      const first: Job = { saved: shown, want, known: [shown, want] }
      jobs.set(id, first)
      return inTurn(id, () => save(id, first, steps))
    },

    /** The list as it was read, in the order that is still on its way. */
    arrange<T extends { id: string }>(id: string, songs: T[]): T[] {
      const job = jobs.get(id)
      if (!job) return songs
      const ids = songs.map((song) => song.id)
      if (sameList(ids, job.want)) return songs
      // Another one: changed elsewhere. The page shows it.
      if (!job.known.some((k) => sameList(k, ids))) return songs
      return inOrderOf(songs, job.want) ?? songs
    },
  }
}
