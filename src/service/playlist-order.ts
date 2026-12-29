import { httpBody, httpClientOrThrow, ServerError } from '@/api/httpClient'
import { showMessagePill } from '@/app/components/player/queue-pill'
import i18n from '@/i18n'
import { queryClient } from '@/lib/queryClient'
import { playlistAnswer, playlistsChanged } from '@/library'
import { useAppStore } from '@/store/app.store'
import type {
  PlaylistsResponse,
  PlaylistWithEntries,
} from '@/types/responses/playlist'
import { queryKeys } from '@/utils/queryKeys'
import { moveItem } from '@/utils/songListFunctions'
import { classifyPageError } from './playback-errors-rules'
import {
  inOrderOf,
  MOST_SONGS,
  mayRemove,
  type Refusal,
  type ServerPlaylist,
} from './playlist-order-rules'
import { change, orders, post } from './playlists'
import { tellProblem } from './server-message'

/**
 * Changes that name a playlist's songs by their places, or send them all anew
 * (0.8.2). The server is asked first what it has; if that isn't what is on
 * screen, nothing is written and a pill says why (playlist-order-rules.ts).
 */
const key = (id: string) => [queryKeys.playlist.single, id]
const idsOf = (songs: { id: string }[] = []) => songs.map((song) => song.id)

/** One of the two answers with a playlist's songs. */
async function answered(...request: Parameters<typeof httpBody>) {
  const [path, options] = request
  const { body } = await httpBody(path, {
    priority: 'auto',
    timeLimit: 'long',
    ...options,
  })
  const answer = await playlistAnswer(body)
  if (!answer.ok)
    throw new ServerError(
      classifyPageError({ subsonicCode: answer.code }),
      `${path}: Subsonic error ${answer.code}`,
    )
  return answer
}

async function askServer(id: string): Promise<ServerPlaylist> {
  const [lists, one] = await Promise.all([
    httpClientOrThrow<PlaylistsResponse>('/getPlaylists', { method: 'GET' }),
    answered('/getPlaylist', { query: { id } }),
  ])
  const counted = lists.playlists?.playlist?.find((p) => p.id === id)?.songCount
  return {
    ids: one.ids,
    // Not in the list: gone, or not ours to see. Then nothing is sure.
    counted: counted ?? -1,
    readonly: one.readonly,
    version: one.serverVersion ?? undefined,
  }
}

/** Long enough to read two sentences. */
const TOLD_MS = 7000

type What = 'remove' | 'move'

/** Says why nothing was changed. */
export const tellRefusal = (what: What, why: Refusal) =>
  showMessagePill(i18n.t(`rimelight.playlistEdit.${what}.${why}`), {
    kind: 'error',
    ms: TOLD_MS,
  })

/** The same, and shows what the server has. */
async function refuse(id: string, what: What, why: Refusal) {
  tellRefusal(what, why)
  if (why === 'readonly' || why === 'long') return
  await playlistsChanged()
  await queryClient.invalidateQueries({ queryKey: key(id) })
}

/**
 * Takes songs out of a playlist. `places`: in `shown`, the ids of the list on
 * screen. False: nothing was removed, and it was said why.
 */
export async function removeSongs(
  id: string,
  places: number[],
  shown: string[],
) {
  const why = await orders.inTurn(id, async () => {
    const why = mayRemove(shown, await askServer(id))
    if (!why)
      await change({
        playlistId: id,
        songIndexToRemove: places.map(String),
      })
    return why
  })
  if (why) await refuse(id, 'remove', why)
  else await playlistsChanged()
  return !why
}

/** The open page shows the playlist's songs in this order. */
const show = (id: string, ids: string[]) =>
  queryClient.setQueryData<PlaylistWithEntries>(key(id), (open) => {
    const entry = open && inOrderOf(open.entry ?? [], ids)
    return entry ? { ...open, entry } : open
  })

/**
 * The song at `from` goes to `to`: on the page at once, then on the server.
 * False: it can't, and it was said why.
 */
export function moveSong(id: string, from: number, to: number) {
  const open = queryClient.getQueryData<PlaylistWithEntries>(key(id))
  if (!open?.entry?.[from] || from === to) return false
  if (open.entry.length > MOST_SONGS) {
    tellRefusal('move', 'long')
    return false
  }
  const entry = moveItem(open.entry, from, to)
  queryClient.setQueryData<PlaylistWithEntries>(key(id), { ...open, entry })

  // Another account, or none: it is no longer ours to change, nor to talk of.
  const account = () => {
    const { url, username } = useAppStore.getState().data
    return `${username}@${url}`
  }
  const mine = account()
  const still = () => {
    if (account() !== mine) throw new Error('another account')
  }

  orders.order(id, idsOf(open.entry), idsOf(entry), {
    ask: () => {
      still()
      return askServer(id)
    },
    write: async (ids) => {
      still()
      const songs = new URLSearchParams({ playlistId: id })
      for (const songId of ids) songs.append('songId', songId)
      const has = await answered('/createPlaylist', post(songs))
      await has.keep()
      return has.ids
    },
    undo: (ids, why) => {
      if (account() !== mine) return
      show(id, ids)
      if ('failed' in why) tellProblem(why.failed)
      else refuse(id, 'move', why.refused)
    },
  })
  return true
}
