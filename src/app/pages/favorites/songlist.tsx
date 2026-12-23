import { ShadowHeader } from '@/app/components/album/shadow-header'
import { InfinitySongListFallback } from '@/app/components/fallbacks/song-fallbacks'
import { HeaderTitle } from '@/app/components/header-title'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import { LoadProblem } from '@/app/components/load-problem'
import { DataTableList } from '@/app/components/ui/data-table-list'
import { useFavoriteSongs } from '@/app/hooks/use-favorite-songs'
import { songsColumns } from '@/app/tables/songs-columns'
import { useTranslation } from '@/i18n'
import { usePlayerActions } from '@/store/player.store'
import { ColumnFilter } from '@/types/columnFilter'

export default function SongList() {
  // Liquid Glass (0.7.0): the list scrolls with the page.
  const liquid = useIsLiquid()
  const { t } = useTranslation()
  const columns = songsColumns()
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

  const columnsToShow: ColumnFilter[] = [
    'index',
    'title',
    'album',
    'duration',
    'playCount',
    'played',
    'contentType',
    'select',
  ]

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
          liquid ? 'w-full' : 'w-full h-[calc(100%-80px)] overflow-auto'
        }
      >
        <DataTableList
          viewKey="favorites"
          columns={columns}
          data={songlist}
          handlePlaySong={(row) => handlePlaySong(row.index)}
          columnFilter={columnsToShow}
          noRowsMessage={t('favorites.noSongList')}
        />
      </div>
    </div>
  )
}
