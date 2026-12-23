import { httpClientOrThrow } from '@/api/httpClient'
import {
  ArtistInfoResponse,
  ArtistResponse,
  ArtistsResponse,
  ISimilarArtist,
} from '@/types/responses/artist'

/** For the Artists page: throws a ServerError when it can't be loaded. */
async function getAll(signal?: AbortSignal) {
  const data = await httpClientOrThrow<ArtistsResponse>('/getArtists', {
    method: 'GET',
    signal,
  })

  const artistsList: ISimilarArtist[] = []

  // No index at all in an empty library.
  data.artists?.index?.forEach((item) => {
    artistsList.push(...item.artist)
  })

  return artistsList.sort((a, b) => a.name.localeCompare(b.name))
}

async function getOne(id: string) {
  const data = await httpClientOrThrow<ArtistResponse>('/getArtist', {
    method: 'GET',
    query: { id },
  })
  return data.artist
}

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
