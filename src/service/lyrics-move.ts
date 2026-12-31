import { delMany, get, keys, set, setMany } from 'idb-keyval'
import { queryClient } from '@/lib/queryClient'
import { read, useLibraryStore } from '@/library'
import { isStored } from '@/library/store'
import type { ILyric } from '@/types/responses/song'
import { logger } from '@/utils/logger'
import { queryKeys } from '@/utils/queryKeys'
import { LYRICS_VERSION } from './lyrics-saved'

const IS_NOW = `lyrics:${LYRICS_VERSION}:`
/** That the old copies have been seen to. Not a copy itself. */
const DONE = 'lyrics-moved'
const OLD = /^lyrics:v3:(.*):(synced|plain):(internal|external)$/s

/**
 * Once: the copies of 0.8.2 and older. A copy goes to its song when only one
 * song has that artist and title. With two or more nobody knows whose it is,
 * so it is deleted and each of them asks for its own; so are copies without a
 * song and those of still older versions. No server is asked and no answer
 * decides, so nothing is lost to a bad connection.
 *
 * `only`: the song of each name ("artist:title") that has exactly one; null if
 * the library can't say, then this is tried again at the next start. Says how
 * many were moved.
 */
export async function moveOldLyrics(
  only: (
    names: string[],
  ) => Promise<{ name: string; id: string; duration: number | null }[] | null>,
) {
  if (await get(DONE)) return 0
  let count = 0
  const all = (await keys()).filter((k): k is string => typeof k === 'string')
  const old = all.filter(
    (k) => k.startsWith('lyrics:') && !k.startsWith(IS_NOW),
  )
  if (old.length) {
    const names = new Set(old.flatMap((k) => OLD.exec(k)?.[1] ?? []))
    const songs = await only([...names])
    if (!songs) return 0
    const songOf = new Map(songs.map((s) => [s.name, s]))
    const there = new Set(all)
    const moved: [string, ILyric][] = []
    for (const key of old) {
      const [, name, type, from] = OLD.exec(key) ?? []
      const song = songOf.get(name)
      if (!song) continue
      const kept: ILyric | undefined = await get(key)
      const to = [
        'lyrics',
        LYRICS_VERSION,
        song.id,
        Math.round(song.duration ?? 0),
        name,
        type,
        from,
      ].join(':')
      // Looked up meanwhile: the new one is right.
      if (kept?.value?.trim() && !there.has(to)) moved.push([to, kept])
    }
    // First all of the new, then the old: closed in between, nothing is gone.
    await setMany(moved)
    await delMany(old)
    count = moved.length
  }
  await set(DONE, true)
  return count
}

/** Not among the first things the app does. */
const LATER_MS = 5_000

/** Once the library on this computer can say which songs there are. */
export function startMovingLyrics() {
  let timer = 0
  const look = () => {
    if (timer || !isStored()) return
    off()
    timer = window.setTimeout(() => {
      moveOldLyrics((names) => read('onlySongsCalled', names))
        .then((count) => {
          // A song asked for its lyrics before, and the server was away.
          if (count)
            queryClient.invalidateQueries({
              queryKey: [queryKeys.song.lyrics],
              predicate: (q) => !(q.state.data as ILyric | undefined)?.value,
            })
        })
        .catch((error) => logger.error('[lyrics] the old copies', error))
    }, LATER_MS)
  }
  const off = useLibraryStore.subscribe(look)
  look()
}
