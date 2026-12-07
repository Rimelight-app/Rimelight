import { getSongStreamUrl } from '@/api/httpClient'
import {
  type BuiltinStreamOptions,
  builtinStream,
} from '@/utils/song-stream-rules'

/**
 * The stream URL of a song for the built-in engine: the original file, or
 * converted when it is above the bitrate cap or is ALAC (song-stream-rules).
 * With the media cache off, every call gets a new _cb token (so the same
 * song gets a different URL each time: compare songs by id, not URL).
 */
export function builtinSongUrl(
  song: { id: string; bitRate?: number; suffix?: string },
  o: BuiltinStreamOptions,
): string {
  const cacheBustToken = o.mediaCache ? undefined : Date.now().toString()
  const s = builtinStream(song, o)

  return getSongStreamUrl(song.id, s.maxBitRate, s.format, cacheBustToken)
}

/** The URL without its _cb token (the same song and settings compare equal). */
export function withoutCacheToken(url: string): string {
  return url.replace(/([?&])_cb=[^&]*(&|$)/, (_m, a, b) => (b ? a : ''))
}
