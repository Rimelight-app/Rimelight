import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { ShadowHeader } from '@/app/components/album/shadow-header'
import { InfinitySongListFallback } from '@/app/components/fallbacks/song-fallbacks'
import { HeaderTitle } from '@/app/components/header-title'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { Table } from '@/app/components/list/table'
import { LoadProblem } from '@/app/components/load-problem'
import { useFavoriteSongs } from '@/app/hooks/use-favorite-songs'
import { LIBRARY_COLUMNS, songColumns } from '@/app/tables/songs-columns'
import { useTranslation } from '@/i18n'
import { useLikesStore } from '@/store/likes.store'
import { usePlayerActions } from '@/store/player.store'
import { queryKeys } from '@/utils/queryKeys'

/** A like changed, here or in a player: the list has another song now. */
function useFollowLikes() {
  const queryClient = useQueryClient()
  useEffect(
    () =>
      useLikesStore.subscribe(() => {
        queryClient.invalidateQueries({ queryKey: [queryKeys.favorites.songs] })
      }),
    [queryClient],
  )
}

export default function SongList() {
  useFollowLikes()
  // Liquid Glass (0.7.0): the list scrolls with the page.
  const liquid = useIsLiquid()
  const { t } = useTranslation()
  const { setSongList } = usePlayerActions()

  const { data, error, isFetching, isLoading, refetch } = useFavoriteSongs()

  if (isLoading) {
    return <InfinitySongListFallback />
  }
  if (!data)
    return error ? (
      <LoadProblem
        className="py-32"
        title={t('rimelight.pageFailed.favorites')}
        error={error}
        busy={isFetching}
        onRetry={() => refetch()}
      />
    ) : null

  const songlist = data.songs
  const songCount = data.songs.length

  function handlePlaySong(index: number) {
    if (songlist) {
      setSongList(songlist, index, false, {
        type: 'favourite',
        id: 'favourite',
        name: t('sidebar.favorites'),
      })
    }
  }

  const title = t('sidebar.favorites')

  return (
    <div className={liquid ? 'w-full' : 'w-full h-content'}>
      <ShadowHeader
        showGlassEffect={false}
        fixed={false}
        className="relative w-full justify-between items-center"
      >
        <HeaderTitle title={title} count={songCount} loading={isLoading} />
      </ShadowHeader>

      <div
        className={
          liquid ? 'w-full' : 'cp-cuts w-full h-[calc(100%-80px)] overflow-auto'
        }
      >
        <Table
          look="library"
          viewKey="favorites"
          columns={songColumns}
          show={LIBRARY_COLUMNS}
          data={songlist}
          onPlay={handlePlaySong}
          emptyText={t('favorites.noSongList')}
        />
      </div>
    </div>
  )
}
