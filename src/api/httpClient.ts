import defaultAlbumArt from '@/assets/default_album_art.png'
import defaultArtistArt from '@/assets/default_artist_art.png'
import {
  classifyPageError,
  PageErrorKind,
} from '@/service/playback-errors-rules'
import { useAppStore } from '@/store/app.store'
import { CoverArt } from '@/types/coverArtType'
import { subsonicClient } from '@/utils/appName'
import { COVER_SIZE, type CoverSize } from '@/utils/cover-size'
import { saltWord } from '@/utils/salt'

export type QueryType = Record<string, string | number | undefined>

export interface FetchOptions extends RequestInit {
  query?: QueryType
  /** How long it may take (TIME_LIMIT_MS); 'normal' if not said. */
  timeLimit?: keyof typeof TIME_LIMIT_MS
}

/** Who is asking: the name and the saved token (utils/salt.ts). */
export function authQueryParams(username: string, token: string) {
  return { u: username ?? '', t: token ?? '', s: saltWord }
}

function queryParams() {
  const { username, password, protocolVersion } = useAppStore.getState().data

  return {
    ...authQueryParams(username, password),
    v: protocolVersion || '1.16.0',
    c: subsonicClient,
    f: 'json',
  }
}

function getUrl(path: string, options?: QueryType) {
  const serverUrl = useAppStore.getState().data.url
  const params = new URLSearchParams(queryParams())

  if (options) {
    Object.keys(options).forEach((key) => {
      const query = options[key]

      if (query !== undefined) {
        params.append(key, query.toString())
      }
    })
  }

  const queries = params.toString()
  const pathWithoutSlash = path.startsWith('/') ? path.substring(1) : path
  let url = `${serverUrl}/rest/${pathWithoutSlash}`
  url += path.includes('?') ? '&' : '?'
  url += queries

  return url
}

/**
 * How long a request may take, body included. One place for all of them
 * (0.8.0; until 0.7.5 most had no limit, and a server that took a request but
 * never answered left the page waiting for ever).
 */
export const TIME_LIMIT_MS = {
  /** Small and often: ping, playback reports, the saved queue. */
  quick: 8_000,
  /** What a page or a click waits for. */
  normal: 15_000,
  /** Big answers and work the server has to do first. */
  long: 60_000,
}

/**
 * A request failed. `kind` decides what is shown (classifyPageError): no
 * answer, a rejected login, something that isn't there, or a server that
 * answered with an error. "Failed" is never shown as "empty".
 */
export class ServerError extends Error {
  constructor(
    readonly kind: PageErrorKind,
    message: string,
    /** The time limit ran out: asking again at once would only wait again. */
    readonly late = false,
  ) {
    super(message)
    this.name = 'ServerError'
  }
}

/** Told whether each request got an answer (service/connection.ts). */
let onAnswer: (answered: boolean) => void = () => {}
export const watchAnswers = (fn: (answered: boolean) => void) => {
  onAnswer = fn
}

/**
 * Sends a request and reads its answer with `read`; throws a ServerError or
 * an AbortError.
 */
async function answerOf<T>(
  path: string,
  options: FetchOptions,
  read: (response: Response) => Promise<T>,
): Promise<{ total: number | null; body: T }> {
  const { query, timeLimit = 'normal', signal, ...init } = options
  const limit = AbortSignal.timeout(TIME_LIMIT_MS[timeLimit])
  const noAnswer = (error: unknown) => {
    // Cancelled on purpose (a newer search, another account): not a failure.
    if (signal?.aborted) return error
    onAnswer(false)
    return new ServerError(
      'noAnswer',
      `${path}: ${String(error)}`,
      limit.aborted,
    )
  }
  let response: Response
  try {
    response = await fetch(getUrl(path, query), {
      ...init,
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    })
  } catch (error) {
    throw noAnswer(error)
  }
  onAnswer(true)
  if (!response.ok) {
    throw new ServerError(
      classifyPageError({ status: response.status }),
      `${path}: HTTP ${response.status}`,
    )
  }
  const total = response.headers.get('x-total-count')
  try {
    return {
      total: total === null ? null : Number.parseInt(total, 10),
      body: await read(response),
    }
  } catch (error) {
    if (signal?.aborted || limit.aborted) throw noAnswer(error)
    throw new ServerError(classifyPageError({ badBody: true }), 'bad JSON')
  }
}

async function send<T>(
  path: string,
  options: FetchOptions,
): Promise<{ count: number; data: T & SubsonicStatus }> {
  const { total, body } = await answerOf(
    path,
    options,
    (response): Promise<{ 'subsonic-response'?: T & SubsonicStatus }> =>
      response.json(),
  )
  const data = body?.['subsonic-response']
  if (!data) {
    throw new ServerError(classifyPageError({ badBody: true }), 'no body')
  }
  return { count: total ?? 0, data }
}

/**
 * The answer as it came over the line, for the library on this computer
 * (src/library): its own thread looks into it, not the window. A Subsonic
 * "failed" answer is one of those; only no answer at all throws here.
 */
export const httpBody = (path: string, options: FetchOptions) =>
  answerOf(
    path,
    // The page the user looks at goes first.
    { method: 'GET', priority: 'low', ...options },
    async (response) => new Uint8Array(await response.arrayBuffer()),
  )

/**
 * For what a page shows and what a click needs: throws a ServerError when it
 * fails, also for a Subsonic "failed" answer. With the list's total
 * (Navidrome's x-total-count).
 */
export async function httpListOrThrow<T>(
  path: string,
  options: FetchOptions,
): Promise<{ count: number; data: T }> {
  const { count, data } = await send<T>(path, options)
  if (data.status === 'failed') {
    const code = data.error?.code ?? 0
    throw new ServerError(
      classifyPageError({ subsonicCode: code }),
      `${path}: Subsonic error ${code}: ${data.error?.message ?? ''}`,
    )
  }
  return { count, data }
}

/** The same without the total. */
export async function httpClientOrThrow<T>(
  path: string,
  options: FetchOptions,
): Promise<T> {
  return (await httpListOrThrow<T>(path, options)).data
}

/**
 * For things nobody waits for (reports, listens, checks): the answer as it
 * is, also a "failed" one, or undefined without one. Not for what a page
 * shows: there "undefined" would look like "empty".
 */
export async function httpClient<T>(
  path: string,
  options: FetchOptions,
): Promise<{ count: number; data: T } | undefined> {
  try {
    return await send<T>(path, options)
  } catch (error) {
    if ((error as Error)?.name !== 'AbortError')
      console.warn(`[request] ${(error as Error)?.message ?? error}`)
    return undefined
  }
}

type SubsonicStatus = {
  status?: string
  error?: { code?: number; message?: string }
}

export function getSimpleCoverArtUrl(
  id?: string,
  type: CoverArt = 'album',
  size: CoverSize = COVER_SIZE.card,
): string {
  if (!id) {
    // everything except artists uses the same default cover art
    return type === 'artist' ? defaultArtistArt : defaultAlbumArt
  }

  return getUrl('getCoverArt', { id, size })
}

export function getSongStreamUrl(
  id: string,
  maxBitRate?: string,
  format?: string,
  cacheBustToken?: string,
) {
  return getUrl('stream', {
    id,
    maxBitRate,
    format,
    estimateContentLength: 'true',
    ...(cacheBustToken ? { _cb: cacheBustToken } : {}),
  })
}

export function getDownloadUrl(id: string, maxBitRate = '0', format = 'raw') {
  return getUrl('download', {
    id,
    maxBitRate,
    format,
  })
}
