import { useQuery } from '@tanstack/react-query'
import { getFavoriteSongs } from '@/queries/songs'
import { queryKeys } from '@/utils/queryKeys'
import { useLookAt } from './use-look-at'

export function useFavoriteSongs() {
  useLookAt('favorites')
  return useQuery({
    queryKey: [queryKeys.favorites.songs],
    queryFn: getFavoriteSongs,
  })
}
