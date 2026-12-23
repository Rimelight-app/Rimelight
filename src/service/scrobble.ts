import { httpClient } from '@/api/httpClient'
import { listened } from '@/library'
import { useScrobbleStore } from '@/store/scrobble.store'
import { SubsonicResponse } from '@/types/responses/subsonicResponse'
import dateTime from '@/utils/dateTime'
import { logger } from '@/utils/logger'
import { getServerExtensions } from '@/utils/servers'
import { viewAccount } from '@/utils/view-memory'
import { useConnectionStore } from './connection'
import {
  afterAnswer,
  type ListenAnswer,
  listenAnswer,
  listensOf,
  type PendingListen,
  withAccount,
} from './scrobble-rules'

type SongRef = { id: string; title?: string; artist?: string }

async function post(
  id: string,
  submission: boolean,
  time: number,
): Promise<ListenAnswer> {
  const response = await httpClient<SubsonicResponse>('/scrobble', {
    method: 'GET',
    query: {
      id,
      submission: submission ? 'true' : 'false',
      time: time.toString(),
    },
  })
  const answer = listenAnswer(response?.data)
  if (submission && answer === 'sent') listened(id, time)
  return answer
}

/**
 * Reports playback to the server, which forwards it to Last.fm/ListenBrainz
 * when those are linked in Navidrome. Listens that fail (offline, server
 * restarting, VPN hiccup) are kept, however long it takes, and sent with
 * their original time to the account that heard them (scrobble-rules.ts), so
 * they still land in the right place in your history.
 */
async function send(song: SongRef | string, submission = true) {
  const ref = typeof song === 'string' ? { id: song } : song
  const store = useScrobbleStore.getState()
  if (!store.enabled) return
  // Servers with reportPlayback get "now playing" from playback-reporter.ts,
  // which can also say paused and stopped. Listens are still sent here.
  if (!submission && getServerExtensions().playbackReportEnabled) return

  const time = dateTime().valueOf()
  // Whose listen it is, before the wait: the account can change meanwhile.
  const account = viewAccount()
  logger.info(`${submission ? 'Scrobbling' : 'Now playing'}`, { id: ref.id })

  const answer = await post(ref.id, submission, time)
  const base = {
    id: ref.id,
    title: ref.title ?? '',
    artist: ref.artist ?? '',
    at: time,
  }

  if (!submission) {
    store.addLog({
      ...base,
      kind: 'nowPlaying',
      status: answer === 'sent' ? 'sent' : 'failed',
    })
    return
  }

  if (answer === 'sent') {
    store.addLog({ ...base, kind: 'listen', status: 'sent' })
    flush()
    return
  }

  store.addLog({ ...base, kind: 'listen', status: 'queued' })
  useScrobbleStore.setState((state) => ({
    pending: [
      ...state.pending,
      {
        id: ref.id,
        title: base.title,
        artist: base.artist,
        time,
        attempts: 0,
        account,
      },
    ],
  }))
}

/** The listens of the account signed in now. */
export const waitingListens = (pending: PendingListen[]) =>
  listensOf(pending, viewAccount())

let flushing = false

/**
 * Sends the waiting listens of this account, oldest first. The first one
 * without an answer ends the round: the rest would only wait as well.
 */
async function flush() {
  if (flushing) return
  flushing = true
  try {
    const account = viewAccount()
    const { addLog } = useScrobbleStore.getState()
    useScrobbleStore.setState((s) => ({
      pending: withAccount(s.pending, account),
    }))
    const waiting = listensOf(useScrobbleStore.getState().pending, account)
    for (const item of waiting) {
      const answer = await post(item.id, true, item.time)
      // Signed in as somebody else meanwhile: the answer is still about this
      // listen, but the next request would go to the wrong account.
      useScrobbleStore.setState((s) => ({
        pending: afterAnswer(s.pending, item, answer),
      }))
      if (answer === 'sent') {
        addLog({
          id: item.id,
          title: item.title,
          artist: item.artist,
          kind: 'listen',
          status: 'sent',
          at: item.time,
        })
      }
      if (answer === 'wait' || viewAccount() !== account) return
    }
  } finally {
    flushing = false
  }
}

let started = false

/**
 * Retries waiting listens every minute, when the network comes back and as
 * soon as the server answers again.
 */
function startRetryLoop() {
  if (started) return
  started = true
  window.setInterval(() => {
    if (useScrobbleStore.getState().pending.length) flush()
  }, 60_000)
  window.addEventListener('online', () => flush())
  useConnectionStore.subscribe((now, before) => {
    if (before.unreachable && !now.unreachable) flush()
  })
  window.setTimeout(() => flush(), 5_000)
}

export const scrobble = {
  send,
  flush,
  startRetryLoop,
}
