import { queryClient } from '@/lib/queryClient'
import { subsonic } from '@/service/subsonic'
import type { ILyric } from '@/types/responses/song'
import { queryKeys } from '@/utils/queryKeys'

interface LyricsOf {
  id: string
  artist: string
  title: string
  duration: number
}

/** A song's lyrics, asked for in one way by the panel, fullscreen and the
 * mini player, so that they always show the same. */
export function lyricsQuery({ id, artist, title, duration }: LyricsOf) {
  // The ID, too (0.8.3): a studio and a live version have the same name.
  const queryKey = [queryKeys.song.lyrics, id, artist, title, duration]
  return {
    queryKey,
    queryFn: () =>
      subsonic.lyrics.getLyrics(
        { id, artist, title, duration },
        {
          // A cached copy is shown at once; if the server's lyrics turn out
          // different (added or fixed later), show those instead (0.6.8).
          onUpdate: (fresh) =>
            queryClient.setQueryData<ILyric | undefined>(queryKey, fresh),
        },
      ),
  }
}
