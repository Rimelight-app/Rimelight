/** Where a song's lyrics are kept on this computer (IndexedDB, idb-keyval). */

export interface LyricsSong {
  id: string
  artist: string
  title: string
  duration?: number
}

/**
 * Each song has its own (0.8.3). Up to 0.8.2 (v3) the key was artist and
 * title: the studio and the live version took each other's lyrics. Artist,
 * title and length stay in it, because LRCLIB is asked with them: a song whose
 * tags were corrected, or whose file was replaced by another recording under
 * the same ID, is looked up anew. Older copies: lyrics-move.ts.
 */
export const LYRICS_VERSION = 'v4'

export function getLyricsCacheKey(
  { id, artist, title, duration }: LyricsSong,
  preferSyncedLyrics: boolean,
  byId?: boolean,
) {
  return [
    'lyrics',
    LYRICS_VERSION,
    id,
    Math.round(duration ?? 0),
    artist,
    title,
    preferSyncedLyrics ? 'synced' : 'plain',
    byId ? 'internal' : 'external',
  ].join(':')
}
