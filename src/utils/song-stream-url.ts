import { getSongStreamUrl } from '@/api/httpClient'
import { ensureSupportForAlac } from '@/utils/alac'

export type BuiltinStreamOptions = {
  mediaCache: boolean
  /** '0' = original quality, otherwise a kbps cap. */
  maxBitRate: string
  streamFormat: string
}

/**
 * The stream URL of a song for the built-in engine: the original file, or
 * converted when it is above the bitrate cap. With the media cache off,
 * every call gets a new _cb token (so the same song gets a different URL
 * each time: compare songs by id, not URL).
 */
export function builtinSongUrl(
  song: { id: string; bitRate?: number; suffix?: string },
  o: BuiltinStreamOptions,
): string {
  const cacheBustToken = o.mediaCache ? undefined : Date.now().toString()
  // Only ask the server to convert when the file is above the cap.
  const limit = Number(o.maxBitRate)
  const convert = limit > 0 && (song.bitRate ?? 0) > limit

  return getSongStreamUrl(
    song.id,
    convert ? o.maxBitRate : undefined,
    convert ? o.streamFormat : ensureSupportForAlac(song.suffix ?? ''),
    cacheBustToken,
  )
}

/** The URL without its _cb token (the same song and settings compare equal). */
export function withoutCacheToken(url: string): string {
  return url.replace(/([?&])_cb=[^&]*(&|$)/, (_m, a, b) => (b ? a : ''))
}
