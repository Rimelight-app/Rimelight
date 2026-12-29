import { httpBody, type QueryType } from '@/api/httpClient'
import { queryClient } from '@/lib/queryClient'
import { useConnectionStore } from '@/service/connection'
import { isUsingLocalLibrary } from '@/service/local-library'
import { useAppStore } from '@/store/app.store'
import { useServersStore } from '@/store/servers.store'
import { logger } from '@/utils/logger'
import { giveBack } from '../../electron/main/core/library/bytes'
import type { Changes } from '../../electron/main/core/library/db'
import type { LibraryProof } from '../../electron/preload/types'
import { LibraryDamaged, LibraryGone, read, write } from './client'
import { editsSince, forgetEdits, remember } from './edits'
import { isFromLibrary } from './keys'
import { isStored, NO_LIBRARY, useLibraryStore } from './store'
import { createSync, type LibrarySync, type SyncDeps } from './sync'

/**
 * The library on this computer (docs/library.md). Pages read it through
 * `stored`; `lookAt` checks what a page shows after it is on screen; the rest
 * keeps it like the server's.
 */

/** The same page opened again: asked at most this often. */
const LOOK_AGAIN_MS = 10_000
/** While the window can be seen. */
const CHECK_EVERY_MS = 5 * 60_000
/** Pages wait this long for the file to be opened; then the server is asked. */
const OPEN_LIMIT_MS = 3_000

let sync: LibrarySync | null = null
let opened: Promise<unknown> = Promise.resolve()

const hasLibrary = () => Boolean(window.api?.library)
const serverAnswers = () => useConnectionStore.getState().unreachable === null

const accountNow = () => {
  const { url, username, password, isServerConfigured } =
    useAppStore.getState().data
  // No token: the system didn't open the sign-ins (store/sign-ins.ts).
  if (!isServerConfigured || !url || !password || isUsingLocalLibrary())
    return null
  return `${username}@${url}`
}

// ---------------------------------------------------------------- reading

/**
 * Changed here, but the library couldn't follow (no answer to the question
 * after it): until it can, the server is asked, not the library.
 */
let playlistsDoubtful = false

/**
 * What the library says; `ask` (the server) while nothing is stored, when the
 * library doesn't know it (null), or when it can't be read.
 */
export async function stored<T>(
  answer: () => Promise<T | null | undefined>,
  ask: () => Promise<T>,
  about?: 'playlists',
): Promise<T> {
  await opened
  if (isStored() && !(about === 'playlists' && playlistsDoubtful)) {
    try {
      const value = await answer()
      if (value !== null && value !== undefined) return value
    } catch (error) {
      failed(error)
    }
  }
  return ask()
}

/** A question to the library went wrong; the page asks the server. */
function failed(error: unknown) {
  if (error instanceof LibraryGone) return
  logger.error('[library]', error)
  if (!(error instanceof LibraryDamaged)) return
  isEmpty()
  sync?.forget()
}

/** The damaged file is deleted by now: everything has to be read again. */
const isEmpty = () =>
  useLibraryStore.setState({ state: null, songs: 0, size: 0 })

/**
 * The sync's way to write: it goes on by itself after a damaged file, and it
 * needs each of the server's answers only once.
 */
const writeForSync: SyncDeps['write'] = async (op, ...args) => {
  try {
    const written = (write as SyncDeps['write'])(op, ...args)
    giveBack(args)
    return await written
  } catch (error) {
    if (error instanceof LibraryDamaged) isEmpty()
    throw error
  }
}

/** Lists come as JSON text: unpacked here, once. */
export const unpack = <T>(json: string | null | undefined): T | null =>
  json ? (JSON.parse(json) as T) : null

export { read, useLibraryStore }

// ---------------------------------------------------------------- telling

/** Open pages read again; the others when they are opened. */
function libraryChanged(open = true) {
  return queryClient.invalidateQueries({
    predicate: isFromLibrary,
    refetchType: open ? 'active' : 'none',
  })
}

/** Songs liked or rated elsewhere: the queue and the player show it, too. */
let onSongs: (songs: Changes['songs']) => void = () => {}
export const watchSongChanges = (fn: typeof onSongs) => {
  onSongs = fn
}

async function changed({ rows, songs }: Changes) {
  if (songs.length) onSongs(songs)
  if (rows) await libraryChanged()
  await numbers()
}

/** How many songs and bytes, for Settings. */
async function numbers() {
  try {
    const [songs, size] = await Promise.all([read('songCount'), read('size')])
    useLibraryStore.setState({ songs: songs ?? 0, size: size ?? 0 })
  } catch (error) {
    failed(error)
  }
}

