import { useInfiniteQuery } from '@tanstack/react-query'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { goodFor } from '@/library/keys'
import {
  albumSearch,
  getAlbumList,
  getArtistDiscography,
} from '@/queries/albums'
import { AlbumListType } from '@/types/responses/album'
import {
  AlbumsFilters,
  AlbumsSearchParams,
  YearFilter,
  YearSortOptions,
} from '@/utils/albumsFilter'
import { queryKeys } from '@/utils/queryKeys'
import { SearchParamsHandler } from '@/utils/searchParamsHandler'

export function useAlbumsListModel() {
  const [searchParams] = useSearchParams()
  const { getSearchParam } = new SearchParamsHandler(searchParams)
  const defaultOffset = 128
  const oldestYear = '0001'
  const currentYear = new Date().getFullYear().toString()

  const currentFilter = getSearchParam<AlbumListType>(
    AlbumsSearchParams.MainFilter,
    AlbumsFilters.RecentlyAdded,
  )
  const yearFilter = getSearchParam<YearFilter>(
    AlbumsSearchParams.YearFilter,
    YearSortOptions.Oldest,
  )
  const genre = getSearchParam<string>(AlbumsSearchParams.Genre, '')
  const artistId = getSearchParam<string>(AlbumsSearchParams.ArtistId, '')
  const query = getSearchParam<string>(AlbumsSearchParams.Query, '')

  function getYearRange() {
    if (yearFilter === YearSortOptions.Oldest) {
      return [oldestYear, currentYear]
    } else {
      return [currentYear, oldestYear]
    }
  }

  const [fromYear, toYear] = getYearRange()

  const fetchAlbums = async ({
    pageParam = 0,
    signal,
  }: {
    pageParam?: number
    signal?: AbortSignal
  }) => {
    if (artistId !== '') {
      return getArtistDiscography(artistId)
    }

    if (currentFilter === AlbumsFilters.Search && query !== '') {
      return albumSearch(
        {
          query,
          count: defaultOffset,
          offset: pageParam,
        },
        signal,
      )
    }

    return getAlbumList(
      {
        type: currentFilter,
        size: defaultOffset,
        offset: pageParam,
        fromYear,
        toYear,
        genre,
      },
      signal,
    )
  }

  function enableMainQuery() {
    if (currentFilter === AlbumsFilters.ByGenre && genre === '') return false

    return true
  }

  const {
    data,
    error,
    fetchNextPage,
    hasNextPage,
    isFetching,
    isFetchNextPageError,
    isLoading,
    refetch,
  } = useInfiniteQuery({
    // The artist is part of what is fetched, so it is part of the key
    // (0.7.4): two artists' discographies no longer share a cache entry.
    queryKey: [
      queryKeys.album.all,
      currentFilter,
      yearFilter,
      genre,
      query,
      artistId,
    ],
    queryFn: fetchAlbums,
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextOffset,
    enabled: enableMainQuery(),
    // Coming back to Albums doesn't refetch every loaded page: albums added
    // on the server show up within 5 minutes (or after a restart).
    staleTime: goodFor(5 * 60 * 1000),
  })

  // The same array while nothing was loaded: the grid keeps its cards.
  const pages = data?.pages
  const albums = useMemo(
    () => pages?.flatMap((page) => page.albums) ?? [],
    [pages],
  )
  const albumsCount = pages?.at(-1)?.albumsCount ?? 0

  const isEmpty = albums.length === 0 || !data

  // Why the page has nothing: the whole library, a search or a filter.
  const why =
    currentFilter === AlbumsFilters.Search && query !== ''
      ? ('search' as const)
      : artistId !== '' ||
          currentFilter === AlbumsFilters.Starred ||
          currentFilter === AlbumsFilters.ByGenre ||
          currentFilter === AlbumsFilters.ByYear ||
          currentFilter === AlbumsFilters.MostPlayed ||
          currentFilter === AlbumsFilters.RecentlyPlayed
        ? ('filter' as const)
        : ('library' as const)

  return {
    isLoading,
    isFetching,
    error,
    retry: isFetchNextPageError ? fetchNextPage : refetch,
    moreFailed: isFetchNextPageError,
    // After a failure the page asks (Retry), not every scroll.
    more:
      hasNextPage && !isFetchNextPageError
        ? () => fetchNextPage({ cancelRefetch: false })
        : undefined,
    why,
    query,
    isEmpty,
    albums,
    albumsCount,
  }
}
