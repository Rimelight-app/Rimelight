import { existsSync } from 'node:fs'
import { parentPort, workerData } from 'node:worker_threads'
import { giveBack } from './bytes'
import { LibraryDb } from './db'

/**
 * The library's threads (docs/library.md): one that reads and, only while
 * something is written, one that writes. So a page never waits for a write,
 * and neither the window nor the main process does any of this work.
 */

const { file, mode } = workerData as { file: string; mode: 'read' | 'write' }

/** What may be asked for, by thread. Nothing else gets through. */
const ALLOWED = {
  read: [
    'state',
    'songCount',
    'size',
    'albums',
    'rediscover',
    'album',
    'artists',
    'artist',
    'songs',
    'song',
    'onlySongsCalled',
    'songsByGenre',
    'randomSongs',
    'genres',
    'playlists',
    'playlist',
    'playlistIds',
    'starred',
    'search',
    'statistics',
  ],
  write: [
    'begin',
    'discard',
    'addAlbums',
    'addSongs',
    'dropSongs',
    'addArtists',
    'finish',
    'putStarred',
    'playlistStates',
    'playlistsWithUnknown',
    'readPlaylists',
    'readPlaylist',
    'putPlaylists',
    'dropPlaylist',
    'playedAlbums',
    'putCovers',
    'coversLooked',
    'putAlbum',
    'putArtist',
    'putArtists',
    'checked',
    'edit',
    'listened',
  ],
}

/** SQLite's codes for a file that is no use any more: CORRUPT, NOTADB. */
const DAMAGED = [11, 26]

let db: LibraryDb | null = null

type Question = { id: number; op: string; args: unknown[] }

function answer({ op, args }: Question) {
  if (op === 'close') {
    db?.close()
    db = null
    return null
  }
  if (!ALLOWED[mode].includes(op)) throw new Error(`not allowed: ${op}`)
  if (!db) {
    // Nothing was ever stored: nothing to read.
    if (mode === 'read' && !existsSync(file)) return null
    db = new LibraryDb(file, mode)
  }
  const ask = db[op as keyof LibraryDb] as (...a: unknown[]) => unknown
  return ask.apply(db, args) ?? null
}

parentPort?.on('message', (question: Question) => {
  try {
    parentPort?.postMessage({ id: question.id, value: answer(question) })
  } catch (error) {
    const e = error as Error & { errcode?: number }
    const damaged =
      DAMAGED.includes((e.errcode ?? 0) & 0xff) ||
      e.message === 'another version of the library'
    parentPort?.postMessage({
      id: question.id,
      error: String(e.message ?? e),
      damaged,
    })
  }
  giveBack(question.args)
})
