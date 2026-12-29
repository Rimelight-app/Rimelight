import { httpClientOrThrow } from '@/api/httpClient'
import { playlistsChanged, read, stored, unpack } from '@/library'
import {
  CreateParams,
  Playlist,
  PlaylistsResponse,
  PlaylistWithEntries,
  PlaylistWithEntriesResponse,
  SinglePlaylistResponse,
  UpdateParams,
} from '@/types/responses/playlist'
import { ISong } from '@/types/responses/song'
import { SubsonicResponse } from '@/types/responses/subsonicResponse'
import { createOrders } from './playlist-order-rules'

/** New orders on their way to the server (playlist-order.ts). */
export const orders = createOrders()

const getAll = () =>
  stored(
    async () => unpack<Playlist[]>(await read('playlists')),
    async () => {
      const data = await httpClientOrThrow<PlaylistsResponse>('/getPlaylists', {
        method: 'GET',
      })
      return data.playlists?.playlist ?? []
    },
    'playlists',
  )

/**
 * The songs go in the body: hundreds of them in the address are too long for
 * many servers in front of Navidrome (nginx stops at 8 kB).
 */
export const post = (query: URLSearchParams) => ({
  method: 'POST',
  body: query,
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  timeLimit: 'long' as const,
})

const pause = () => new Promise((r) => setTimeout(r, 0))

const readOne = (id: string) =>
  stored(
    async () => {
      const found = await read('playlist', id)
      if (!found) return null
      const playlist = unpack<PlaylistWithEntries>(found.head)
      const entry: ISong[] = []
      for (const songs of found.songs) {
        for (const song of unpack<ISong[]>(songs) ?? []) entry.push(song)
        // A very long one is unpacked in steps: the window stays free.
        await pause()
      }
      return playlist && { ...playlist, entry }
    },
    async () => {
      const data = await httpClientOrThrow<PlaylistWithEntriesResponse>(
        '/getPlaylist',
        { method: 'GET', query: { id } },
      )
      return data.playlist
    },
    'playlists',
  )

async function getOne(id: string): Promise<PlaylistWithEntries> {
  const saves = orders.saves(id)
  const playlist = await readOne(id)
  // A new order was written while the old one was being read.
  if (saves !== orders.saves(id)) return getOne(id)
  return playlist.entry
    ? { ...playlist, entry: orders.arrange(id, playlist.entry) }
    : playlist
}

/**
 * Which songs are in it, from the copy on this computer; null without one.
 * No request: whoever asks has just looked whether the copy is up to date.
 */
const idsHere = (id: string) =>
  stored<string[] | null>(
    () => read('playlistIds', id),
    async () => null,
    'playlists',
  )

async function remove(id: string) {
  await orders.inTurn(id, () =>
    httpClientOrThrow<SubsonicResponse>('/deletePlaylist', {
      method: 'DELETE',
      query: { id },
    }),
  )
  await playlistsChanged(id)
}

async function make(name: string, songs?: string[]) {
  const query = new URLSearchParams()
  query.append('name', name)

  if (songs) {
    songs.forEach((song) => query.append('songId', song))
  }

  const data = await httpClientOrThrow<SinglePlaylistResponse>(
    '/createPlaylist',
    post(query),
  )

  return data.playlist
}

async function create(name: string, songs?: string[]) {
  const playlist = await make(name, songs)
  await playlistsChanged()
  return playlist
}

async function update(params: UpdateParams) {
  await orders.inTurn(params.playlistId, () => change(params))
  await playlistsChanged()
}

/** Without waiting for its turn, and without telling the library. */
export async function change({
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

  await httpClientOrThrow<SubsonicResponse>('/updatePlaylist', post(query))
}

export async function createWithDetails(data: CreateParams) {
  const playlist = await make(data.name)

  if (playlist) {
    await change({
      playlistId: playlist.id,
      comment: data.comment,
      isPublic: data.isPublic,
      songIdToAdd: data.songIdToAdd,
    })
  }
  await playlistsChanged()
}

export const playlists = {
  getAll,
  getOne,
  idsHere,
  remove,
  create,
  createWithDetails,
  update,
}
