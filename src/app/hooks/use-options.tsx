import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMatches } from 'react-router-dom'
import { getDownloadUrl } from '@/api/httpClient'
import {
  showAddedPill,
  showQueuePill,
} from '@/app/components/player/queue-pill'
import { tellRefusal } from '@/service/playlist-order'
import { splitByList } from '@/service/playlist-order-rules'
import { orTell } from '@/service/server-message'
import { subsonic } from '@/service/subsonic'
import { usePlayerActions } from '@/store/player.store'
import {
  usePlaylistAlreadyThere,
  usePlaylistRemoveSong,
} from '@/store/playlists.store'
import { useSongInfo } from '@/store/ui.store'
import { PlaybackSource } from '@/types/playerContext'
import type { SongToAdd } from '@/types/playlistsContext'
import type { Playlist, PlaylistWithEntries } from '@/types/responses/playlist'
import { ISong } from '@/types/responses/song'
import { isDesktop } from '@/utils/desktop'
import { queryKeys } from '@/utils/queryKeys'
import { useDownload } from './use-download'

type PlaylistToFill = Pick<Playlist, 'id' | 'name'>

export function useOptions() {
  const { setNextOnQueue, setLastOnQueue, setSongList } = usePlayerActions()
  const { downloadBrowser, downloadDesktop } = useDownload()
  const { setActionData, setConfirmDialogState } = usePlaylistRemoveSong()
  const { ask } = usePlaylistAlreadyThere()
  const matches = useMatches()
  const { setSongId, setModalOpen } = useSongInfo()

  const isOnPlaylistPage = matches.find((route) => route.id === 'playlist')
  const playlistId = isOnPlaylistPage?.params.playlistId ?? ''

  const queryClient = useQueryClient()

  function play(list: ISong[], source?: PlaybackSource) {
    setSongList(list, 0, false, source)
  }

  function playNext(list: ISong[]) {
    setNextOnQueue(list)
    showQueuePill('next', list.length)
  }

  function playLast(list: ISong[]) {
    setLastOnQueue(list)
    showQueuePill('last', list.length)
  }

  function startDownload(id: string) {
    const url = getDownloadUrl(id)

    if (isDesktop()) {
      downloadDesktop(url, id)
    } else {
      downloadBrowser(url)
    }
  }

  const updateMutation = useMutation({
    mutationFn: subsonic.playlists.update,
    onSuccess: () => {
      if (isOnPlaylistPage) {
        queryClient.invalidateQueries({
          queryKey: [queryKeys.playlist.single, playlistId],
        })
      }
    },
  })

  /** Asks first when some of them are in it already (0.8.2). */
  async function addToPlaylist(playlist: PlaylistToFill, songs: SongToAdd[]) {
    const add = async (chosen: SongToAdd[]) => {
      const added = await orTell(
        updateMutation
          .mutateAsync({
            playlistId: playlist.id,
            songIdToAdd: chosen.map((song) => song.id),
          })
          .then(() => true),
      )
      if (added) showAddedPill(playlist.name)
    }
    const ids = await subsonic.playlists.idsHere(playlist.id)
    // Only this of them: the window's store freezes what it is given.
    const all = songs.map(({ id, title }) => ({ id, title }))
    const { there, others } = splitByList(all, ids ?? [])
    if (there) ask({ playlist, songs: all, there, others, add })
    else add(all)
  }

  const createMutation = useMutation({
    mutationFn: subsonic.playlists.createWithDetails,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [queryKeys.playlist.all],
      })
    },
  })

  async function createNewPlaylist(name: string, songs: SongToAdd[]) {
    const made = await orTell(
      createMutation
        .mutateAsync({
          name,
          comment: '',
          isPublic: 'false',
          songIdToAdd: songs.map((song) => song.id),
        })
        .then(() => true),
    )
    if (made) showAddedPill(name)
  }

  /** `places`: where these songs stood in the playlist when they were chosen. */
  function removeSongFromPlaylist(
    playlistId: string,
    places: number[],
    songs: ISong[],
  ) {
    const open = queryClient.getQueryData<PlaylistWithEntries>([
      queryKeys.playlist.single,
      playlistId,
    ])
    const shown = (open?.entry ?? []).map((song) => song.id)
    // It has changed since the menu was opened: these are other songs by now.
    if (places.some((place, i) => shown[place] !== songs[i].id)) {
      tellRefusal('remove', 'changed')
      return
    }
    setActionData({ playlistId, places, shown })
    setConfirmDialogState(true)
  }

  function openSongInfo(id: string) {
    setSongId(id)
    setModalOpen(true)
  }

  return {
    play,
    playNext,
    playLast,
    startDownload,
    addToPlaylist,
    createNewPlaylist,
    removeSongFromPlaylist,
    openSongInfo,
  }
}
