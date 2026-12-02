/**
 * Gapless playback: which song plays after the current one, so the engine
 * can open it ahead of time. Pure (no imports), so the rules can be checked
 * under plain Node (tools/dev-rig/gapless-unit.mjs).
 *
 * It reads the queue as it is at that moment, so shuffle, Play next, Add
 * last, reordering, removing, Start radio and "Keep playing similar music"
 * are all covered: whatever the queue says comes next is what is prepared.
 */

export type GaplessRepeat = 'off' | 'all' | 'one'

export type GaplessState<S extends { id: string }> = {
  /** Settings → Gapless playback. */
  enabled: boolean
  mediaType: 'song' | 'radio' | 'podcast'
  list: readonly S[]
  index: number
  repeat: GaplessRepeat
  /** The sleep timer stops after this song ("end of song"). */
  sleepAfterSong: boolean
}

export function nextGaplessSong<S extends { id: string }>(
  s: GaplessState<S>,
): S | null {
  if (!s.enabled) return null
  // Radio and podcasts never queue a next item.
  if (s.mediaType !== 'song') return null
  // Repeat one: mpv loops the file itself (loop-file); the element loops.
  if (s.repeat === 'one') return null
  // The sleep timer pauses after this song: the next one must not start.
  if (s.sleepAfterSong) return null
  const { list, index } = s
  if (!Number.isInteger(index) || index < 0 || index >= list.length)
    return null
  if (index + 1 < list.length) return list[index + 1] ?? null
  // The last song: back to the first with repeat all, otherwise the end.
  if (s.repeat === 'all') return list[0] ?? null
  return null
}

/** LoopState (types/playerContext.ts: Off = 0, All = 1, One = 2) as a word. */
export function repeatOf(loopState: number): GaplessRepeat {
  if (loopState === 1) return 'all'
  if (loopState === 2) return 'one'
  return 'off'
}

/** What to tell the engine about the next song (compared to send only changes). */
export type GaplessNext = {
  songId: string
  url: string
  samplerate: number
  afterUrl: string
}

export const sameNext = (a: GaplessNext | null, b: GaplessNext | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.songId === b.songId &&
    a.url === b.url &&
    a.samplerate === b.samplerate &&
    a.afterUrl === b.afterUrl)
