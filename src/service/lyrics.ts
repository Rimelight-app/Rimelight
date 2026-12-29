import { get, set } from 'idb-keyval'
import { iso6392BTo1, iso6392TTo1 } from 'iso-639-2'
import { httpClient, ServerError, TIME_LIMIT_MS } from '@/api/httpClient'
import { useAppStore } from '@/store/app.store'
import { usePlayerStore } from '@/store/player.store'
import {
  ILyric,
  IStructuredCueLine,
  IStructuredLine,
  IStructuredLyric,
  LyricsResponse,
  StructuredLyricsResponse,
} from '@/types/responses/song'
import { lrclibClient } from '@/utils/appName'
import { getServerExtensions } from '@/utils/servers'
import { stamp, wordsToLrc } from './lyrics-words'

// normalizes the ISO 639 code returned by the server to the BCP 47 language tag recognized by the html lang selector
function normalizeLangCode(lang: string | undefined): string | undefined {
  if (!lang) return lang

  const parts = lang.split('-')
  const primary = parts[0].toLowerCase()

  const mapped = iso6392BTo1[primary] ?? iso6392TTo1[primary]
  if (mapped) {
    parts[0] = mapped
    return parts.join('-')
  }

  return lang
}

interface GetLyricsData {
  id: string
  artist: string
  title: string
  album?: string
  duration?: number
}

interface LRCLibResponse {
  id: number
  trackName: string
  artistName: string
  plainLyrics: string
  syncedLyrics: string
}

/**
 * Where a lyrics result came from. Kept with the cached copy (0.6.8), so the
 * background check knows which server answer may replace it.
 */
type LyricsSource =
  'server-synced' | 'lrclib' | 'server-plain' | 'server-legacy'

type CachedLyric = ILyric & { source?: LyricsSource }

/**
 * The order getLyrics tries the sources in (first = preferred). Revalidation
 * only replaces a cached copy with a server answer from the same or an
 * earlier step, so a server answer never pushes out better lyrics.
 */
function sourceOrder(preferSyncedLyrics: boolean): LyricsSource[] {
  return preferSyncedLyrics
    ? ['server-synced', 'lrclib', 'server-plain', 'server-legacy']
    : ['server-legacy', 'lrclib']
}

/** Lyrics with text in them. "No lyrics" ({ value: "" }) is never cached. */
function hasLyricsText(lyrics: unknown): lyrics is ILyric {
  const value = (lyrics as ILyric | undefined)?.value
  return typeof value === 'string' && value.trim() !== ''
}

/** A server request that got an answer (not a network error or a "failed"). */
function answered<T extends { status?: string }>(
  response: { data: T } | undefined,
): response is { count: number; data: T } {
  return response !== undefined && response.data?.status !== 'failed'
}

function withSource(lyrics: ILyric, source: LyricsSource): CachedLyric {
  return { ...lyrics, source }
}

function sameLyrics(a: ILyric, b: ILyric) {
  return (
    (a.value ?? '') === (b.value ?? '') && (a.lang ?? '') === (b.lang ?? '')
  )
}

interface GetLyricsOptions {
  /**
   * Called when the background check (stale-while-revalidate, 0.6.8) found
   * different lyrics on the server after a cached copy was returned. The
   * cache already holds them by then.
   */
  onUpdate?: (lyrics: CachedLyric) => void
}

/** With the words' times, where the server has them (0.8.2). */
function askStructured(id: string) {
  return httpClient<StructuredLyricsResponse>('/getLyricsBySongId', {
    method: 'GET',
    query: { id, enhanced: 'true' },
  })
}

/**
 * The song's own lyrics. Asked for words, the server sends translations as
 * lyrics of their own, too.
 */
function ownLyrics(response: { data: StructuredLyricsResponse } | undefined) {
  const all = response?.data.lyricsList?.structuredLyrics ?? []
  return all.filter((l) => !l.kind || l.kind === 'main')
}

