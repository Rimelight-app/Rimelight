import { useInfiniteQuery } from '@tanstack/react-query'
import { Shuffle } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Actions } from '@/app/components/actions'
import { ShadowHeader } from '@/app/components/album/shadow-header'
import { InfinitySongListFallback } from '@/app/components/fallbacks/song-fallbacks'
import { HeaderTitle } from '@/app/components/header-title'
import { useIsLiquid } from '@/app/components/liquid/use-glass'
import {
  editPageSearch,
  LoadProblem,
  NothingHere,
} from '@/app/components/load-problem'
import { ClearFilterButton } from '@/app/components/search/clear-filter-button'
import { ExpandableSearchInput } from '@/app/components/search/expandable-input'
import { Button } from '@/app/components/ui/button'
import { DataTableList } from '@/app/components/ui/data-table-list'
import { useTotalSongs } from '@/app/hooks/use-total-songs'
import { songsColumns } from '@/app/tables/songs-columns'
import { getArtistAllSongs, songsSearch } from '@/queries/songs'
import { shuffleLibrary } from '@/service/library-shuffle'
import { usePlayerActions } from '@/store/player.store'
import { ColumnFilter } from '@/types/columnFilter'
import { AlbumsFilters, AlbumsSearchParams } from '@/utils/albumsFilter'
import { retryPageLoad } from '@/utils/pageLoad'
import { queryKeys } from '@/utils/queryKeys'
import { SearchParamsHandler } from '@/utils/searchParamsHandler'

const DEFAULT_OFFSET = 100
const COLUMNS_TO_SHOW: ColumnFilter[] = [
  'index',
  'title',
  'album',
  'duration',
  'playCount',
  'played',
  'contentType',
  'select',
]

export default function SongList() {
  // Liquid Glass (0.7.0): the list scrolls with the page.
  const liquid = useIsLiquid()
  const { t, i18n } = useTranslation()
  const { setSongList } = usePlayerActions()
  const [shuffling, setShuffling] = useState(false)
  const [searchParams] = useSearchParams()
  const { getSearchParam } = new SearchParamsHandler(searchParams)
  // Columns hold translated headers: rebuilt for a new language only
  // (0.7.4: every render, scrolling included, built them again).
  // biome-ignore lint/correctness/useExhaustiveDependencies: the headers read the current language
  const columns = useMemo(() => songsColumns(), [i18n.language])

  const filter = getSearchParam<string>(AlbumsSearchParams.MainFilter, '')
  const query = getSearchParam<string>(AlbumsSearchParams.Query, '')
  const artistId = getSearchParam<string>(AlbumsSearchParams.ArtistId, '')
  const artistName = getSearchParam<string>(AlbumsSearchParams.ArtistName, '')

  const searchFilterIsSet = filter === AlbumsFilters.Search && query !== ''
  const filterByArtist = artistId !== '' && artistName !== ''
  const hasSomeFilter = searchFilterIsSet || filterByArtist

  async function fetchSongs({
    pageParam = 0,
    signal,
  }: {
    pageParam?: number
    signal?: AbortSignal
  }) {
    if (filterByArtist) {
      return getArtistAllSongs(artistId)
    }

    return songsSearch(
      {
        query: searchFilterIsSet ? query : '',
        songCount: DEFAULT_OFFSET,
        songOffset: pageParam,
      },
      signal,
    )
  }

  const {
    data,
    error,
    isLoading,
    isFetching,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    hasNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: [queryKeys.song.all, filter, query, artistId],
    initialPageParam: 0,
    queryFn: fetchSongs,
    getNextPageParam: (lastPage) => lastPage.nextOffset,
    retry: retryPageLoad,
  })

  const { data: songCountData, isLoading: songCountIsLoading } = useTotalSongs()

  // Flattened once per loaded page set, not on every render (0.7.4).
  const pages = data?.pages
  const songlist = useMemo(
    () => pages?.flatMap((page) => page.songs) ?? [],
    [pages],
  )
  const handlePlaySong = useCallback(
    (index: number) => {
      setSongList(songlist, index, false, {
        type: 'songs',
        id: 'songs',
        name: t('sidebar.songs'),
      })
    },
    [songlist, setSongList, t],
  )

  if (isLoading && !isFetchingNextPage) {
    return <InfinitySongListFallback />
  }
  if (!data && !error) return null

  const songCount = (hasSomeFilter ? songlist.length : songCountData) ?? 0

  const columnsToShow: ColumnFilter[] = COLUMNS_TO_SHOW

  const title = filterByArtist
    ? t('songs.list.byArtist', { artist: artistName })
    : t('sidebar.songs')

  return (
    <div className={liquid ? 'w-full' : 'w-full h-content'}>
      <ShadowHeader
        showGlassEffect={false}
        fixed={false}
        className="relative w-full justify-between items-center"
      >
        <HeaderTitle
          title={title}
          count={songCount}
          loading={songCountIsLoading}
        />

        <div className="flex gap-2 flex-1 justify-end items-center">
          {!hasSomeFilter && (
            <Actions.Button
              tooltip={t('rimelight.shuffleLibrary.label')}
              aria-label={t('rimelight.shuffleLibrary.label')}
              disabled={shuffling}
              data-testid="shuffle-library"
              onClick={async () => {
                setShuffling(true)
                await shuffleLibrary()
                setShuffling(false)
              }}
            >
              <Shuffle className="size-[18px]" strokeWidth={1.75} />
            </Actions.Button>
          )}
          {filterByArtist && <ClearFilterButton />}
          <ExpandableSearchInput
            placeholder={t('songs.list.search.placeholder')}
          />
        </div>
      </ShadowHeader>

      <div
        className={
          liquid ? 'w-full' : 'w-full h-[calc(100%-80px)] overflow-auto'
        }
      >
        {!data ? (
          <LoadProblem
            className="py-24"
            title={t('rimelight.songs.failed')}
            error={error}
            busy={isFetching}
            onRetry={() => refetch()}
          />
        ) : searchFilterIsSet && !songlist.length ? (
          <NothingHere title={t('rimelight.search.none', { query })}>
            <Button size="sm" className="rounded-full" onClick={editPageSearch}>
              {t('rimelight.albums.editSearch')}
            </Button>
          </NothingHere>
        ) : (
          <DataTableList
            columns={columns}
            data={songlist}
            handlePlaySong={(row) => handlePlaySong(row.index)}
            columnFilter={columnsToShow}
            fetchNextPage={fetchNextPage}
            // After a failure the list asks (Retry), not every scroll.
            hasNextPage={hasNextPage && !isFetchNextPageError}
            viewKey="songs"
            footer={
              isFetchNextPageError ? (
                <LoadProblem
                  className="py-5"
                  title={t('rimelight.songs.moreFailed')}
                  error={error}
                  busy={isFetchingNextPage}
                  onRetry={() => fetchNextPage()}
                />
              ) : undefined
            }
          />
        )}
      </div>
    </div>
  )
}
