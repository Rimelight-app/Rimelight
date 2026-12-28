import { getSongStreamUrl } from '@/api/httpClient'
import { showMessagePill } from '@/app/components/player/queue-pill'
import i18n from '@/i18n'
import { usePlayerStore } from '@/store/player.store'
import { LoopState } from '@/types/playerContext'
import type { ISong } from '@/types/responses/song'
import { isLinux } from '@/utils/desktop'
import { logger } from '@/utils/logger'
import { convertM4aOnRetry } from '@/utils/m4a'
import { markUnreachable, serverAnswers } from './connection'
import { isUsingLocalLibrary } from './local-library'
import { decideOnError } from './playback-errors-rules'
import { isLocalSongId } from './queue-sync'

/**
 * The one error path for songs that can't be played, used by both audio
 * engines (HTML audio's `error` event, mpv's load failure or `end-file` with
 * an error). Rules in playback-errors-rules.ts:
 *  - server unreachable: pause on the song with "Can't reach <server>"
 *  - first failure: load the same song once more (a message only if the
 *    server was silent: that took a while)
 *  - again: "Couldn't play <title>", next song (playbackError is set until
 *    the next song plays)
 *  - 3 songs in a row, or the last song: stop (the queue stays)
 */

const retried = new Set<string>()
let failuresInARow = 0
let handling: string | null = null

const t = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(`rimelight.playbackErrors.${key}`, opts)

/** Songs from "Music on this computer" don't depend on the server. */
function isLocalSong(songId: string) {
  return isUsingLocalLibrary() || isLocalSongId(songId)
}

/**
 * A local ALAC song that the local server couldn't convert to FLAC answers
 * 415 with the reason (local-library/server.ts). The message names mpv.
 */
async function alacMessage(song: ISong): Promise<string | null> {
  if (!isLocalSong(song.id)) return null
  if (!/^(m4a|mp4)$/i.test(song.suffix ?? '')) return null
  try {
    const res = await fetch(getSongStreamUrl(song.id, undefined, 'opus'), {
      headers: { Range: 'bytes=0-1' },
    })
    if (res.status !== 415) return null
    const reason = await res.text()
    if (reason === 'alac:no-mpv' && isLinux) return t('alacNeedsMpv')
    return t('alacConvertFailed', { title: song.title })
  } catch {
    return null
  }
}

/**
 * Call when the current song failed to load or play.
 * @param songId the song that failed (ignored if it is no longer current)
 * @param retry loads the same song again in the engine
 * @param how silent: the server never answered (0.8.1). tries: how often this
 *   place was tried again already, when the engine knows better.
 */
export async function handleSongError(
  songId: string,
  retry: () => void,
  how: { silent?: boolean; tries?: number } = {},
) {
  const store = usePlayerStore.getState()
  const current = store.songlist.currentList[store.songlist.currentSongIndex]
  if (!current || current.id !== songId) return
  if (handling === songId) return
  handling = songId
  try {
    const reachable = isLocalSong(songId) || (await serverAnswers())
    const { loopState } = usePlayerStore.getState().playerState
    const decision = decideOnError({
      reachable,
      retries: Math.max(retried.has(songId) ? 1 : 0, how.tries ?? 0),
      failuresInARow,
      hasNext:
        usePlayerStore.getState().actions.hasNextSong() ||
        loopState === LoopState.All,
    })
    logger.info('[playback] song failed', { songId, decision })
    const { actions } = usePlayerStore.getState()
    // The user may have moved on while the server was asked.
    const now = usePlayerStore.getState().songlist
    if (now.currentList[now.currentSongIndex]?.id !== songId) return

    switch (decision) {
      case 'offline':
        actions.setPlayingState(false)
        // "Can't reach <server>" stays until the server answers again.
        markUnreachable('playback')
        return
      case 'retry':
        retried.add(songId)
        // It took long already, and may again: say what is going on.
        if (how.silent)
          showMessagePill(t('notLoading', { title: current.title }), {
            kind: 'error',
          })
        // An .m4a played as the original (AAC) that fails may be ALAC:
        // the retry asks the server to convert it (built-in engine).
        if (convertM4aOnRetry(current)) {
          logger.info('[playback] m4a: converting on retry', { songId })
        }
        retry()
        return
      default:
        break
    }

    retried.delete(songId)
    failuresInARow++
    actions.setPlaybackError({ songId, title: current.title })
    if (decision === 'stopLimit') {
      failuresInARow = 0
      actions.setPlayingState(false)
      showMessagePill(t('stoppedInARow', { count: 3 }), { kind: 'error' })
      return
    }
    const alac = await alacMessage(current)
    showMessagePill(alac ?? t('couldNotPlay', { title: current.title }), {
      kind: 'error',
    })
    // The user may have moved on while the local server was asked.
    const after = usePlayerStore.getState().songlist
    if (after.currentList[after.currentSongIndex]?.id !== songId) return
    if (decision === 'stopAtEnd') {
      actions.stopAtEnd()
      return
    }
    actions.playNextSong()
    actions.setPlayingState(true)
  } finally {
    handling = null
  }
}

/** A song is really playing: the failure streak is over. */
export function notePlaybackProgress(songId: string) {
  retried.delete(songId)
  failuresInARow = 0
  const { playbackError } = usePlayerStore.getState().playerState
  if (playbackError && playbackError.songId !== songId) {
    usePlayerStore.getState().actions.setPlaybackError(null)
  }
}
