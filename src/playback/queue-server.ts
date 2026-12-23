import { httpClient } from '@/api/httpClient'
import { useConnectionStore } from '@/service/connection'
import { isUsingLocalLibrary } from '@/service/local-library'
import { isLocalSongId } from '@/service/queue-sync'
import { useAppStore } from '@/store/app.store'
import type { ISong } from '@/types/responses/song'
import { logger } from '@/utils/logger'
import { dropSongs } from './commands'
import { restored } from './save'
import { useQueueStore } from './stores'

/**
 * The queue belongs to a server (0.8.0). After a change to another one its
 * songs may not be there; until 0.7.5 they stayed in the queue and couldn't
 * play. But another address can also be the same server (at home and over
 * Tailscale), and then the queue has to stay. So the server is asked: if it
 * knows none of the songs, they go.
 */
const KEY = 'rimelight_queue_server'

const known = () => localStorage.getItem(KEY)
const remember = (url: string) => localStorage.setItem(KEY, url)

/** Songs of the server in use, not of "Music on this computer". */
const ofServer = (id: string) => isUsingLocalLibrary() || !isLocalSongId(id)

/** Yes, no, or nothing when the server gives no answer. */
async function has(id: string): Promise<boolean | undefined> {
  const response = await httpClient<{ song?: ISong }>('/getSong', {
    method: 'GET',
    query: { id },
  })
  const data = response?.data as
    | { status: string; error?: { code?: number } }
    | undefined
  if (data?.status === 'ok') return true
  return data?.error?.code === 70 ? false : undefined
}

let checking = false

export async function checkQueueServer() {
  await restored
  const { url } = useAppStore.getState().data
  if (checking || !url || known() === url) return
  const { currentList, currentSong } = useQueueStore.getState()
  const songs = currentList.filter((s) => ofServer(s.id))
  if (!songs.length) {
    remember(url)
    return
  }
  checking = true
  try {
    // The playing one, the first and the last: one that is there is enough.
    const some = new Set(
      [currentSong.id, songs[0].id, songs[songs.length - 1].id].filter(
        (id) => id && ofServer(id),
      ),
    )
    for (const id of some) {
      const answer = await has(id)
      if (url !== useAppStore.getState().data.url) return
      if (answer === undefined) return
      if (answer) {
        remember(url)
        return
      }
    }
    logger.info('[queue] belongs to another server: its songs go')
    dropSongs((song) => ofServer(song.id))
    remember(url)
  } finally {
    checking = false
  }
}

/** At the start, after another sign-in, and when the server is back. */
export function watchQueueServer() {
  checkQueueServer()
  const offs = [
    useAppStore.subscribe((s) => s.data.url, checkQueueServer),
    useConnectionStore.subscribe((now, before) => {
      if (before.unreachable && !now.unreachable) checkQueueServer()
    }),
  ]
  return () => {
    for (const off of offs) off()
  }
}
