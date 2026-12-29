import type { ISongList } from '@/types/playerContext'
import type { ISong } from '@/types/responses/song'
import {
  freshEntries,
  matchKeys,
  type RemovedEntry,
  removeEntry,
  restoreEntry,
  withKeys,
} from '../utils/queue-entries.ts'
import {
  movedIndex,
  moveItem,
  placeAfterCurrent,
  placeAtEnd,
  shuffleSongList,
} from '../utils/songListFunctions.ts'

/**
 * What each command does to the queue (0.8.0). Plain functions: a queue goes
 * in, the next one comes out, and nothing else happens (tools/dev-rig/
 * queue-rules-unit.mjs). A song that didn't change stays the same object, and
 * a list that didn't change stays the same list: that is how queue-saver.ts
 * knows what to write.
 *
 *   currentList    the queue as it plays
 *   originalList   the same songs in their unshuffled order
 *   shuffledList   the shuffled order, or nothing
 */
export interface Queue {
  currentList: ISong[]
  originalList: ISong[]
  shuffledList: ISong[]
  currentSongIndex: number
  originalSongIndex: number
  isShuffleActive: boolean
}

export const EMPTY_QUEUE: Queue = {
  currentList: [],
  originalList: [],
  shuffledList: [],
  currentSongIndex: 0,
  originalSongIndex: 0,
  isShuffleActive: false,
}

/** The song at the queue's place. */
export const songAt = (q: Pick<Queue, 'currentList' | 'currentSongIndex'>) =>
  q.currentList[q.currentSongIndex] as ISong | undefined

export const sameSongs = (a: ISong[], b: ISong[]) =>
  a.length === b.length && a.every((s, i) => s.id === b[i].id)

/** The entry's index: by its key, else (an older queue) by the song. */
export function entryIndex(list: ISong[], entry: ISong | undefined) {
  if (!entry) return -1
  const byKey = entry.queueKey
    ? list.findIndex((s) => s.queueKey === entry.queueKey)
    : -1
  return byKey >= 0 ? byKey : list.findIndex((s) => s.id === entry.id)
}

/** A new queue (play an album, a playlist, search results …). */
export function newQueue(
  songs: ISong[],
  index: number,
  shuffle: boolean,
): Queue {
  const list = withKeys(songs)
  if (!shuffle)
    return {
      currentList: list,
      originalList: list,
      shuffledList: [],
      currentSongIndex: index,
      originalSongIndex: index,
      isShuffleActive: false,
    }
  const shuffled = shuffleSongList(list, index, true)
  return {
    currentList: shuffled,
    originalList: list,
    shuffledList: shuffled,
    currentSongIndex: 0,
    originalSongIndex: index,
    isShuffleActive: true,
  }
}

/** The same change in the queue and its unshuffled order; the song stays. */
export function reorder(q: Queue, change: (songs: ISong[]) => ISong[]): Queue {
  const current = songAt(q)
  if (!current) return q
  const currentList = change(q.currentList)
  const originalList =
    q.originalList === q.currentList ? currentList : change(q.originalList)
  return {
    ...q,
    currentList,
    originalList,
    currentSongIndex: Math.max(0, entryIndex(currentList, current)),
    originalSongIndex: Math.max(0, entryIndex(originalList, current)),
  }
}

/** "Play next". The same new keys in both orders. */
export function addNext(q: Queue, songs: ISong[]): Queue {
  const current = songAt(q)
  if (!current) return q
  const added = freshEntries(songs)
  return reorder(q, (list) => placeAfterCurrent(list, current.id, added))
}

/** "Add to queue". */
export function addLast(q: Queue, songs: ISong[]): Queue {
  const current = songAt(q)
  if (!current) return q
  const added = freshEntries(songs)
  return reorder(q, (list) => placeAtEnd(list, current.id, added))
}

/** Drag and drop: the song at `from` goes to `to`. Null: not a real move. */
export function moveEntry(q: Queue, from: number, to: number): Queue | null {
  const last = q.currentList.length - 1
  if (from === to || from < 0 || to < 0 || from > last || to > last) return null
  const currentList = moveItem(q.currentList, from, to)
  // By position (0.7.4): the same song can be in the queue twice.
  const index = Math.max(0, movedIndex(q.currentSongIndex, from, to))
  const next = { ...q, currentList, currentSongIndex: index }
  if (q.isShuffleActive) return next
  // Without shuffle the original order is the queue itself.
  return { ...next, originalList: currentList, originalSongIndex: index }
}

