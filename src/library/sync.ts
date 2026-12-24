import type {
  Answer,
  Changes,
  Edit,
  LibraryDb,
  LibraryState,
} from '../../electron/main/core/library/db.ts'
import * as rules from './sync-rules.ts'

/**
 * Keeps the library of one account like the server's (docs/library.md). It
 * decides with sync-rules.ts when to look and how much to read; the database
 * reads the answers, compares them and writes only what differs. One job at a
 * time. A request that fails never deletes anything.
 *
 * Nothing of the app in here: tools/dev-rig/library-sync-unit.mjs runs it with
 * a server and a clock of its own.
 */

export const PAGE = 500
/** Pages at once. The window's own requests need the other connections. */
export const PARALLEL = 3
const RETRIES = [500, 2_000]
const SCAN_WAITS = [10_000, 20_000, 30_000, 60_000]
const FAILED_WAITS = [30_000, 120_000, 600_000]
const PLAYED_PAGE = 50

type Write = <K extends keyof LibraryDb>(
  op: K,
  ...args: LibraryDb[K] extends (...a: infer A) => unknown ? A : never
) => Promise<LibraryDb[K] extends (...a: never[]) => infer R ? R : never>

export type SyncProgress =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'reading'; songs: number; of: number }
  | { kind: 'serverScans' }
  | { kind: 'failed' }

export interface SyncDeps {
  /** One request; throws when there is no answer. */
  ask: (
    path: string,
    query?: Record<string, string | number>,
  ) => Promise<{ total: number | null; body: Uint8Array }>
  write: Write
  serverAnswers: () => boolean
  /** What the last accepted read was made of. */
  state: () => LibraryState | null
  setState: (state: LibraryState) => void
  /** Likes and ratings made here since then. */
  editsSince: (time: number) => Edit[]
  /** Something in the library is different now. */
  changed: (changes: Changes) => void | Promise<void>
  progress: (progress: SyncProgress) => void
  log: (text: string) => void
  now?: () => number
  wait?: (ms: number) => Promise<void>
  later?: (ms: number, work: () => void) => void
}

/** The server said no: that is an answer, and asking again gives the same. */
export class Refused extends Error {
  readonly code: number
  constructor(path: string, code: number) {
    super(`${path}: error ${code}`)
    this.code = code
  }
}
class Stopped extends Error {}

type Outcome = 'done' | 'scanning' | 'notComplete' | 'failed'
interface ScanStatus extends rules.ServerNow {
  songs: number
}

