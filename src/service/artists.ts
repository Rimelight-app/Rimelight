import { httpClientOrThrow } from '@/api/httpClient'
import { read, stored, unpack } from '@/library'
import {
  ArtistInfoResponse,
  ArtistResponse,
  ArtistsResponse,
  IArtist,
  ISimilarArtist,
} from '@/types/responses/artist'

async function askAll(signal?: AbortSignal) {
  const data = await httpClientOrThrow<ArtistsResponse>('/getArtists', {
    method: 'GET',
    signal,
  })
  // No index at all in an empty library.
  return data.artists?.index?.flatMap((item) => item.artist) ?? []
}

/** One comparer for the whole list: `localeCompare` makes one per pair. */
const byName = new Intl.Collator()

/** For the Artists page: throws a ServerError when it can't be loaded. */
async function getAll(signal?: AbortSignal) {
  const artists = await stored(
    async () => unpack<ISimilarArtist[]>(await read('artists')),
    () => askAll(signal),
  )
  return artists.sort((a, b) => byName.compare(a.name, b.name))
}

const getOne = (id: string) =>
  stored(
    async () => unpack<IArtist>(await read('artist', id)),
    async () => {
      const data = await httpClientOrThrow<ArtistResponse>('/getArtist', {
        method: 'GET',
        query: { id },
      })
      return data.artist
    },
  )

async function getInfo(id: string) {
  const data = await httpClientOrThrow<ArtistInfoResponse>('/getArtistInfo', {
    method: 'GET',
    // The server may ask Last.fm and others first.
    timeLimit: 'long',
    query: {
      id,
    },
  })

  return data.artistInfo
}

export const artists = {
  getOne,
  getInfo,
  getAll,
}
