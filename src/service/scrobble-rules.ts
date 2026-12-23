/**
 * Listens that couldn't be sent wait here (pure rules, so they can be tested
 * without the app; service/scrobble.ts sends them).
 */
export interface PendingListen {
  id: string
  title: string
  artist: string
  /** When the song was heard; sent with the listen, however late. */
  time: number
  /** How often the server answered and refused this listen. */
  attempts: number
  /** Who heard it ("name@address"). Missing in lists of 0.7.5 and older. */
  account?: string
}

/** A server that answers may refuse a listen this often before it goes. */
export const MAX_REFUSED = 50

/**
 * Listens waiting in an older version have no account: 0.7.5 sent them to
 * whoever was signed in, so they go to the account signed in now.
 */
export function withAccount(pending: PendingListen[], account: string) {
  return pending.some((p) => p.account === undefined)
    ? pending.map((p) => (p.account === undefined ? { ...p, account } : p))
    : pending
}

/** What waits for this account, oldest first. */
export const listensOf = (pending: PendingListen[], account: string) =>
  pending
    .filter((p) => p.account === undefined || p.account === account)
    .sort((a, b) => a.time - b.time)

/**
 * What the server said to one listen:
 * - `sent`: done;
 * - `wait`: no answer, a server error or a rejected login. The listen waits as
 *   long as that takes and nothing is counted;
 * - `refused`: the server is fine and doesn't want this one (the song was
 *   deleted). Counted, so it doesn't wait for ever.
 */
export type ListenAnswer = 'sent' | 'wait' | 'refused'

/** Subsonic's error codes about the login (docs: 40, 41, 42, 43, 44, 50). */
const LOGIN_CODES = [40, 41, 42, 43, 44, 50]

export function listenAnswer(
  data: { status?: string; error?: { code?: number } } | undefined,
): ListenAnswer {
  if (!data) return 'wait'
  if (data.status === 'ok') return 'sent'
  return LOGIN_CODES.includes(data.error?.code ?? 0) ? 'wait' : 'refused'
}

/** The list after one answer. Everything else in it stays as it is. */
export function afterAnswer(
  pending: PendingListen[],
  listen: PendingListen,
  answer: ListenAnswer,
) {
  if (answer === 'wait') return pending
  const same = (p: PendingListen) =>
    p.id === listen.id &&
    p.time === listen.time &&
    (p.account ?? listen.account) === listen.account
  if (answer === 'sent' || listen.attempts + 1 >= MAX_REFUSED)
    return pending.filter((p) => !same(p))
  return pending.map((p) => (same(p) ? { ...p, attempts: p.attempts + 1 } : p))
}
