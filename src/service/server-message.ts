import { ServerError } from '@/api/httpClient'
import { showMessagePill } from '@/app/components/player/queue-pill'
import { t } from '@/i18n'
import { serverName } from './connection'

/** One honest sentence for a request that failed. */
export function problemText(error: unknown) {
  const kind = error instanceof ServerError ? error.kind : 'server'
  return t(`rimelight.problem.${kind}`, { server: serverName() })
}

/** Says in a pill why a click did nothing. */
export function tellProblem(error: unknown) {
  showMessagePill(problemText(error), { kind: 'error' })
}

/**
 * For a click that needs the server (play an album, a playlist, a genre):
 * without an answer a pill says so, instead of nothing happening.
 */
export async function orTell<T>(asked: Promise<T>): Promise<T | undefined> {
  try {
    return await asked
  } catch (error) {
    tellProblem(error)
    return undefined
  }
}
