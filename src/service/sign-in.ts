import { pingServer } from '@/api/pingServer'
import {
  isSupportedServer,
  queryServerInfo,
  ServerInfo,
} from '@/api/queryServerInfo'
import { t } from '@/i18n'
import { genPasswordToken } from '@/utils/salt'

/** Why a sign-in didn't work. `type`: what the server says it is. */
export type SignInProblem =
  | { why: 'no-answer' }
  | { why: 'refused' }
  | { why: 'not-navidrome'; type: string }

export type SignIn =
  | { ok: true; token: string; info: ServerInfo }
  | ({ ok: false } & SignInProblem)

/**
 * One check for every way to sign in (0.8.0): the sign-in page, a server
 * added in Settings and the music on this computer. First what the server is
 * (Rimelight works with Navidrome only), then whether it lets the user in.
 */
export async function checkSignIn(
  url: string,
  username: string,
  password: string,
): Promise<SignIn> {
  const info = await queryServerInfo(url)
  if (!info) return { ok: false, why: 'no-answer' }
  if (!isSupportedServer(info.type))
    return { ok: false, why: 'not-navidrome', type: info.type }
  const token = genPasswordToken(password)
  const answer = await pingServer(url, username, token)
  return answer === 'ok'
    ? { ok: true, token, info }
    : { ok: false, why: answer }
}

/** "gonic" → "Gonic"; a server that gives no name of its own → null. */
export function serverTypeName(type: string) {
  return type && type !== 'subsonic'
    ? type.charAt(0).toUpperCase() + type.slice(1)
    : null
}

export function signInMessage(problem: SignInProblem) {
  if (problem.why !== 'not-navidrome') return t(`login.problem.${problem.why}`)
  const name = serverTypeName(problem.type)
  return name
    ? t('login.problem.not-navidrome', { name })
    : t('login.problem.not-navidrome-unnamed')
}
