import { httpClientOrThrow } from '@/api/httpClient'
import {
  CreateParams,
  PlaylistsResponse,
  PlaylistWithEntriesResponse,
  SinglePlaylistResponse,
  UpdateParams,
} from '@/types/responses/playlist'
import { SubsonicResponse } from '@/types/responses/subsonicResponse'

async function getAll() {
  const data = await httpClientOrThrow<PlaylistsResponse>('/getPlaylists', {
    method: 'GET',
  })

  return data.playlists?.playlist ?? []
}

async function getOne(id: string) {
  const data = await httpClientOrThrow<PlaylistWithEntriesResponse>(
    '/getPlaylist',
    {
      method: 'GET',
      query: { id },
    },
  )
  return data.playlist
}

async function remove(id: string) {
  await httpClientOrThrow<SubsonicResponse>('/deletePlaylist', {
    method: 'DELETE',
    query: {
      id,
    },
  })
}

async function create(name: string, songs?: string[]) {
  const query = new URLSearchParams()
  query.append('name', name)

  if (songs) {
    songs.forEach((song) => query.append('songId', song))
  }

  const data = await httpClientOrThrow<SinglePlaylistResponse>(
    `/createPlaylist?${query.toString()}`,
    {
      method: 'GET',
      timeLimit: 'long',
    },
  )

  return data.playlist
}

async function update({
  playlistId,
  name,
  comment,
  songIdToAdd,
  songIndexToRemove,
  isPublic,
}: UpdateParams) {
  const query = new URLSearchParams({
    playlistId,
  })
  if (name !== undefined) query.append('name', name)
  if (comment !== undefined) query.append('comment', comment)
  if (isPublic !== undefined) query.append('public', isPublic)

  if (songIdToAdd) {
    if (typeof songIdToAdd === 'string') {
      query.append('songIdToAdd', songIdToAdd)
    } else {
      songIdToAdd.forEach((songId) => query.append('songIdToAdd', songId))
    }
  }

  if (songIndexToRemove) {
    if (typeof songIndexToRemove === 'string') {
      query.append('songIndexToRemove', songIndexToRemove)
    } else {
      songIndexToRemove.forEach((songIndex) =>
        query.append('songIndexToRemove', songIndex),
      )
    }
  }

  await httpClientOrThrow<SubsonicResponse>(
    `/updatePlaylist?${query.toString()}`,
    {
      method: 'GET',
      timeLimit: 'long',
    },
  )
}

export async function createWithDetails(data: CreateParams) {
  const playlist = await create(data.name)

  if (playlist) {
    await update({
      playlistId: playlist.id,
      comment: data.comment,
      isPublic: data.isPublic,
      songIdToAdd: data.songIdToAdd,
    })
  }
}

export const playlists = {
  getAll,
  getOne,
  remove,
  create,
  createWithDetails,
  update,
}
