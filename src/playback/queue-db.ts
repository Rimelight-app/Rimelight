import type { ISong } from '@/types/responses/song'

/**
 * Where the queue is kept (0.8.0): a small database with one record per song
 * and one for their order. Until 0.7.5 the whole queue was one record, written
 * again at every song change (10 000 songs: 130–160 ms without a picture).
 */
const NAME = 'rimelight-queue'
const SONGS = 'songs'
const QUEUE = 'queue'

/** The lists as keys. `null`: the same list as `current`. */
export interface SavedOrder {
  current: string[]
  original: string[] | null
  shuffled: string[] | null
}
export interface SavedPlace {
  index: number
  originalIndex: number
}

let opened: Promise<IDBDatabase> | undefined

function open() {
  opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(SONGS)
      request.result.createObjectStore(QUEUE)
    }
    request.onsuccess = () => {
      // Closed from outside (caches cleared, profile removed): open it again.
      request.result.onclose = () => {
        opened = undefined
      }
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('queue database is blocked'))
  }).catch((error) => {
    opened = undefined
    throw error
  })
  return opened
}

async function run(
  mode: IDBTransactionMode,
  use: (tx: IDBTransaction) => void,
): Promise<void> {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction([SONGS, QUEUE], mode)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    tx.onerror = () => reject(tx.error)
    use(tx)
  })
}

export const queueDb = {
  async read() {
    let order: SavedOrder | undefined
    let place: SavedPlace | undefined
    let songs: ISong[] = []
    await run('readonly', (tx) => {
      const queue = tx.objectStore(QUEUE)
      const o = queue.get('order')
      const p = queue.get('place')
      const all = tx.objectStore(SONGS).getAll()
      o.onsuccess = () => {
        order = o.result
      }
      p.onsuccess = () => {
        place = p.result
      }
      all.onsuccess = () => {
        songs = all.result
      }
    })
    return { order, place, songs }
  },
  putSongs: (songs: ISong[]) =>
    run('readwrite', (tx) => {
      const store = tx.objectStore(SONGS)
      for (const song of songs) store.put(song, song.queueKey)
    }),
  dropSongs: (keys: string[]) =>
    run('readwrite', (tx) => {
      const store = tx.objectStore(SONGS)
      for (const key of keys) store.delete(key)
    }),
  putQueue: (order: SavedOrder | null, place: SavedPlace) =>
    run('readwrite', (tx) => {
      const store = tx.objectStore(QUEUE)
      if (order) store.put(order, 'order')
      store.put(place, 'place')
    }),
}
