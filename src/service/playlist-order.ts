import { httpClientOrThrow } from '@/api/httpClient'
import { showMessagePill } from '@/app/components/player/queue-pill'
import i18n from '@/i18n'
import { queryClient } from '@/lib/queryClient'
import { playlistsChanged } from '@/library'
import type {
  PlaylistsResponse,
  PlaylistWithEntriesResponse,
} from '@/types/responses/playlist'
import { queryKeys } from '@/utils/queryKeys'
import {
  mayRemove,
  type Refusal,
  type ServerPlaylist,
} from './playlist-order-rules'
import { playlists } from './playlists'

/**
 * Changes that name a playlist's songs by their places (0.8.2). The server is
 * asked first what it has; if that isn't what is on screen, nothing is written
 * and a pill says why (playlist-order-rules.ts).
 */
async function askServer(id: string): Promise<ServerPlaylist> {
  const [lists, one] = await Promise.all([
    httpClientOrThrow<PlaylistsResponse>('/getPlaylists', { method: 'GET' }),
    httpClientOrThrow<PlaylistWithEntriesResponse>('/getPlaylist', {
      method: 'GET',
      query: { id },
      timeLimit: 'long',
    }),
  ])
  const ids = (one.playlist.entry ?? []).map((song) => song.id)
  const counted = lists.playlists?.playlist?.find((p) => p.id === id)?.songCount
  return {
    ids,
    // Not in the list: gone, or not ours to see. Then nothing is sure.
    counted: counted ?? -1,
    readonly: one.playlist.readonly,
    version: one.serverVersion,
  }
}

/** Long enough to read two sentences. */
const TOLD_MS = 7000

/** Says why nothing was changed. */
export const tellRefusal = (what: 'remove', why: Refusal) =>
  showMessagePill(i18n.t(`rimelight.playlistEdit.${what}.${why}`), {
    kind: 'error',
    ms: TOLD_MS,
  })

/** The same, and shows what the server has. */
async function refuse(id: string, what: 'remove', why: Refusal) {
  tellRefusal(what, why)
  if (why === 'readonly') return
  await playlistsChanged()
  await queryClient.invalidateQueries({
    queryKey: [queryKeys.playlist.single, id],
  })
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
  const why = mayRemove(shown, await askServer(id))
  if (why) {
    await refuse(id, 'remove', why)
    return false
  }
  await playlists.update({
    playlistId: id,
    songIndexToRemove: places.map(String),
  })
  return true
}
