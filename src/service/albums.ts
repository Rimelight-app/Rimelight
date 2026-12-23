import { httpClientOrThrow, httpListOrThrow } from '@/api/httpClient'
import { read, stored, unpack } from '@/library'
import {
  AlbumInfoResponse,
  AlbumListResponse,
  AlbumListType,
  Albums,
  GetAlbumResponse,
  SingleAlbum,
} from '@/types/responses/album'

export interface AlbumListParams {
  type: AlbumListType
  size?: number
  offset?: number
  fromYear?: string
  toYear?: string
  genre?: string
}

function listRequest(params: Partial<AlbumListParams>) {
  const {
    type = 'newest',
    size = 30,
    offset = 0,
    fromYear,
    toYear,
    genre,
  } = params

  return {
    method: 'GET',
    query: {
      type,
      size: size.toString(),
      offset: offset.toString(),
      fromYear,
      toYear,
      genre,
    },
  }
}

/** A failure is an error, not an empty library (0.7.5). */
const getAlbumList = (
  params: Partial<AlbumListParams> = {},
  signal?: AbortSignal,
) =>
  stored(
    async () => {
      const { type = 'newest', size = 30, offset = 0, genre } = params
      const found = await read('albums', {
        type,
        size,
        offset,
        genre,
        fromYear: Number(params.fromYear ?? 0),
        toYear: Number(params.toYear ?? 9999),
      })
      return (
        found && {
          albumsCount: found.count,
          list: unpack<Albums[]>(found.list) ?? [],
        }
      )
    },
    async () => {
      const { count, data } = await httpListOrThrow<AlbumListResponse>(
        '/getAlbumList2',
        { ...listRequest(params), signal },
      )
      return { albumsCount: count, list: data.albumList2?.album ?? [] }
    },
  )

const getOne = (id: string) =>
  stored(
    async () => unpack<SingleAlbum>(await read('album', id)),
    async () => {
      const data = await httpClientOrThrow<GetAlbumResponse>('/getAlbum', {
        method: 'GET',
        query: { id },
      })
      return data.album
    },
  )

async function getInfo(id: string) {
  const data = await httpClientOrThrow<AlbumInfoResponse>('/getAlbumInfo2', {
    method: 'GET',
    // The server may ask Last.fm and others first.
    timeLimit: 'long',
    query: {
      id,
    },
  })

  return data.albumInfo
}

export const albums = {
  getAlbumList,
  getOne,
  getInfo,
}
