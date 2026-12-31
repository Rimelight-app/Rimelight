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
import { getLyricsCacheKey, type LyricsSong } from './lyrics-saved'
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

interface GetLyricsData extends LyricsSong {
  album?: string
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

type CachedLyric = ILyric & {
  source?: LyricsSource
  /** LRCLIB, which comes first, didn't answer: it is asked again (0.8.3). */
  askLrclib?: true
}

/**
 * The order getLyrics tries the sources in (first = preferred). Revalidation
 * only replaces a cached copy with an answer from the same or an earlier
 * step, so a server answer never pushes out better lyrics.
 *
 * A server that knows lyrics by the song's ID (every Navidrome) is asked only
 * that way (0.8.3). By artist and title ("legacy") it answers with any
 * recording of that name: the studio version's lyrics for the live one.
 */
function sourceOrder(
  preferSyncedLyrics: boolean,
  byId: boolean,
): LyricsSource[] {
  if (byId)
    return preferSyncedLyrics
      ? ['server-synced', 'lrclib', 'server-plain']
      : ['server-plain', 'lrclib']
  return preferSyncedLyrics
    ? ['lrclib', 'server-legacy']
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
  /** Ask everybody, although there is a cached copy (after a rescan). */
  anew?: boolean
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

/** What the sources say about a song, each asked once and only if needed. */
function askingFor(data: GetLyricsData, preferSyncedLyrics: boolean) {
  let structured: Promise<IStructuredLyric[] | null> | undefined
  /** The server's own, by the song's ID; null: no answer. */
  const own = () => {
    structured ??= askStructured(data.id).then((response) =>
      answered(response) ? ownLyrics(response) : null,
    )
    return structured
  }
  /** Lyrics, maybe without text ("there are none"); null: no answer. */
  return async (source: LyricsSource): Promise<ILyric | null> => {
    if (source === 'lrclib') return getLyricsFromLRCLib(data)
    if (source === 'server-legacy') {
      const response = await httpClient<LyricsResponse>('/getLyrics', {
        method: 'GET',
        query: { artist: data.artist, title: data.title },
      })
      return answered(response) ? (response.data.lyrics ?? {}) : null
    }
    const all = await own()
    if (!all) return null
    const pick =
      source === 'server-synced'
        ? all.find((l) => l.synced && l.line?.length)
        : all.find((l) => l.line?.length)
    if (!pick) return {}
    // Asked for plain lyrics: without the times.
    return osStructuredLyricsToILyric(pick, preferSyncedLyrics)
  }
}

async function getLyrics(
  getLyricsData: GetLyricsData,
  options: GetLyricsOptions = {},
): Promise<CachedLyric | undefined> {
  const { preferSyncedLyrics } = usePlayerStore.getState().settings.lyrics
  const byId = Boolean(getServerExtensions().songLyricsEnabled)
  const cacheEnabled = useAppStore.getState().pages.lyricsCacheEnabled
  const cacheKey = getLyricsCacheKey(getLyricsData, preferSyncedLyrics, byId)
  const order = sourceOrder(preferSyncedLyrics, byId)
  const ask = askingFor(getLyricsData, preferSyncedLyrics)

  const cached: CachedLyric | undefined = cacheEnabled
    ? await get(cacheKey)
    : undefined

  // An empty cached entry (written by 0.6.7 and older) counts as not cached.
  if (hasLyricsText(cached) && !options.anew) {
    // Show the cached copy now, then ask the server in the background.
    revalidations.last = revalidate(order, ask, cached)
      .then(async (fresh) => {
        if (!fresh) return
        if (cacheEnabled) await set(cacheKey, fresh)
        options.onUpdate?.(fresh)
      })
      .catch(() => undefined)
    return cached
  }

  // No answer isn't "no lyrics" (0.8.0): then the end is an error.
  let serverAnswered = true
  let lrclibAnswered = true
  for (const source of order) {
    const found = await ask(source)
    if (!found) {
      if (source === 'lrclib') lrclibAnswered = false
      else serverAnswered = false
      continue
    }
    if (!hasLyricsText(found)) continue
    const lyrics: CachedLyric = {
      ...found,
      source,
      ...(!lrclibAnswered && { askLrclib: true }),
    }
    // Only lyrics with text are ever written (0.6.8): a cached "no lyrics"
    // used to hide lyrics the server got later until Clear Caches. And what
    // is only second best, because the best didn't answer, doesn't take the
    // place of a copy (0.8.3).
    const secondBest = !lrclibAnswered || !serverAnswered
    if (cacheEnabled && !(secondBest && hasLyricsText(cached)))
      await set(cacheKey, lyrics)
    return lyrics
  }
  if (!serverAnswered) throw new ServerError('noAnswer', 'lyrics')
  return { value: '' }
}

/** The last background check (for the tests). */
const revalidations: { last: Promise<void> } = { last: Promise.resolve() }

/**
 * The background check behind a cached copy: asks the server again (LRCLIB
 * only if it owes an answer) and returns lyrics to replace the cached copy
 * with, or null to keep it. Null whenever a request fails, nothing is found,
 * or what is found comes later in the order than the cached copy: a failed or
 * empty answer never clears or replaces cached lyrics.
 */
async function revalidate(
  order: LyricsSource[],
  ask: ReturnType<typeof askingFor>,
  cached: CachedLyric,
): Promise<CachedLyric | null> {
  // A copy from a source that is no longer asked, or without one, can be
  // replaced by any server answer.
  const at = cached.source ? order.indexOf(cached.source) : -1
  const cachedRank = at < 0 ? order.length : at
  let owed = cached.askLrclib

  for (const [rank, source] of order.entries()) {
    // Steps after the cached copy's can only give lyrics it outranks.
    if (rank > cachedRank) break
    if (source === 'lrclib' && !owed) continue
    const found = await ask(source)
    if (!found) {
      if (source === 'lrclib') continue
      return null
    }
    if (source === 'lrclib') owed = undefined
    if (hasLyricsText(found)) {
      const fresh = { ...found, source, ...(owed && { askLrclib: owed }) }
      if (
        rank === cachedRank &&
        sameLyrics(fresh, cached) &&
        owed === cached.askLrclib
      )
        return null
      return fresh
    }
  }
  return null
}

/** Null: no answer. Without text: it has none, or it is switched off. */
async function getLyricsFromLRCLib(
  getLyricsData: GetLyricsData,
): Promise<ILyric | null> {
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
    // 404: it knows no such recording. Any other error says nothing.
    if (!request.ok && request.status !== 404) return null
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

  return null
}

function formatLyrics(lyrics: string) {
  return lyrics.trim().replaceAll('\r\n', '\n')
}

function osStructuredLyricsToILyric(
  lyrics: IStructuredLyric,
  withTimes: boolean,
): ILyric {
  const cues = lyrics.cueLine ?? []
  return {
    artist: lyrics.displayArtist,
    title: lyrics.displayTitle,
    lang: normalizeLangCode(lyrics.lang),
    value: formatLyrics(
      lyrics.line
        .map((line, i) =>
          withTimes
            ? osLineToILyricLine(
                line,
                cues.filter((c) => c.index === i),
              )
            : line.value,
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
