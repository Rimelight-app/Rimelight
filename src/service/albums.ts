import { httpClientOrThrow, httpListOrThrow } from '@/api/httpClient'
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

/** A failure is an error, not an empty library (0.7.5). */
async function getAlbumList(
  params: Partial<AlbumListParams> = {},
  signal?: AbortSignal,
) {
  const { count, data } = await httpListOrThrow<AlbumListResponse>(
    '/getAlbumList2',
    { ...listRequest(params), signal },
  )
  return { albumsCount: count, list: data.albumList2?.album ?? [] }
}

async function getOne(id: string) {
  const data = await httpClientOrThrow<GetAlbumResponse>('/getAlbum', {
    method: 'GET',
    query: { id },
  })
  return data.album
}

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
