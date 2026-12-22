/**
 * Places in the queue (0.7.5). A queue can hold the same song twice, so a
 * song's id doesn't say which row is meant. Every entry carries a key of its
 * own, the same in the queue as it plays, its unshuffled order and its
 * shuffled one, and kept through moves, shuffle and restarts.
 *
 * Plain list functions (tools/dev-rig/queue-entries-unit.mjs).
 */
export type Entry = { id: string; queueKey?: string }

let serial = 0
const run = Math.random().toString(36).slice(2, 8)
const newKey = () => `${run}-${(++serial).toString(36)}`

/** The list with a key on every entry; the same list when all have one. */
export function withKeys<T extends Entry>(list: T[]): T[] {
  const seen = new Set<string>()
  let changed = false
  const next = list.map((s) => {
    if (s.queueKey && !seen.has(s.queueKey)) {
      seen.add(s.queueKey)
      return s
    }
    changed = true
    return { ...s, queueKey: newKey() }
  })
  return changed ? next : list
}

/** Copies with new keys: songs being added, wherever they came from. */
export const freshEntries = <T extends Entry>(list: T[]): T[] =>
  list.map((s) => ({ ...s, queueKey: newKey() }))

/**
 * Gives `other` (the unshuffled order) the keys of `list`: the k-th copy of a
 * song in one is the k-th copy in the other. For queues saved before 0.7.5.
 */
export function matchKeys<T extends Entry>(list: T[], other: T[]): T[] {
  const keys = new Map<string, string[]>()
  for (const s of list)
    if (s.queueKey) keys.set(s.id, [...(keys.get(s.id) ?? []), s.queueKey])
  return withKeys(
    other.map((s) => {
      const queueKey = keys.get(s.id)?.shift()
      return queueKey ? { ...s, queueKey } : { ...s, queueKey: undefined }
    }),
  )
}

export interface QueueLists<T extends Entry> {
  currentList: T[]
  originalList: T[]
  shuffledList: T[]
  currentSongIndex: number
  originalSongIndex: number
}

const LISTS = ['currentList', 'originalList', 'shuffledList'] as const
type ListName = (typeof LISTS)[number]

/** Where an entry was: its place and its neighbours' keys in one list. */
type Place = { index: number; before?: string; after?: string }

/** What Undo needs, and nothing more. */
export interface RemovedEntry<T extends Entry> {
  entry: T
  places: Partial<Record<ListName, Place>>
  /** The queue right after the removal, as keys: any other order since then
   * means it was edited, and Undo no longer applies. */
  left: string
}

export const keysOf = (list: Entry[]) =>
  list.map((s) => s.queueKey ?? s.id).join('\n')

const at = (list: Entry[], key: string) =>
  list.findIndex((s) => s.queueKey === key)

/** Takes out the entry with this key, in every order. Null: no such entry. */
export function removeEntry<T extends Entry>(q: QueueLists<T>, key: string) {
  const index = at(q.currentList, key)
  if (index < 0) return null
  const places: RemovedEntry<T>['places'] = {}
  const next = { ...q }
  for (const name of LISTS) {
    const i = at(q[name], key)
    if (i < 0) continue
    places[name] = {
      index: i,
      before: q[name][i - 1]?.queueKey,
      after: q[name][i + 1]?.queueKey,
    }
    next[name] = q[name].filter((_, j) => j !== i)
  }
  const shift = (now: number, removed: number | undefined, length: number) =>
    Math.max(
      0,
      Math.min(
        now - (removed !== undefined && removed < now ? 1 : 0),
        length - 1,
      ),
    )
  next.currentSongIndex = shift(
    q.currentSongIndex,
    index,
    next.currentList.length,
  )
  next.originalSongIndex = shift(
    q.originalSongIndex,
    places.originalList?.index,
    next.originalList.length,
  )
  return {
    lists: next,
    /** The song that was playing is the one taken out. */
    wasCurrent: index === q.currentSongIndex,
    /** … and nothing came after it. */
    wasLast: index === q.currentList.length - 1,
    removed: {
      entry: q.currentList[index],
      places,
      left: keysOf(next.currentList),
    } satisfies RemovedEntry<T>,
  }
}

/**
 * Puts the entry back between the neighbours it had, in every order. The
 * playing entry stays the playing one, wherever it is now. Null when the
 * queue has been edited since.
 */
export function restoreEntry<T extends Entry>(
  q: QueueLists<T>,
  r: RemovedEntry<T>,
): QueueLists<T> | null {
  if (keysOf(q.currentList) !== r.left) return null
  const playing = q.currentList[q.currentSongIndex]?.queueKey
  const original = q.originalList[q.originalSongIndex]?.queueKey
  const next = { ...q }
  for (const name of LISTS) {
    const place = r.places[name]
    if (!place) continue
    const { index, before, after } = place
    if (
      q[name][index - 1]?.queueKey !== before ||
      q[name][index]?.queueKey !== after
    )
      return null
    next[name] = [...q[name].slice(0, index), r.entry, ...q[name].slice(index)]
  }
  if (playing) next.currentSongIndex = at(next.currentList, playing)
  if (original) next.originalSongIndex = at(next.originalList, original)
  return next
}
