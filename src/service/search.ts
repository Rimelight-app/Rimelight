import { httpClient, httpClientOrThrow } from '@/api/httpClient'
import { isUsingLocalLibrary } from '@/service/local-library'
import { ISearchResponse } from '@/types/responses/search'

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
}: Search) {
  // Everything: Navidrome wants two quotation marks, the server for the music
  // on this computer nothing.
  const searchAllQuery = isUsingLocalLibrary() ? '' : '""'

  return {
    method: 'GET',
    signal,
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

type Search = SearchQueryOptions & { signal?: AbortSignal }

async function get(options: Search) {
  const response = await httpClient<ISearchResponse>(
    '/search3',
    searchRequest(options),
  )

  return response?.data.searchResult3
}

/** For the pages that show the results: a failure is an error, not "nothing
 * found" (0.7.5). */
async function getOrThrow(options: Search) {
  const data = await httpClientOrThrow<ISearchResponse>(
    '/search3',
    searchRequest(options),
  )
  return data.searchResult3 ?? {}
}

export const search = {
  get,
  getOrThrow,
}
