import { httpClientOrThrow } from '@/api/httpClient'
import { read, stored, unpack } from '@/library'
import { Genre, GenresResponse } from '@/types/responses/genre'
import { ISong, SongsByGenreResponse } from '@/types/responses/song'

const get = () =>
  stored(
    async () => unpack<Genre[]>(await read('genres')),
    async () => {
      const data = await httpClientOrThrow<GenresResponse>('/getGenres', {
        method: 'GET',
      })
      return data.genres?.genre ?? []
    },
  )

interface GetSongsByGenreParams {
  genre: string
  count?: number
  offset?: number
}

const getSongsByGenre = ({
  genre,
  count = 500,
  offset = 0,
}: GetSongsByGenreParams) =>
  stored(
    async () =>
      unpack<ISong[]>(await read('songsByGenre', genre, count, offset)),
    async () => {
      const data = await httpClientOrThrow<SongsByGenreResponse>(
        '/getSongsByGenre',
        {
          method: 'GET',
          query: {
            genre,
            count: count.toString(),
            offset: offset.toString(),
          },
        },
      )
      return data.songsByGenre?.song ?? []
    },
  )

export const genres = {
  get,
  getSongsByGenre,
}
