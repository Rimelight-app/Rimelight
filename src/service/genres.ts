import { httpClientOrThrow } from '@/api/httpClient'
import { GenresResponse } from '@/types/responses/genre'
import { SongsByGenreResponse } from '@/types/responses/song'

async function get() {
  const data = await httpClientOrThrow<GenresResponse>('/getGenres', {
    method: 'GET',
  })

  return data.genres?.genre ?? []
}

interface GetSongsByGenreParams {
  genre: string
  count?: number
  offset?: number
}

async function getSongsByGenre({
  genre,
  count = 500,
  offset = 0,
}: GetSongsByGenreParams) {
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
}

export const genres = {
  get,
  getSongsByGenre,
}