export function createSync(deps: SyncDeps) {
  const now = deps.now ?? Date.now
  const wait =
    deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const later =
    deps.later ??
    ((ms: number, work: () => void) => {
      setTimeout(work, ms)
    })
  let stopped = false
  let running: Promise<void> | null = null
  /** Only the covers are being looked at: no reason to leave a check out. */
  let quiet = false
  let lastCheckAt: number | null = null
  let again = false
  let reload = false
  let wake: (() => void) | null = null

  const alive = <T>(value: T): T => {
    if (stopped) throw new Stopped()
    return value
  }
  const write: Write = async (op, ...args) =>
    alive(await deps.write(op, ...args))

  /** One lost request must not cost a read of a hundred: twice more. */
  async function ask(path: string, query?: Record<string, string | number>) {
    for (const ms of RETRIES) {
      try {
        return alive(await deps.ask(path, query))
      } catch (error) {
        if (stopped) throw new Stopped()
        await wait(ms)
        alive(null)
        if (!deps.serverAnswers()) throw error
      }
    }
    return alive(await deps.ask(path, query))
  }
  const good = <T extends Answer>(path: string, answer: T): T => {
    if (!answer.ok) throw new Refused(path, answer.code)
    return answer
  }

  async function scanStatus(): Promise<ScanStatus> {
    const { body } = await ask('/getScanStatus')
    const data = JSON.parse(new TextDecoder().decode(body))['subsonic-response']
    if (data?.status !== 'ok')
      throw new Refused('/getScanStatus', data?.error?.code ?? -1)
    const s = data.scanStatus ?? {}
    return {
      serverVersion: data.serverVersion || null,
      lastScan: s.lastScan || null,
      songs: Number(s.count ?? 0),
      scanning: s.scanning === true || s.scanning === 'true',
    }
  }

  /** `work` for each, a few at once, in order. */
  async function each<T, R>(items: T[], work: (item: T) => Promise<R>) {
    const out: R[] = []
    for (let i = 0; i < items.length; i += PARALLEL)
      out.push(...(await Promise.all(items.slice(i, i + PARALLEL).map(work))))
    return out
  }

  // ---- parts of a check, also used by a page that is opened ----

  async function likes(): Promise<Changes> {
    const began = now()
    const { body } = await ask('/getStarred2')
    return good(
      '/getStarred2',
      await write('putStarred', body, deps.editsSince(began)),
    )
  }

  /** `all`: every list is read; else those that differ or name new songs. */
  async function playlists(all = false): Promise<Changes> {
    const { body } = await ask('/getPlaylists')
    const { playlists: lists } = good(
      '/getPlaylists',
      await write('readPlaylists', body),
    )
    const had = new Map((await write('playlistStates')).map((p) => [p.id, p]))
    const unknown = new Set(await write('playlistsWithUnknown'))
    const toRead = lists.filter((p) => {
      const stored = had.get(p.id) ?? null
      const until = p.validUntil ? Date.parse(p.validUntil) : Number.NaN
      return (
        all ||
        unknown.has(p.id) ||
        rules.playlist({ stored, server: p, expired: until < now() }) === 'read'
      )
    })
    const songs: Record<string, Uint8Array> = {}
    await each(toRead, async (p) => {
      songs[p.id] = (await ask('/getPlaylist', { id: p.id })).body
    })
    return write('putPlaylists', { lists, songs })
  }

  /** Listens on any device: the albums last played first, until one is known. */
  async function listens(): Promise<Changes> {
    const differ: string[] = []
    for (let offset = 0; ; offset += PLAYED_PAGE) {
      const { body } = await ask('/getAlbumList2', {
        type: 'recent',
        size: PLAYED_PAGE,
        offset,
      })
      const page = good('/getAlbumList2', await write('playedAlbums', body))
      differ.push(...page.differ)
      if (!page.more) break
    }
    // The oldest first: if this stops half-way, the next look still finds
    // the rest before the first album it knows.
    const changes: Changes = { rows: 0, songs: [] }
    for (const c of await each(differ.reverse(), album)) {
      changes.rows += c.rows
      changes.songs.push(...c.songs)
    }
    return changes
  }

  async function album(id: string) {
    const began = now()
    const { body } = await ask('/getAlbum', { id })
    return write('putAlbum', body, deps.editsSince(began))
  }

  /**
   * The names of the albums' covers, and of their songs' (docs/library.md):
   * a changed picture has another name, but only some time after the scan.
   */
  async function covers(lastScan: string | null): Promise<Changes> {
    let rows = 0
    for (let offset = 0; ; ) {
      const { total, body } = await ask('/getAlbumList2', {
        type: 'alphabeticalByName',
        size: PAGE,
        offset,
      })
      const page = good('/getAlbumList2', await write('putCovers', body))
      rows += page.rows
      offset += page.listed
      if (!page.listed || offset >= (total ?? 0)) break
    }
    const s = deps.state()
    if (s) {
      // Looks that are left belong to the scan with which they began.
      const more = s.coversLeft > 0
      const looked = {
        coversLeft: rules.coverLooksLeft({
          before: more ? s.coversLeft : rules.COVER_LOOKS,
          found: rows > 0,
        }),
        coversScan: more ? s.coversScan : lastScan,
        coversAt: now(),
      }
      await write('coversLooked', looked)
      deps.setState({ ...s, ...looked })
    }
    return { rows, songs: [] }
  }

  /** Between two checks; if it fails, the next check does it. */
  async function coversSoon() {
    try {
      const changes = await covers(deps.state()?.coversScan ?? null)
      if (changes.rows) await deps.changed(changes)
    } catch (error) {
      if (stopped || error instanceof Stopped) return
      deps.log(`looking at the covers stopped: ${error}`)
    }
  }

  // ---- everything ----

  async function full(before: ScanStatus): Promise<Outcome> {
    const began = now()
    deps.progress({ kind: 'reading', songs: 0, of: before.songs })
    await write('begin')
    try {
      return await fullRead(before, began)
    } catch (error) {
      if (!stopped) await deps.write('discard').catch(() => undefined)
      throw error
    }
  }

  async function fullRead(before: ScanStatus, began: number): Promise<Outcome> {
    const list = (type: string, offset: number) =>
      ask('/getAlbumList2', { type, size: PAGE, offset })
    let total: number | null = null
    let albumsRead = 0
    let expected = 0
    for (let offset = 0; ; ) {
      const page = await list('alphabeticalByName', offset)
      total = page.total
      if (total === null) {
        // Nothing could prove such a list complete.
        deps.log("the server doesn't say how many albums it has")
        await write('discard')
        return 'notComplete'
      }
      const r = good(
        '/getAlbumList2',
        await write('addAlbums', page.body, offset, false),
      )
      albumsRead = r.read
      expected = r.songs
      offset += r.listed
      if (!r.listed || offset >= total) break
    }
    const offsets = Array.from(
      { length: Math.ceil(total / PAGE) },
      (_, i) => i * PAGE,
    )
    await each(offsets, async (offset) => {
      const { body } = await list('alphabeticalByArtist', offset)
      good('/getAlbumList2', await write('addAlbums', body, offset, true))
    })
    const artists = await write('addArtists', (await ask('/getArtists')).body)
    // Navidrome answers "not found" when there is no artist at all.
    if (!(albumsRead === 0 && artists.code === 70)) good('/getArtists', artists)

    let attempt = 1
    let readBefore: number | null = null
    for (;;) {
      const songsRead = await songs(expected, total)
      const end = await scanStatus()
      const verdict = rules.accept({
        albumsRead,
        albumsTotal: total,
        songsRead,
        songsInAlbums: expected,
        attempt,
        songsReadBefore: readBefore,
        sameScan:
          end.lastScan === before.lastScan &&
          end.serverVersion === before.serverVersion,
        scanning: end.scanning,
      })
      if (verdict === 'accept') break
      deps.log(
        `${verdict}: albums ${albumsRead} of ${total}, songs ${songsRead} of ${expected}, scanning ${end.scanning}`,
      )
      if (verdict === 'acceptAndLog') break
      if (verdict === 'readSongsAgain') {
        attempt = 2
        readBefore = songsRead
        await write('dropSongs')
        continue
      }
      await write('discard')
      return end.lastScan !== before.lastScan || end.scanning
        ? 'scanning'
        : 'notComplete'
    }
    const genres = (await ask('/getGenres')).body
    const old = deps.state()
    const state = {
      serverVersion: before.serverVersion,
      lastScan: before.lastScan,
      songs: before.songs,
      fullReadAt: now(),
      // Not in use before the playlists are here, too.
      checkedAt: old?.checkedAt ?? 0,
      coversLeft: rules.COVER_LOOKS,
      coversScan: before.lastScan,
      coversAt: now(),
    }
    const changes = good(
      '/getGenres',
      await write('finish', {
        genres,
        state,
        edits: deps.editsSince(began),
      }),
    )
    // Another version of the server: every id may be a new one.
    const lists = await playlists(
      !old || old.serverVersion !== before.serverVersion,
    )
    await write('checked', now())
    deps.setState({ ...state, checkedAt: now(), participations: false })
    deps.log(
      `library read: ${albumsRead} albums, ${expected} songs, ${changes.rows} rows different, ${now() - began} ms`,
    )
    await deps.changed({
      rows: changes.rows + lists.rows,
      songs: old ? changes.songs : [],
    })
    later(rules.COVERS_SOON_MS, () => {
      const left = deps.state()?.coversLeft
      if (stopped || running || !deps.serverAnswers()) return
      if (left !== rules.COVER_LOOKS) return
      quiet = true
      begin(coversSoon)
    })
    return 'done'
  }

  /** All songs; ends when as many as expected are here, or no more come. */
  async function songs(expected: number, albums: number) {
    let moreArtists = true
    let read = 0
    let empty = 0
    let offset = 0
    while (
      rules.songPages({ expected, read, emptyPagesInARow: empty }) === 'readOn'
    ) {
      // Past the expected end one page at a time: only to see if there is more.
      const pages = Math.min(
        PARALLEL,
        Math.max(1, Math.ceil((expected - offset) / PAGE)),
      )
      const from = offset
      const answers = await Promise.all(
        Array.from({ length: pages }, (_, i) =>
          ask('/search3', {
            query: '""',
            // These, too, as the server has them (LibraryDb.addSongs).
            artistCount: moreArtists ? PAGE : 0,
            artistOffset: from + i * PAGE,
            albumCount: from + i * PAGE < albums ? PAGE : 0,
            albumOffset: from + i * PAGE,
            songCount: PAGE,
            songOffset: from + i * PAGE,
          }),
        ),
      )
      for (const [i, { body }] of answers.entries()) {
        const r = good(
          '/search3',
          await write('addSongs', body, from + i * PAGE),
        )
        empty = r.listed ? 0 : empty + 1
        read = r.read
        if (r.artists < PAGE) moreArtists = false
      }
      offset += pages * PAGE
      deps.progress({ kind: 'reading', songs: read, of: expected })
    }
    return read
  }

  // ---- when ----

  async function check(all: boolean): Promise<Outcome> {
    const server = await scanStatus()
    const s = deps.state()
    const plan = rules.plan({
      stored: s && {
        serverVersion: s.serverVersion,
        lastScan: s.lastScan,
        songs: s.songs,
        msSinceFullRead: now() - s.fullReadAt,
      },
      server,
      unmetered: true,
      reload: all,
    })
    if (plan === 'wait') return 'scanning'
    if (plan === 'full') return full(server)
    const parts = [await likes(), await playlists(), await listens()]
    if (
      s &&
      rules.lookAtCovers({
        looksLeft: s.coversLeft,
        scannedSince: server.lastScan !== s.coversScan,
        msSinceLook: now() - s.coversAt,
      })
    )
      parts.push(await covers(server.lastScan))
    await write('checked', now())
    const read = deps.state()
    if (read) deps.setState({ ...read, checkedAt: now() })
    await deps.changed({
      rows: parts.reduce((n, c) => n + c.rows, 0),
      songs: parts.flatMap((c) => c.songs),
    })
    return 'done'
  }

  async function run() {
    let scans = 0
    let failures = 0
    for (;;) {
      again = false
      const all = reload
      lastCheckAt = now()
      if (!deps.serverAnswers()) break
      deps.progress({ kind: 'checking' })
      let outcome: Outcome
      try {
        outcome = await check(all)
      } catch (error) {
        if (stopped || error instanceof Stopped) return
        deps.log(`reading the library stopped: ${error}`)
        outcome = 'failed'
      }
      if (outcome === 'done' && !again) reload = false
      deps.progress({
        kind:
          outcome === 'done'
            ? 'idle'
            : outcome === 'scanning'
              ? 'serverScans'
              : 'failed',
      })
      const ms =
        outcome === 'scanning'
          ? SCAN_WAITS[Math.min(scans++, SCAN_WAITS.length - 1)]
          : outcome === 'failed'
            ? FAILED_WAITS[failures++]
            : undefined
      if (again) continue
      if (ms === undefined) return
      // Something asks for a look meanwhile: not a moment longer.
      const woken = new Promise<void>((r) => {
        wake = r
      })
      await Promise.race([wait(ms), woken])
      wake = null
      if (stopped) return
    }
    deps.progress({ kind: 'idle' })
  }

  function begin(work: () => Promise<void>) {
    running = work().finally(() => {
      running = null
      // Asked for while only the covers were looked at.
      const asked = quiet && again && !stopped
      quiet = false
      if (asked) begin(run)
    })
  }

  function event(event: rules.SyncEvent) {
    if (stopped) return
    // Between two tries after a failure nothing is read: no reason to wait on.
    if (event === 'serverBack' && wake) {
      again = true
      wake()
      return
    }
    const decision = rules.start({
      event,
      msSinceLastCheck: lastCheckAt === null ? null : now() - lastCheckAt,
      serverAnswers: deps.serverAnswers(),
      running: running !== null && !quiet,
    })
    if (decision === 'skip') return
    if (event === 'reload') reload = true
    if (decision === 'checkAfter' || quiet) {
      again = true
      wake?.()
      return
    }
    begin(run)
  }

  return {
    event,
    /** The server's last scan is another one than that of the last read. */
    async scannedSince() {
      const server = await scanStatus()
      const s = deps.state()
      return !server.scanning && s !== null && server.lastScan !== s.lastScan
    },
    /** The stored library is gone: read it again as soon as possible. */
    forget() {
      lastCheckAt = null
      event('appOpened')
    },
    /** Until nothing is being read and nothing waits. */
    async idle() {
      while (running) await running
    },
    stop() {
      stopped = true
      wake?.()
    },
    likes,
    playlists,
    listens,
    album,
    ask,
  }
}

export type LibrarySync = ReturnType<typeof createSync>
