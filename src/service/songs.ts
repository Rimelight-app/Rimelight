import { httpClientOrThrow } from '@/api/httpClient'
import {
  FavoritesResponse,
  GetSongResponse,
  RandomSongsResponse,
  TopSongsResponse,
} from '@/types/responses/song'
import { search } from './search'

interface GetRandomSongsParams {
  size?: number
  genre?: string
  fromYear?: number
  toYear?: number
}

async function getRandomSongs({
  size,
  genre,
  fromYear,
  toYear,
}: GetRandomSongsParams) {
  const data = await httpClientOrThrow<RandomSongsResponse>('/getRandomSongs', {
    method: 'GET',
    query: {
      size: size?.toString(),
      genre,
      fromYear: fromYear?.toString(),
      toYear: toYear?.toString(),
    },
  })

  return data.randomSongs?.song ?? []
}

async function getFavoriteSongs() {
  const data = await httpClientOrThrow<FavoritesResponse>('/getStarred2', {
    method: 'GET',
  })

  return data.starred2
}

async function getTopSongs(artistName: string) {
  const data = await httpClientOrThrow<TopSongsResponse>('/getTopSongs', {
    method: 'GET',
    query: {
      artist: artistName,
    },
  })

  return data.topSongs?.song
}

async function getAllSongs(songCount: number) {
  const response = await search.get({
    query: '',
    albumCount: 0,
    artistCount: 0,
    songCount,
    songOffset: 0,
  })

  return response?.song ?? []
}

async function getSong(id: string) {
  const data = await httpClientOrThrow<GetSongResponse>('/getSong', {
    method: 'GET',
    query: {
      id,
    },
  })

  return data.song
}

export const songs = {
  getAllSongs,
  getFavoriteSongs,
  getRandomSongs,
  getTopSongs,
  getSong,
}
