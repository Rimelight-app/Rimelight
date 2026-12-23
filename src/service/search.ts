import { type FetchOptions, httpClientOrThrow } from '@/api/httpClient'
import { read, stored, unpack } from '@/library'
import { isUsingLocalLibrary } from '@/service/local-library'
import { Search as Found, ISearchResponse } from '@/types/responses/search'

export interface SearchQueryOptions {
  query?: string
  artistCount?: number
  artistOffset?: number
  albumCount?: number
  albumOffset?: number
  songCount?: number
  songOffset?: number
}

function searchRequest({
  query = '',
  artistCount = 20,
  artistOffset = 0,
  albumCount = 20,
  albumOffset = 0,
  songCount = 20,
  songOffset = 0,
  signal,
  timeLimit,
}: Search) {
  // Everything: Navidrome wants two quotation marks, the server for the music
  // on this computer nothing.
  const searchAllQuery = isUsingLocalLibrary() ? '' : '""'

  return {
    method: 'GET',
    signal,
    timeLimit,
    query: {
      query: query || searchAllQuery,
      artistCount: artistCount.toString(),
      artistOffset: artistOffset.toString(),
      albumCount: albumCount.toString(),
      albumOffset: albumOffset.toString(),
      songCount: songCount.toString(),
      songOffset: songOffset.toString(),
    },
  }
}

type Search = SearchQueryOptions & Pick<FetchOptions, 'signal' | 'timeLimit'>

/**
 * The library on this computer finds the same as Navidrome, in the same order
 * (electron/main/core/library/search-text.ts); without a word it gives all
 * songs. A failure is an error, not "nothing found" (0.7.5).
 */
const get = (options: Search) =>
  stored(
    async (): Promise<Found | null> => {
      const { query = '', songCount = 20, songOffset = 0 } = options
      if (!query)
        return options.albumCount === 0 && options.artistCount === 0
          ? { song: unpack(await read('songs', songCount, songOffset)) ?? [] }
          : null
      const found = await read('search', {
        query,
        artistCount: options.artistCount ?? 20,
        artistOffset: options.artistOffset ?? 0,
        albumCount: options.albumCount ?? 20,
        albumOffset: options.albumOffset ?? 0,
        songCount,
        songOffset,
      })
      return (
        found && {
          artist: unpack(found.artist) ?? [],
          album: unpack(found.album) ?? [],
          song: unpack(found.song) ?? [],
        }
      )
    },
    async () => {
      const data = await httpClientOrThrow<ISearchResponse>(
        '/search3',
        searchRequest(options),
      )
      return data.searchResult3 ?? {}
    },
  )

export const search = {
  get,
}