// ---------------------------------------------------------------- opening

/** What the server says that no other one can say. */
async function proof(): Promise<LibraryProof> {
  const ask = async (path: string) => {
    const { body } = await httpBody(path, { timeLimit: 'normal' })
    return JSON.parse(new TextDecoder().decode(body))['subsonic-response']
  }
  const [scan, lists] = await Promise.all([
    ask('/getScanStatus'),
    ask('/getPlaylists'),
  ])
  return {
    lastScan: scan?.scanStatus?.lastScan ?? null,
    playlists: (lists?.playlists?.playlist ?? []).map(
      (p: { id: string; created?: string }) => ({
        id: p.id,
        created: p.created ?? null,
      }),
    ),
  }
}

async function open(event: 'signIn' | 'appOpened') {
  sync?.stop()
  sync = null
  forgetEdits()
  playlistsDoubtful = false
  looked.clear()
  const account = accountNow()
  useLibraryStore.setState({ ...NO_LIBRARY, account }, true)
  const mine = () => accountNow() === account
  try {
    let found = await window.api.library.open(account)
    if (!mine() || !account) return
    if (found?.others) {
      // This name has a library from another address. The same server?
      found = await window.api.library.open(account, await proof())
      if (!mine()) return
    }
    // It can't be used (disk full, no rights): the app works without one.
    if (!found?.lib) return
    useLibraryStore.setState({
      lib: found.lib,
      state: found.state,
      songs: found.songs,
      size: found.size,
    })
  } catch (error) {
    // No proof without an answer: tried again when the server is back.
    logger.error('[library]', error)
    return
  }
  const here = createSync({
    ask: (path, query) =>
      httpBody(path, { query: query as QueryType, timeLimit: 'long' }),
    write: writeForSync,
    serverAnswers,
    state: () => useLibraryStore.getState().state,
    setState: (state) => {
      playlistsDoubtful = false
      useLibraryStore.setState({ state })
    },
    editsSince,
    changed,
    progress: (progress) => {
      if (sync === here) useLibraryStore.setState({ progress })
    },
    log: (text) => logger.info(`[library] ${text}`),
  })
  sync = here
  here.event(event)
}

const openNow = (event: 'signIn' | 'appOpened') => {
  const limit = new Promise((r) => setTimeout(r, OPEN_LIMIT_MS))
  opened = Promise.race([open(event), limit])
}

/** At the start, before the first page asks for anything. */
export function startLibrary() {
  if (!hasLibrary()) return () => {}
  openNow('appOpened')
  let account = accountNow()
  const again = () => sync?.event('appOpened')
  const seen = () => {
    if (document.visibilityState === 'visible') again()
  }
  const timer = window.setInterval(seen, CHECK_EVERY_MS)
  window.addEventListener('focus', again)
  document.addEventListener('visibilitychange', seen)
  const offs = [
    useAppStore.subscribe(
      (s) => s.data,
      () => {
        const next = accountNow()
        if (next === account) return
        account = next
        openNow('signIn')
      },
    ),
    useConnectionStore.subscribe((is, was) => {
      if (!was.unreachable || is.unreachable) return
      if (sync) sync.event('serverBack')
      else if (accountNow()) openNow('appOpened')
    }),
    // A server that is removed takes its library with it.
    useServersStore.subscribe((is, was) => {
      if (is.servers !== was.servers) keepLibraries()
    }),
  ]
  window.setTimeout(keepLibraries, 10_000)
  return () => {
    window.clearInterval(timer)
    window.removeEventListener('focus', again)
    document.removeEventListener('visibilitychange', seen)
    for (const off of offs) off()
    sync?.stop()
  }
}

/** Only the libraries of saved servers and of the one in use stay. */
function keepLibraries() {
  const accounts = useServersStore
    .getState()
    .servers.map((s) => `${s.username}@${s.url}`)
  // By name and address, not by accountNow(): a sign-in the system doesn't
  // open right now is no reason to delete its library.
  const { url, username } = useAppStore.getState().data
  window.api.library.keep(
    url && username ? [...accounts, `${username}@${url}`] : accounts,
  )
}

// ---------------------------------------------------------------- looking

export type Shown =
  | { page: 'favorites' | 'playlists' | 'artists' | 'home' }
  | { page: 'album' | 'artist' | 'playlist'; id: string }

const looked = new Map<string, number>()

/**
 * A page is on screen, from the library: is it still like that on the server?
 * One request behind the page (docs/library.md); if something differs, the
 * page changes.
 */
