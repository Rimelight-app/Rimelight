import { useQuery } from '@tanstack/react-query'
import { goodFor } from '@/library/keys'
import { subsonic } from '@/service/subsonic'
import { convertMinutesToMs } from '@/utils/convertSecondsToTime'
import { queryKeys } from '@/utils/queryKeys'

export function useTotalSongs() {
  return useQuery({
    queryKey: [queryKeys.song.count],
    queryFn: subsonic.songs.getCount,
    staleTime: goodFor(convertMinutesToMs(5)),
    gcTime: convertMinutesToMs(5),
  })
}