async function getLyrics(
  getLyricsData: GetLyricsData,
  options: GetLyricsOptions = {},
): Promise<CachedLyric | undefined> {
  const { preferSyncedLyrics } = usePlayerStore.getState().settings.lyrics
  const { songLyricsEnabled } = getServerExtensions()
  const cacheEnabled = useAppStore.getState().pages.lyricsCacheEnabled

  const cacheKey = getLyricsCacheKey(
    getLyricsData,
    preferSyncedLyrics,
    songLyricsEnabled,
  )

  const readCache = cacheEnabled
    ? (key: string) => get(key)
    : async () => undefined
  // Only lyrics with text are ever written (0.6.8): a cached "no lyrics"
  // used to hide lyrics the server got later until Clear Caches.
  const writeCache = cacheEnabled
    ? (key: string, value: unknown) =>
        hasLyricsText(value) ? set(key, value) : undefined
    : () => undefined

  const cachedLyrics: CachedLyric | undefined = await readCache(cacheKey)

  // An empty cached entry (written by 0.6.7 and older) counts as not cached.
  if (hasLyricsText(cachedLyrics)) {
    // Show the cached copy now, then ask the server in the background.
    revalidations.last = revalidate(
      getLyricsData,
      cachedLyrics,
      preferSyncedLyrics,
      Boolean(songLyricsEnabled),
    )
      .then(async (fresh) => {
        if (!fresh) return
        await writeCache(cacheKey, fresh)
        options.onUpdate?.(fresh)
      })
      .catch(() => undefined)
    return cachedLyrics
  }

  // First attempt to retrieve lyrics from the server.
  // If we know it supports the OpenSubsonic songLyrics extension with timing info, use that.
  // If the server does not support the extension or the lyrics returned from the server did
  // not include timing information, fetch them from the LrcLib

  let osUnsyncedLyricsFound: ILyric | undefined
  // No answer isn't "no lyrics" (0.8.0): then the end is an error.
  let serverAnswered = true

  if (songLyricsEnabled) {
    const response = await askStructured(getLyricsData.id)

    if (!response) serverAnswered = false
    if (response && preferSyncedLyrics) {
      const structuredLyrics = ownLyrics(response)

      if (structuredLyrics.length > 0) {
        const syncedLyrics = structuredLyrics.find((lyrics) => lyrics.synced)

        if (syncedLyrics) {
          const serverSyncedLyrics = withSource(
            osStructuredLyricsToILyric(syncedLyrics),
            'server-synced',
          )

          if (hasLyricsText(serverSyncedLyrics)) {
            writeCache(cacheKey, serverSyncedLyrics)

            return serverSyncedLyrics
          }
        }
      }

      // save the plain lyrics retrieved from the server (if there are any)
      if (structuredLyrics[0]?.line?.length) {
        osUnsyncedLyricsFound = osStructuredLyricsToILyric(structuredLyrics[0])
      }
    }
  }

  if (preferSyncedLyrics) {
    const lyrics = await getLyricsFromLRCLib(getLyricsData)

    if (hasLyricsText(lyrics)) {
      const found = withSource(lyrics, 'lrclib')
      writeCache(cacheKey, found)

      return found
    }
  }

  // if the server supported the songLyrics extension and lrc did not have lyrics, we don't need to query the server and lrc again.
  // so return the plain lyrics if we found them
  if (hasLyricsText(osUnsyncedLyricsFound)) {
    const found = withSource(osUnsyncedLyricsFound, 'server-plain')
    writeCache(cacheKey, found)

    return found
  }

  const response = await httpClient<LyricsResponse>('/getLyrics', {
    method: 'GET',
    query: {
      artist: getLyricsData.artist,
      title: getLyricsData.title,
    },
  })

  if (!response) serverAnswered = false

  // Navidrome answers "no match" with { value: "" }: an object, so truthy.
  const lyricNotFound = !hasLyricsText(response?.data.lyrics)

  // If the Subsonic API did not return lyrics and the user does not prefer synced lyrics,
  // fallback to fetching lyrics from the LrcLib.
  // Note: If `preferSyncedLyrics` is true and we reached this point, it means the LrcLib
  // does not contains lyrics for the track, so the fallback is unnecessary in that case.
  if (lyricNotFound && !preferSyncedLyrics) {
    const lyrics = await getLyricsFromLRCLib(getLyricsData)

    if (hasLyricsText(lyrics)) {
      const found = withSource(lyrics, 'lrclib')
      writeCache(cacheKey, found)
      return found
    }

    if (!serverAnswered) throw new ServerError('noAnswer', 'lyrics')
    return lyrics
  }

  if (!lyricNotFound && response) {
    const found = withSource(response.data.lyrics, 'server-legacy')
    writeCache(cacheKey, found)
    return found
  }

  if (!serverAnswered) throw new ServerError('noAnswer', 'lyrics')
  return response?.data.lyrics
}

/** The last background check (for the tests). */
const revalidations: { last: Promise<void> } = { last: Promise.resolve() }

/**
 * The background check behind a cached copy: asks the server again (never
 * LRCLIB) and returns lyrics to replace the cached copy with, or null to keep
 * it. Null whenever a request fails, the server has nothing, or what it has
 * comes later in sourceOrder than the cached copy: a failed or empty answer
 * never clears or replaces cached lyrics.
 */
