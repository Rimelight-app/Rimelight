import { subsonicClient } from '@/utils/appName'
import { authQueryParams, TIME_LIMIT_MS } from './httpClient'

export type ServerInfo = {
  /** What the server calls itself, in small letters ("navidrome"). */
  type: string
  protocolVersion: string
  extensionsSupported: Record<string, number[]>
}

/**
 * Asks an address what it is. A server says its name and version also to
 * somebody it doesn't let in, so this needs no sign-in. null: no answer, or
 * an answer that isn't a music server's; never a guess (up to 0.7.5 a failed
 * request was taken for a "subsonic" server, and saved as one).
 */
export async function queryServerInfo(url: string): Promise<ServerInfo | null> {
  const queries = new URLSearchParams({
    ...authQueryParams('dummy', 'dummy'),
    v: '1.16.0',
    c: subsonicClient,
    f: 'json',
  }).toString()
  const ask = async (path: string) => {
    const response = await fetch(`${url}/rest/${path}.view?${queries}`, {
      method: 'GET',
      signal: AbortSignal.timeout(TIME_LIMIT_MS.normal),
    })
    return (await response.json())?.['subsonic-response']
  }

  try {
    const answer = await ask('ping')
    if (!answer) return null
    const extensionsSupported: Record<string, number[]> = {}
    if (answer.openSubsonic) {
      const list = await ask('getOpenSubsonicExtensions').catch(() => null)
      for (const e of list?.openSubsonicExtensions ?? [])
        if (e?.name) extensionsSupported[e.name] = e.versions ?? []
    }
    return {
      type: String(answer.type ?? 'subsonic').toLowerCase(),
      protocolVersion: answer.version ?? '1.16.0',
      extensionsSupported,
    }
  } catch {
    return null
  }
}

/** The servers Rimelight works with: Navidrome and its own, for local music. */
export const isSupportedServer = (type: string) =>
  type === 'navidrome' || type === 'clearplay'