export async function lookAt(shown: Shown) {
  await opened
  const s = sync
  if (!s || !isStored() || !serverAnswers()) return
  const id = 'id' in shown ? shown.id : ''
  const key = `${shown.page} ${id}`
  const last = looked.get(key) ?? 0
  if (Date.now() - last < LOOK_AGAIN_MS) return
  looked.set(key, Date.now())
  try {
    const c = await look(s, shown.page, id)
    if (sync === s) await changed(c)
  } catch (error) {
    if (!(error instanceof LibraryGone)) logger.info(`[library] ${error}`)
  }
}

async function look(
  s: LibrarySync,
  page: Shown['page'],
  id: string,
): Promise<Changes> {
  switch (page) {
    case 'favorites':
      return s.likes()
    case 'playlists':
      return s.playlists()
    case 'artists':
      return write('putArtists', (await s.ask('/getArtists')).body)
    case 'home':
      // New albums are at the top of this page: was there a scan?
      if (await s.scannedSince()) s.event('scanFinished')
      return s.listens()
    case 'album': {
      const c = await s.album(id)
      // Gone, or new here: the server has scanned since.
      if (c.code === 70 || (c.ok && !c.known)) s.event('scanFinished')
      return c
    }
    case 'artist': {
      const began = Date.now()
      const { body } = await s.ask('/getArtist', { id })
      return write('putArtist', body, editsSince(began))
    }
    case 'playlist': {
      const { body } = await s.ask('/getPlaylist', { id })
      const answer = await write('readPlaylist', body)
      if (answer.code === 70) return write('dropPlaylist', id)
      if (!answer.list) return { rows: 0, songs: [] }
      return write('putPlaylists', {
        lists: [answer.list],
        songs: { [id]: body },
        only: true,
      })
    }
  }
}

// ---------------------------------------------------------------- one playlist

/**
 * What getPlaylist and createPlaylist answer: which songs, in order. Looked
 * into outside the window, because a long one is megabytes. `keep`: the
 * library has it from now on.
 */
export async function playlistAnswer(body: Uint8Array) {
  if (isStored()) {
    try {
      const answer = await write('readPlaylist', body, true)
      const { list } = answer
      return {
        ...answer,
        keep: () =>
          follow(async () => {
            if (list)
              await write('putPlaylists', {
                lists: [list],
                songs: { [list.id]: body },
                only: true,
              })
          }),
      }
    } catch (error) {
      failed(error)
    }
  }
  const data = JSON.parse(new TextDecoder().decode(body))['subsonic-response']
  const playlist = data?.playlist
  return {
    ok: data?.status === 'ok',
    code: (data?.error?.code as number | undefined) ?? 0,
    serverVersion: (data?.serverVersion as string | undefined) ?? null,
    ids: ((playlist?.entry ?? []) as { id: string }[]).map((song) => song.id),
    readonly: playlist?.readonly === true,
    keep: async () => {},
  }
}

// ---------------------------------------------------------------- following

/** Something was changed here and the server has it: the library follows. */
async function follow(work: () => Promise<unknown>) {
  if (!isStored()) return
  try {
    await work()
    // Open pages show it already; the others read it when they are opened.
    await libraryChanged(false)
  } catch (error) {
    failed(error)
  }
}

/** Songs, albums or artists were liked here, or no longer are. */
export function liked(ids: string[], on: boolean) {
  const starred = on ? new Date().toISOString() : null
  const edits = ids.map((id) => ({ id, starred }))
  for (const edit of edits) remember(edit)
  return follow(() => write('edit', edits))
}

export function rated(id: string, rating: number) {
  const edit = { id, rating }
  remember(edit)
  return follow(() => write('edit', [edit]))
}

/** The server has counted a listen of this account. */
export const listened = (id: string, time: number) =>
  follow(() => write('listened', id, new Date(time).toISOString()))

/** Playlists were changed here: read what is different before pages do. */
export async function playlistsChanged(deleted?: string) {
  if (!isStored() || !sync) return
  playlistsDoubtful = true
  try {
    if (deleted) await write('dropPlaylist', deleted)
    await sync.playlists()
    playlistsDoubtful = false
    await libraryChanged(false)
  } catch (error) {
    // Until the next check brings them, pages ask the server.
    failed(error)
  }
}

/** The server has finished a scan started here: waits until it is read. */
export async function scanned() {
  if (!sync) return
  sync.event('scanFinished')
  await sync.idle()
}

/** "Read again" in Settings. */
export const readAgain = () => sync?.event('reload')

/** Everything that is new, now (Statistics' Refresh). */
export async function checkNow() {
  if (!sync || !isStored()) return
  await sync.idle()
  sync.event('serverBack')
  await sync.idle()
}
