import { useQuery } from '@tanstack/react-query'
import { memo, useMemo } from 'react'
import { ShadowHeader } from '@/app/components/album/shadow-header'
import { ArtistGridCard } from '@/app/components/artist/artist-grid-card'
import { ArtistsFallback } from '@/app/components/fallbacks/artists.tsx'
import { GridViewWrapper } from '@/app/components/grid-view-wrapper'
import { HeaderTitle } from '@/app/components/header-title'
import { Table } from '@/app/components/list/table'
import ListWrapper from '@/app/components/list-wrapper'
import { LoadProblem } from '@/app/components/load-problem'
import { MainViewTypeSelector } from '@/app/components/main-grid'
import { useLookAt } from '@/app/hooks/use-look-at'
import { useSongList } from '@/app/hooks/use-song-list'
import { artistsColumns } from '@/app/tables/artists-columns'
import { useTranslation } from '@/i18n'
import { subsonic } from '@/service/subsonic'
import { useAppArtistsViewType, useAppStore } from '@/store/app.store'
import { usePlayerActions } from '@/store/player.store'
import { ISimilarArtist } from '@/types/responses/artist'
import { queryKeys } from '@/utils/queryKeys'

const MemoShadowHeader = memo(ShadowHeader)
const MemoHeaderTitle = memo(HeaderTitle)
const MemoViewTypeSelector = memo(MainViewTypeSelector)
const MemoListWrapper = memo(ListWrapper)

export default function ArtistsList() {
  const { t } = useTranslation()
  const { getArtistAllSongs } = useSongList()
  const { setSongList } = usePlayerActions()
  const {
    artistsPageViewType,
    setArtistsPageViewType,
    isTableView,
    isGridView,
  } = useAppArtistsViewType()

  const hideFavorites = useAppStore((s) => s.pages.hideFavoritesSection)
  const columns = useMemo(
    () => artistsColumns({ hideFavorites }),
    [hideFavorites],
  )

  useLookAt('artists')
  const {
    data: artists,
    error,
    isFetching,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: [queryKeys.artist.all],
    queryFn: ({ signal }) => subsonic.artists.getAll(signal),
  })

  async function handlePlayArtistRadio(artist: ISimilarArtist) {
    const songList = await getArtistAllSongs(artist.name)

    if (songList)
      setSongList(songList, 0, false, {
        id: artist.id,
        name: artist.name,
        type: 'artist',
      })
  }

  if (isLoading) return <ArtistsFallback />
  if (!artists)
    return error ? (
      <LoadProblem
        className="py-32"
        title={t('rimelight.artists.failed')}
        error={error}
        busy={isFetching}
        onRetry={() => refetch()}
      />
    ) : null

  return (
    <div className="w-full h-full">
      <MemoShadowHeader className="flex justify-between">
        <MemoHeaderTitle title={t('sidebar.artists')} count={artists.length} />

        <MemoViewTypeSelector
          viewType={artistsPageViewType}
          setViewType={setArtistsPageViewType}
        />
      </MemoShadowHeader>

      {isTableView && (
        <MemoListWrapper>
          <Table
            kind="artist"
            columns={columns}
            data={artists}
            paged
            searchIn="name"
            onPlay={(_, artist) => handlePlayArtistRadio(artist)}
            selectable={false}
          />
        </MemoListWrapper>
      )}

      {isGridView && (
        <MemoListWrapper className="px-0">
          <GridViewWrapper
            list={artists}
            data-testid="artists-grid"
            type="artists"
          >
            {(artist) => <ArtistGridCard artist={artist} />}
          </GridViewWrapper>
        </MemoListWrapper>
      )}
    </div>
  )
}
