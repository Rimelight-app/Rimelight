import { useQuery } from '@tanstack/react-query'
import { subsonic } from '@/service/subsonic'
import { convertMinutesToMs } from '@/utils/convertSecondsToTime'
import dateTime from '@/utils/dateTime'
import { queryKeys } from '@/utils/queryKeys'
import { useLookAt } from './use-look-at'

export const useGetRandomSongs = () => {
  return useQuery({
    queryKey: [queryKeys.song.random],
    queryFn: () => subsonic.songs.getRandomSongs({ size: 10 }),
  })
}

export const useGetRecentlyAdded = () => {
  return useQuery({
    queryKey: [queryKeys.album.recentlyAdded],
    queryFn: () =>
      subsonic.albums.getAlbumList({
        size: 16,
        type: 'newest',
      }),
  })
}

export const useGetMostPlayed = () => {
  return useQuery({
    queryKey: [queryKeys.album.mostPlayed],
    queryFn: () =>
      subsonic.albums.getAlbumList({
        size: 16,
        type: 'frequent',
      }),
  })
}

export const useGetRecentlyPlayed = () => {
  // Listens on another device show up while Home is open, too.
  useLookAt('home', '', convertMinutesToMs(2))
  return useQuery({
    queryKey: [queryKeys.album.recentlyPlayed],
    queryFn: () =>
      subsonic.albums.getAlbumList({
        size: 16,
        type: 'recent',
      }),
  })
}

/** The same albums all day (0.8.2). */
export const useGetRediscover = () => {
  const day = dateTime().format('YYYY-MM-DD')
  return useQuery({
    queryKey: [queryKeys.album.rediscover, day],
    queryFn: () => subsonic.albums.getRediscover(day),
  })
}

export const useGetRandomAlbums = () => {
  return useQuery({
    queryKey: [queryKeys.album.random],
    queryFn: () =>
      subsonic.albums.getAlbumList({
        size: 16,
        type: 'random',
      }),
  })
}
