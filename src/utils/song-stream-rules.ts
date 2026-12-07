import { needsM4aConversion } from './m4a.ts'

export type BuiltinStreamOptions = {
  mediaCache: boolean
  /** '0' = original quality, otherwise a kbps cap. */
  maxBitRate: string
  streamFormat: string
}

export type BuiltinStream = {
  maxBitRate?: string
  format?: string
  /** Set when the server converts the song: what the player bar shows. */
  converted: null | { format: string; kbps?: number }
}

/**
 * What the built-in engine asks the server for: the original file, the
 * song converted to the cap when it is above it, or Opus for ALAC (which
 * the engine can't decode). Plain Node can load this (dev-rig checks).
 */
export function builtinStream(
  song: { id?: string; bitRate?: number; suffix?: string },
  o: Pick<BuiltinStreamOptions, 'maxBitRate' | 'streamFormat'>,
): BuiltinStream {
  // Only ask the server to convert when the file is above the cap.
  const limit = Number(o.maxBitRate)
  if (limit > 0 && (song.bitRate ?? 0) > limit) {
    return {
      maxBitRate: o.maxBitRate,
      format: o.streamFormat,
      converted: { format: o.streamFormat, kbps: limit },
    }
  }
  if (needsM4aConversion(song)) {
    return { format: 'opus', converted: { format: 'opus' } }
  }
  // The file ending as the format: the server sends the original.
  return { format: song.suffix ?? '', converted: null }
}
