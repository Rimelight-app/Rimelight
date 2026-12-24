import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import ImageHeader from '@/app/components/album/image-header'
import { PlaylistFallback } from '@/app/components/fallbacks/playlist-fallbacks'
import { BadgesData } from '@/app/components/header-info'
import { Table } from '@/app/components/list/table'
import ListWrapper from '@/app/components/list-wrapper'
import { PlaylistButtons } from '@/app/components/playlist/buttons'
import { RemoveSongFromPlaylistDialog } from '@/app/components/playlist/remove-song-dialog'
import { PlaylistStickyHeader } from '@/app/components/playlist/sticky-header'
import { useLookAt } from '@/app/hooks/use-look-at'
import ErrorPage, { PageLoadError } from '@/app/pages/error-page'
import { songColumns } from '@/app/tables/songs-columns'
import { useTranslation } from '@/i18n'
import { subsonic } from '@/service/subsonic'
import { usePlayerActions } from '@/store/player.store'
import type { ISong } from '@/types/responses/song'
import { convertSecondsToHumanRead } from '@/utils/convertSecondsToTime'
import { queryKeys } from '@/utils/queryKeys'

const COLUMNS = ['index', 'title', 'album', 'duration', 'select']
const NO_SONGS: ISong[] = []

export default function Playlist() {
  const { playlistId } = useParams() as { playlistId: string }
  const { t } = useTranslation()
  const { setSongList } = usePlayerActions()
  const [searchActive, setSearchActive] = useState(false)

  useLookAt('playlist', playlistId)
  const {
    data: playlist,
    isLoading,
    error,
    refetch,
  } = useQuery({
    queryKey: [queryKeys.playlist.single, playlistId],
    queryFn: () => subsonic.playlists.getOne(playlistId),
  })

  // Only while there is nothing to show yet: a background refetch keeps the
  // table (and its scroll position) instead of swapping in the skeleton.
  if (isLoading) return <PlaylistFallback />
  if (error && !playlist) {
    return <PageLoadError error={error} onRetry={() => refetch()} />
  }
  if (!playlist) return <ErrorPage status={404} statusText="Not Found" />

  const hasSongs = playlist.songCount > 0
  const duration = convertSecondsToHumanRead(playlist.duration)

  const songCount = hasSongs
    ? t('playlist.songCount', { count: playlist.songCount })
    : null
  const playlistDuration = hasSongs
    ? t('playlist.duration', { duration })
    : null

  const badges: BadgesData = [
    { content: songCount, type: 'text' },
    {
      content: playlistDuration,
      type: 'text',
    },
  ]

  const coverArt = playlist.songCount > 0 ? playlist.coverArt : undefined

  return (
    <div className="w-full relative" key={playlist.id}>
      <PlaylistStickyHeader playlist={playlist} />

      <ImageHeader
        type={t('playlist.headline')}
        title={playlist.name}
        subtitle={playlist.comment}
        coverArtId={coverArt}
        coverArtType="album"
        coverArtSize="700"
        coverArtAlt={playlist.name}
        badges={badges}
        isPlaylist={true}
      />

      <ListWrapper>
        <PlaylistButtons
          playlist={playlist}
          searchActive={searchActive}
          onToggleSearch={() => setSearchActive((v) => !v)}
        />

        <Table
          columns={songColumns}
          show={COLUMNS}
          data={playlist.entry ?? NO_SONGS}
          onPlay={(place) => {
            setSongList(playlist.entry, place, false, {
              id: playlist.id,
              name: playlist.name,
              type: 'playlist',
            })
          }}
          searchIn={searchActive ? 'title' : undefined}
          emptyText={t('playlist.noSongList')}
        />

        <RemoveSongFromPlaylistDialog />
      </ListWrapper>
    </div>
  )
}