/** Shuffle on (what is still to come) or off (back to the original order). */
export function toggleShuffled(q: Queue): Queue {
  const length = q.currentList.length
  if (length <= 1 || q.currentSongIndex === length - 1) return q
  if (!q.isShuffleActive) {
    const shuffled = shuffleSongList(q.currentList.slice(q.currentSongIndex), 0)
    return {
      ...q,
      shuffledList: shuffled,
      currentList: shuffled,
      currentSongIndex: 0,
      isShuffleActive: true,
    }
  }
  const index = entryIndex(q.originalList, songAt(q))
  // The playing song is not in the original order (e.g. it was added on its
  // own): stay on the current list.
  if (index === -1) return { ...q, isShuffleActive: false }
  return {
    ...q,
    currentList: q.originalList,
    currentSongIndex: index,
    isShuffleActive: false,
  }
}

/** Only this song (the playing one, or a single song that was picked). */
export function onlySong(song: ISong): Queue {
  const list = withKeys([song])
  return { ...EMPTY_QUEUE, currentList: list, originalList: list }
}

/** Every copy of a song goes. */
export function withoutSong(q: Queue, id: string) {
  const without = (list: ISong[]) => list.filter((s) => s.id !== id)
  // Every copy before it moves the place up by one.
  const shift = (index: number, list: ISong[], next: ISong[]) => {
    const before = list.slice(0, index).filter((s) => s.id === id).length
    return Math.max(0, Math.min(index - before, next.length - 1))
  }
  const currentList = without(q.currentList)
  const originalList = without(q.originalList)
  return {
    queue: {
      ...q,
      currentList,
      originalList,
      shuffledList: without(q.shuffledList),
      currentSongIndex: shift(q.currentSongIndex, q.currentList, currentList),
      originalSongIndex: shift(
        q.originalSongIndex,
        q.originalList,
        originalList,
      ),
    } satisfies Queue,
    wasCurrent: songAt(q)?.id === id,
  }
}

/** Every song `gone` names goes; the playing one stays, or the first left. */
export function withoutSongs(q: Queue, gone: (song: ISong) => boolean): Queue {
  if (!q.currentList.some(gone) && !q.originalList.some(gone)) return q
  const current = songAt(q)
  const keep = (list: ISong[]) => list.filter((s) => !gone(s))
  const currentList = keep(q.currentList)
  const originalList =
    q.originalList === q.currentList ? currentList : keep(q.originalList)
  return {
    ...q,
    currentList,
    originalList,
    shuffledList: keep(q.shuffledList),
    currentSongIndex: Math.max(0, entryIndex(currentList, current)),
    originalSongIndex: Math.max(0, entryIndex(originalList, current)),
  }
}

/** One entry goes. Null: there is no such entry. */
export function withoutEntry(q: Queue, queueKey: string) {
  const result = removeEntry(q, queueKey)
  if (!result) return null
  const { lists, wasCurrent, wasLast, removed } = result
  return { queue: { ...q, ...lists } as Queue, wasCurrent, wasLast, removed }
}

/** … and comes back. Null: the queue was edited since. */
export function withEntryBack(
  q: Queue,
  removed: RemovedEntry<ISong>,
): Queue | null {
  const lists = restoreEntry(q, removed)
  return lists ? { ...q, ...lists } : null
}

/** A song, or several, changed (heart, stars): the same new object in every order. */
export function withSongChanged(
  q: Queue,
  id: string | ReadonlySet<string>,
  change: (song: ISong) => ISong,
): Queue {
  // One new object per entry, whichever list it is in.
  const changed = new Map<ISong, ISong>()
  const isOne = (s: ISong) =>
    typeof id === 'string' ? s.id === id : id.has(s.id)
  const apply = (list: ISong[]) => {
    if (!list.some(isOne)) return list
    return list.map((s) => {
      if (!isOne(s)) return s
      const next = changed.get(s) ?? change(s)
      changed.set(s, next)
      return next
    })
  }
  const currentList = apply(q.currentList)
  const same = (list: ISong[]) =>
    list === q.currentList ? currentList : apply(list)
  return {
    ...q,
    currentList,
    originalList: same(q.originalList),
    shuffledList: same(q.shuffledList),
  }
}

/**
 * A saved queue as this version uses it: only the songs (up to 0.7.5 the same
 * entry also held the podcast episodes and radio stations), keys on every
 * entry (0.7.4 and older had none), and places that exist.
 */
export function restoredQueue(
  saved: Partial<ISongList>,
  isShuffleActive: boolean,
): Queue {
  const inside = (index: number | undefined, list: ISong[]) =>
    index !== undefined && index >= 0 && index < list.length ? index : 0
  const hasKeys = saved.currentList?.every((s) => s.queueKey)
  const currentList = hasKeys
    ? (saved.currentList ?? [])
    : withKeys(saved.currentList ?? [])
  const keyed = (list: ISong[] = []) =>
    hasKeys ? list : matchKeys(currentList, list)
  const originalList = keyed(saved.originalList)
  return {
    currentList,
    originalList,
    shuffledList: keyed(saved.shuffledList),
    currentSongIndex: inside(saved.currentSongIndex, currentList),
    originalSongIndex: inside(saved.originalSongIndex, originalList),
    isShuffleActive,
  }
}
