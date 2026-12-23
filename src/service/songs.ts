import { httpClientOrThrow } from '@/api/httpClient'
import { read, stored, unpack } from '@/library'
import {
  FavoritesResponse,
  GetSongResponse,
  ISong,
  RandomSongsResponse,
  TopSongsResponse,
} from '@/types/responses/song'
import { library } from './library'

interface GetRandomSongsParams {
  size?: number
  genre?: string
  fromYear?: number
  toYear?: number
}

const getRandomSongs = ({
  size = 10,
  genre,
  fromYear,
  toYear,
}: GetRandomSongsParams) =>
  stored(
    async () =>
      unpack<ISong[]>(
        await read('randomSongs', { size, genre, fromYear, toYear }),
      ),
    async () => {
      const data = await httpClientOrThrow<RandomSongsResponse>(
        '/getRandomSongs',
        {
          method: 'GET',
          query: {
            size: size.toString(),
            genre,
            fromYear: fromYear?.toString(),
            toYear: toYear?.toString(),
          },
        },
      )
      return data.randomSongs?.song ?? []
    },
  )

const getFavoriteSongs = () =>
  stored(
    async () => {
      const found = await read('starred')
      return found && { song: unpack<ISong[]>(found.song) ?? [] }
    },
    async () => {
      const data = await httpClientOrThrow<FavoritesResponse>('/getStarred2', {
        method: 'GET',
      })
      return data.starred2
    },
  )

async function getTopSongs(artistName: string) {
  const data = await httpClientOrThrow<TopSongsResponse>('/getTopSongs', {
    method: 'GET',
    query: {
      artist: artistName,
    },
  })

  return data.topSongs?.song
}

/**
 * How many songs there are: one request where nothing is stored yet (up to
 * 0.7.5 it was looked for with about twenty).
 */
const getCount = () =>
  stored(
    () => read('songCount'),
    async () => Number((await library.getScanStatus()).count),
  )

const getSong = (id: string) =>
  stored(
    async () => unpack<ISong>(await read('song', id)),
    async () => {
      const data = await httpClientOrThrow<GetSongResponse>('/getSong', {
        method: 'GET',
        query: { id },
      })
      return data.song
    },
  )

export const songs = {
  getCount,
  getFavoriteSongs,
  getRandomSongs,
  getTopSongs,
  getSong,
}
