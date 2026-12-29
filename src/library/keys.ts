import type { Query } from '@tanstack/react-query'
import { queryKeys } from '@/utils/queryKeys'
import { isStored } from './store'

/** What the library on this computer answers. */
const FROM_LIBRARY = new Set<unknown>([
  queryKeys.album.all,
  queryKeys.album.single,
  queryKeys.album.moreAlbums,
  queryKeys.album.genreAlbums,
  queryKeys.album.recentlyAdded,
  queryKeys.album.mostPlayed,
  queryKeys.album.recentlyPlayed,
  queryKeys.album.rediscover,
  queryKeys.artist.all,
  queryKeys.artist.single,
  queryKeys.favorites.songs,
  queryKeys.genre.all,
  queryKeys.genre.albums,
  queryKeys.playlist.all,
  queryKeys.playlist.single,
  queryKeys.search,
  queryKeys.searchPage,
  queryKeys.song.all,
  queryKeys.song.count,
  queryKeys.song.info,
  queryKeys.stats,
])

/** Random picks are not one of them: they stay as they are on the page. */
export const isFromLibrary = ({ queryKey }: Pick<Query, 'queryKey'>) =>
  FROM_LIBRARY.has(queryKey[0]) &&
  !(queryKey[0] === queryKeys.album.all && queryKey[1] === 'random')

/**
 * What came from the library stays good until the library says otherwise
 * (libraryChanged); what came from the server, for `ms`.
 */
export const goodFor =
  (ms: number) =>
  // biome-ignore lint/suspicious/noExplicitAny: any query
  (query: Query<any, any, any, any>) =>
    isStored() && isFromLibrary(query) ? Number.POSITIVE_INFINITY : ms