async function revalidate(
  data: GetLyricsData,
  cached: CachedLyric,
  preferSyncedLyrics: boolean,
  songLyricsEnabled: boolean,
): Promise<CachedLyric | null> {
  const order = sourceOrder(preferSyncedLyrics)
  // A copy without a source (none in v3, but be safe) can be replaced by any
  // server answer.
  const cachedRank = cached.source ? order.indexOf(cached.source) : order.length
  let structured: IStructuredLyric[] | undefined
  let structuredFetched = false

  for (const [rank, source] of order.entries()) {
    // Steps after the cached copy's can only give lyrics it outranks.
    if (rank > cachedRank) return null
    if (source === 'lrclib') continue

    let found: ILyric | undefined
    if (source === 'server-synced' || source === 'server-plain') {
      if (!songLyricsEnabled) continue
      if (!structuredFetched) {
        const response = await askStructured(data.id)
        if (!answered(response)) return null
        structured = ownLyrics(response)
        structuredFetched = true
      }
      const pick =
        source === 'server-synced'
          ? structured?.find((l) => l.synced && l.line?.length)
          : structured?.[0]?.line?.length
            ? structured[0]
            : undefined
      if (pick) found = osStructuredLyricsToILyric(pick)
    } else {
      const response = await httpClient<LyricsResponse>('/getLyrics', {
        method: 'GET',
        query: { artist: data.artist, title: data.title },
      })
      if (!answered(response)) return null
      found = response.data.lyrics
    }

    if (hasLyricsText(found)) {
      const fresh = withSource(found, source)
      if (rank === cachedRank && sameLyrics(fresh, cached)) return null
      return fresh
    }
  }
  return null
}

async function getLyricsFromLRCLib(getLyricsData: GetLyricsData) {
  const { lrclib } = usePlayerStore.getState().settings.privacy

  const { title, album, duration, artist } = getLyricsData

  if (!lrclib.enabled) {
    return {
      artist,
      title,
      value: '',
      lang: 'xxx',
    }
  }

  try {
    const params = new URLSearchParams({
      artist_name: artist,
      track_name: title,
    })

    if (duration) params.append('duration', duration.toString())
    if (album) params.append('album_name', album)

    let defaultLrcLibUrl = 'https://lrclib.net/api/get'

    if (lrclib.customUrlEnabled && lrclib.customUrl !== '') {
      defaultLrcLibUrl = `${lrclib.customUrl}/api/get`
    }

    const url = new URL(defaultLrcLibUrl)
    url.search = params.toString()

    const request = await fetch(url.toString(), {
      headers: {
        'Lrclib-Client': lrclibClient,
      },
      signal: AbortSignal.timeout(TIME_LIMIT_MS.normal),
    })
    const response: LRCLibResponse = await request.json()

    if (response) {
      const { syncedLyrics, plainLyrics } = response

      let finalLyric = ''

      if (syncedLyrics) {
        finalLyric = syncedLyrics
      } else if (plainLyrics) {
        finalLyric = plainLyrics
      }

      return {
        artist,
        title,
        value: formatLyrics(finalLyric),
        lang: 'xxx',
      }
    }
  } catch {}

  return {
    artist,
    title,
    value: '',
    lang: 'xxx',
  }
}

function formatLyrics(lyrics: string) {
  return lyrics.trim().replaceAll('\r\n', '\n')
}

/**
 * Bump to read every song's lyrics again once (cached copies become
 * unreachable). v2: 0.6.0 fixed embedded lyrics of local songs.
 * v3: 0.6.8 stopped caching empty results
 */
const LYRICS_CACHE_VERSION = 'v3'

function getLyricsCacheKey(
  getLyricsData: GetLyricsData,
  preferSyncedLyrics: boolean,
  songLyricsEnabled?: boolean,
) {
  const { artist, title } = getLyricsData

  const type = preferSyncedLyrics ? 'synced' : 'plain'
  const serverExtension = songLyricsEnabled ? 'internal' : 'external'

  const keys = [
    'lyrics',
    LYRICS_CACHE_VERSION,
    artist,
    title,
    type,
    serverExtension,
  ]

  return keys.join(':')
}

function osStructuredLyricsToILyric(lyrics: IStructuredLyric): ILyric {
  const cues = lyrics.cueLine ?? []
  return {
    artist: lyrics.displayArtist,
    title: lyrics.displayTitle,
    lang: normalizeLangCode(lyrics.lang),
    value: formatLyrics(
      lyrics.line
        .map((line, i) =>
          osLineToILyricLine(
            line,
            cues.filter((c) => c.index === i),
          ),
        )
        .join('\n'),
    ),
  }
}

function osLineToILyricLine(
  line: IStructuredLine,
  cues: IStructuredCueLine[],
): string {
  if (line.start === undefined) return line.value
  return `[${stamp(line.start)}] ${wordsToLrc(line.value, cues) ?? line.value}`
}

export const lyrics = {
  getLyrics,
  getLyricsFromLRCLib,
  getLyricsCacheKey,
  /** Resolves when the last background check is done (tests). */
  revalidated: () => revalidations.last,
}
