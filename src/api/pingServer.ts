import { subsonicClient } from '@/utils/appName'
import { authQueryParams, TIME_LIMIT_MS } from './httpClient'

export async function pingServer(
  url: string,
  user: string,
  token: string,
  protocolVersion?: string,
): Promise<'ok' | 'refused' | 'no-answer'> {
  try {
    const query = {
      ...authQueryParams(user, token),
      v: protocolVersion || '1.16.0',
      c: subsonicClient,
      f: 'json',
    }

    const queries = new URLSearchParams(query).toString()

    const response = await fetch(`${url}/rest/ping.view?${queries}`, {
      method: 'GET',
      signal: AbortSignal.timeout(TIME_LIMIT_MS.normal),
    })
    const data = await response.json()

    // Check if there's a version error (code 30)
    if (
      data['subsonic-response'].status === 'failed' &&
      data['subsonic-response'].error.code === 30 &&
      !protocolVersion
    ) {
      // Retry the request with the server's preferred version
      return await pingServer(
        url,
        user,
        token,
        data['subsonic-response'].version,
      )
    }

    return data['subsonic-response'].status === 'ok' ? 'ok' : 'refused'
  } catch (_) {
    return 'no-answer'
  }
}
