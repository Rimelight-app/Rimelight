import { get } from 'idb-keyval'
import type { ISongList } from '@/types/playerContext'
import type { ISong } from '@/types/responses/song'
import { logger } from '@/utils/logger'
import { queueDb, type SavedOrder } from './queue-db'
import { EMPTY_QUEUE, type Queue, restoredQueue } from './queue-rules'

/**
 * Keeps the saved queue in step with the real one, writing only what changed
 * (0.8.0): the place at a song change, one song when it was liked, and new
 * songs in small groups between frames when a big queue starts. The songs
 * come first, then the order that names them, then the ones nobody names any
 * more go: whenever the app stops, the saved queue is a whole one.
 */

/** 0.7.5's record: read once, then left alone (for going back to 0.7.5). */
const OLD_KEY = 'player_songlist'
/** Songs per transaction: about a millisecond of work. */
const GROUP = 150

const pause = () => new Promise((r) => setTimeout(r, 0))

/** What the database holds. */
let songs = new Map<string, ISong>()
let saved: Queue = EMPTY_QUEUE
let wanted: Queue | null = null
let writing: Promise<void> | null = null

const keys = (list: ISong[]) => list.map((s) => s.queueKey as string)

function orderOf(q: Queue): SavedOrder {
  const other = (list: ISong[]) => (list === q.currentList ? null : keys(list))
  return {
    current: keys(q.currentList),
    original: other(q.originalList),
    shuffled: other(q.shuffledList),
  }
}

/** Reads the saved queue; the first time, the one of 0.7.5. */
export async function readSavedQueue(isShuffleActive: boolean): Promise<Queue> {
  try {
    const { order, place, songs: all } = await queueDb.read()
    if (order) {
      const byKey = new Map(all.map((s) => [s.queueKey as string, s]))
      const list = (names: string[]) =>
        names.map((k) => byKey.get(k)).filter((s): s is ISong => s != null)
      const currentList = list(order.current)
      const q = restoredQueue(
        {
          currentList,
          originalList: order.original ? list(order.original) : currentList,
          shuffledList: order.shuffled ? list(order.shuffled) : currentList,
          currentSongIndex: place?.index,
          originalSongIndex: place?.originalIndex,
        },
        isShuffleActive,
      )
      songs = byKey
      saved = q
      return q
    }
  } catch (error) {
    logger.error('[queue] reading the saved queue failed', error)
  }
  const old = await get<ISongList>(OLD_KEY).catch(() => undefined)
  return old ? restoredQueue(old, isShuffleActive) : EMPTY_QUEUE
}

async function write(q: Queue) {
  const listsChanged =
    q.currentList !== saved.currentList ||
    q.originalList !== saved.originalList ||
    q.shuffledList !== saved.shuffledList
  const place = {
    index: q.currentSongIndex,
    originalIndex: q.originalSongIndex,
  }
  if (!listsChanged) {
    await queueDb.putQueue(null, place)
    saved = q
    return
  }
  const next = new Map<string, ISong>()
  for (const list of [q.originalList, q.shuffledList, q.currentList])
    for (const s of list) next.set(s.queueKey as string, s)
  const changed: ISong[] = []
  for (const [key, song] of next)
    if (songs.get(key) !== song) changed.push(song)
  for (let i = 0; i < changed.length; i += GROUP) {
    const group = changed.slice(i, i + GROUP)
    await queueDb.putSongs(group)
    for (const s of group) songs.set(s.queueKey as string, s)
    await pause()
  }
  await queueDb.putQueue(orderOf(q), place)
  saved = q
  const gone = [...songs.keys()].filter((k) => !next.has(k))
  for (let i = 0; i < gone.length; i += GROUP * 4) {
    const group = gone.slice(i, i + GROUP * 4)
    await queueDb.dropSongs(group)
    for (const k of group) songs.delete(k)
    await pause()
  }
}

async function drain() {
  // The change itself comes first; saving starts after it.
  await pause()
  while (wanted) {
    const q = wanted
    wanted = null
    try {
      await write(q)
    } catch (error) {
      logger.error('[queue] saving failed', error)
      // Not known any more what is saved: the next change writes it all.
      songs = new Map()
      saved = EMPTY_QUEUE
      return
    }
  }
}

/** The queue changed: save it soon. */
export function saveQueue(q: Queue) {
  wanted = q
  writing ??= drain().finally(() => {
    writing = null
    if (wanted) saveQueue(wanted)
  })
}

/** For the tests, and before the window is reloaded. */
export const queueSaved = async () => {
  while (writing) await writing
}
