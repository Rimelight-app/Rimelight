import type { Session } from 'electron'
import type {
  MiniPicture,
  MiniPictureSources,
} from '../../../preload/mini-types'

/**
 * The covers for the mini player (0.8.1). Their addresses contain the sign-in
 * token, so the small window never sees one: the pictures are fetched here,
 * with the main window's cache, and handed over as data.
 */

const MOST_BYTES = 12 * 1024 * 1024
const KEPT = 12
/** A server that is away: asked again while the picture is still wanted. */
const AGAIN_MS = [2000, 5000, 15_000, 60_000]

export function createPictures(
  session: Session,
  give: (picture: MiniPicture) => void,
) {
  let sources: MiniPictureSources = {}
  /** Wanted now, by name: large for the song, small for the next ones. */
  let wanted = new Map<string, 'row' | 'header' | 'full'>()
  const have = new Map<string, string>()
  const asking = new Set<string>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let ended = false

  async function get(cover: string, size: 'row' | 'header' | 'full', n = 0) {
    const address = sources[cover]?.[size]
    const key = `${size} ${cover}`
    if (!address || ended || asking.has(key)) return
    const put = (url: string | null) => {
      if (!ended && wanted.get(cover) === size)
        give({ cover, size: size === 'row' ? 'row' : 'large', url })
    }
    const kept = have.get(address)
    if (kept) {
      put(kept)
      return
    }
    asking.add(key)
    try {
      const url = await read(address)
      have.set(address, url)
      if (have.size > KEPT) have.delete(have.keys().next().value as string)
      put(url)
    } catch {
      // Without a picture for now; what was there may stay until one comes.
      if (n === 0) put(null)
      const wait = AGAIN_MS[Math.min(n, AGAIN_MS.length - 1)]
      const timer = setTimeout(() => {
        timers.delete(timer)
        if (wanted.get(cover) === size) get(cover, size, n + 1)
      }, wait)
      timers.add(timer)
    } finally {
      asking.delete(key)
    }
  }

  async function read(address: string) {
    const { protocol } = new URL(address)
    if (protocol !== 'http:' && protocol !== 'https:') throw new Error(protocol)
    const answer = await session.fetch(address, {
      signal: AbortSignal.timeout(20_000),
    })
    const type = answer.headers.get('content-type')?.split(';')[0].trim() ?? ''
    // A server that can't find it answers with a text and "200 OK".
    if (!answer.ok || !/^image\/[\w.+-]+$/.test(type)) throw new Error(type)
    const bytes = Buffer.from(await answer.arrayBuffer())
    if (!bytes.length || bytes.length > MOST_BYTES) throw new Error('size')
    return `data:${type};base64,${bytes.toString('base64')}`
  }

  return {
    /** `large`: the window is too big for the middle size. */
    want(
      from: MiniPictureSources,
      song: string | null,
      next: (string | null)[],
      large: boolean,
    ) {
      sources = from
      const now = new Map<string, 'row' | 'header' | 'full'>()
      for (const cover of next) if (cover) now.set(cover, 'row')
      if (song) now.set(song, large ? 'full' : 'header')
      const before = wanted
      wanted = now
      for (const [cover, size] of now)
        if (before.get(cover) !== size) get(cover, size)
    },
    /** A page that starts again has nothing. */
    all() {
      for (const [cover, size] of wanted) get(cover, size)
    },
    end() {
      ended = true
      for (const t of timers) clearTimeout(t)
      have.clear()
    },
  }
}
