import {
  httpClient,
  httpClientOrThrow,
  httpListOrThrow,
} from '@/api/httpClient'
import {
  AlbumInfoResponse,
  AlbumListResponse,
  AlbumListType,
  GetAlbumResponse,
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

async function getAlbumList(params: Partial<AlbumListParams> = {}) {
  const response = await httpClient<AlbumListResponse>(
    '/getAlbumList2',
    listRequest(params),
  )

  return {
    albumsCount: response?.count,
    list: response?.data.albumList2.album,
  }
}

/** For the Albums page: a failure is an error, not an empty library (0.7.5). */
async function getAlbumListOrThrow(
  params: Partial<AlbumListParams>,
  signal?: AbortSignal,
) {
  const { count, data } = await httpListOrThrow<AlbumListResponse>(
    '/getAlbumList2',
    { ...listRequest(params), signal },
  )
  return { albumsCount: count, list: data.albumList2?.album }
}

/** For the album page: throws a ServerError when it can't be loaded. */
async function getOneOrThrow(id: string) {
  const data = await httpClientOrThrow<GetAlbumResponse>('/getAlbum', {
    method: 'GET',
    query: { id },
  })
  return data.album
}

async function getOne(id: string) {
  const response = await httpClient<GetAlbumResponse>('/getAlbum', {
    method: 'GET',
    query: {
      id,
    },
  })

  return response?.data.album
}

async function getInfo(id: string) {
  const response = await httpClient<AlbumInfoResponse>('/getAlbumInfo2', {
    method: 'GET',
    query: {
      id,
    },
  })

  return response?.data.albumInfo
}

export const albums = {
  getAlbumList,
  getAlbumListOrThrow,
  getOne,
  getOneOrThrow,
  getInfo,
}
