/**
 * .m4a files hold either AAC (lossy, plays as it is) or ALAC (lossless,
 * which the built-in engine can't decode, so the server converts it).
 * Navidrome doesn't report the codec. It does report the bitrate: AAC rarely
 * goes past 320 kbps, while 16-bit 44.1 kHz ALAC runs around 700-1000 kbps.
 * No imports: the dev-rig unit checks load this file in plain Node.
 */

type SongFile = { id?: string; suffix?: string; bitRate?: number }

export const ALAC_MIN_KBPS = 500

const isM4a = (song: SongFile) => (song.suffix ?? '').toLowerCase() === 'm4a'

/** An .m4a above 500 kbps is ALAC. */
export function isAlac(song: SongFile): boolean {
  return isM4a(song) && (song.bitRate ?? 0) > ALAC_MIN_KBPS
}

// ---- safety net: an .m4a judged as AAC that failed to play ----

const convertAfterFailure = new Set<string>()
const listeners = new Set<() => void>()
let version = 0

/**
 * The song failed as the original file: if it is an .m4a, ask for it
 * converted from now on (this session). Call before the engine retries.
 * Returns true when the song's URL changes.
 */
export function convertM4aOnRetry(song: SongFile): boolean {
  if (!song.id || !isM4a(song) || isAlac(song)) return false
  if (convertAfterFailure.has(song.id)) return false
  convertAfterFailure.add(song.id)
  version++
  for (const fn of listeners) fn()
  return true
}

/** The built-in engine can't play this file as it is: ask for Opus. */
export function needsM4aConversion(song: SongFile): boolean {
  if (!isM4a(song)) return false
  return isAlac(song) || (!!song.id && convertAfterFailure.has(song.id))
}

/** Changes whenever a song is added to the safety net. */
export function m4aVersion(): number {
  return version
}

export function subscribeM4a(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

// ---- lossless formats (player bar and Stats share this) ----

const LOSSLESS = new Set([
  'flac',
  'alac',
  'wav',
  'aiff',
  'aif',
  'ape',
  'wv',
  'dsf',
  'dff',
])

/** The format to show: ALAC for lossless .m4a, otherwise the file ending. */
export function formatLabel(song: SongFile): string {
  if (isAlac(song)) return 'ALAC'
  return (song.suffix ?? '').toUpperCase()
}

export function isLossless(song: SongFile): boolean {
  return isAlac(song) || LOSSLESS.has((song.suffix ?? '').toLowerCase())
}
