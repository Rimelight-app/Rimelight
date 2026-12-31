import { rmSync, statSync } from 'node:fs'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import {
  computeStats,
  type LibraryStats,
  type StatsSong,
  statsFields,
} from '../../../../src/utils/libraryStats.ts'
import { normalized, searchPlan } from './search-text.ts'

/**
 * The library of one account on this computer (docs/library.md): one SQLite
 * file. Pure node, no Electron: worker.ts runs it on a thread of its own and
 * the checks run it as it is (tools/dev-rig/library-db-unit.mjs).
 *
 * Every song, album and artist is kept as the server sent it (`data`), without
 * the four things that change by listening and liking; those have columns.
 * Lists go out as JSON text, so nothing is built only to be copied.
 */

/** Another number: the file is thrown away and read again. */
const SCHEMA = 1

const TABLES = `
CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;
CREATE TABLE song (
  n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, pos INTEGER NOT NULL,
  albumId TEXT, year INTEGER, starred TEXT, rating INTEGER, plays INTEGER,
  played TEXT, data TEXT NOT NULL);
CREATE INDEX song_pos ON song (pos);
CREATE INDEX song_album ON song (albumId);
CREATE INDEX song_starred ON song (starred) WHERE starred IS NOT NULL;
CREATE TABLE album (
  n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, pos INTEGER NOT NULL,
  artistPos INTEGER, row INTEGER, people TEXT, name TEXT, songCount INTEGER, created TEXT, date TEXT,
  releaseDate TEXT, minYear INTEGER, maxYear INTEGER, starred TEXT,
  rating INTEGER, plays INTEGER, played TEXT, data TEXT NOT NULL);
CREATE INDEX album_pos ON album (pos);
CREATE INDEX album_created ON album (created);
CREATE TABLE artist (
  n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, pos INTEGER, starred TEXT,
  data TEXT NOT NULL);
CREATE TABLE album_artist (
  artistId TEXT, role INTEGER, albumId TEXT,
  PRIMARY KEY (artistId, role, albumId)) WITHOUT ROWID;
CREATE TABLE album_genre (
  genre TEXT COLLATE NOCASE, albumId TEXT,
  PRIMARY KEY (genre, albumId)) WITHOUT ROWID;
CREATE TABLE song_genre (
  genre TEXT COLLATE NOCASE, songId TEXT,
  PRIMARY KEY (genre, songId)) WITHOUT ROWID;
CREATE TABLE playlist (
  id TEXT PRIMARY KEY, pos INTEGER, changed TEXT, songCount INTEGER,
  validUntil TEXT, data TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE playlist_song (
  playlistId TEXT, position INTEGER, songId TEXT,
  PRIMARY KEY (playlistId, position)) WITHOUT ROWID;
-- What the tables can't know: an artist's albums as the server lists them.
CREATE TABLE kept (key TEXT PRIMARY KEY, ids TEXT) WITHOUT ROWID;
CREATE VIRTUAL TABLE song_fts USING fts5 (
  title, album, artist, albumArtist, participants, normalized,
  content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE album_fts USING fts5 (
  name, albumArtist, people, normalized,
  content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE artist_fts USING fts5 (
  name, normalized,
  content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');
`

/** What is read goes here first, into a file of its own (`stage`). */
const STAGE = `
CREATE TABLE stage.song (
  id TEXT PRIMARY KEY, pos INTEGER, albumId TEXT, year INTEGER, starred TEXT,
  rating INTEGER, plays INTEGER, played TEXT, data TEXT, title TEXT,
  album TEXT, artist TEXT, albumArtist TEXT, participants TEXT,
  normalized TEXT);
CREATE INDEX stage.song_album ON song (albumId);
CREATE TABLE stage.album (
  id TEXT PRIMARY KEY, pos INTEGER, artistPos INTEGER, row INTEGER,
  people TEXT, name TEXT,
  songCount INTEGER, created TEXT, date TEXT, releaseDate TEXT,
  minYear INTEGER, maxYear INTEGER, starred TEXT, rating INTEGER,
  plays INTEGER, played TEXT, data TEXT, albumArtist TEXT, normalized TEXT);
CREATE TABLE stage.people (
  albumId TEXT, name TEXT, PRIMARY KEY (albumId, name)) WITHOUT ROWID;
CREATE TABLE stage.artist (
  id TEXT PRIMARY KEY, pos INTEGER, starred TEXT, data TEXT, name TEXT,
  normalized TEXT);
CREATE TABLE stage.album_artist (
  artistId TEXT, role INTEGER, albumId TEXT,
  PRIMARY KEY (artistId, role, albumId)) WITHOUT ROWID;
CREATE TABLE stage.album_genre (
  genre TEXT COLLATE NOCASE, albumId TEXT,
  PRIMARY KEY (genre, albumId)) WITHOUT ROWID;
CREATE TABLE stage.song_genre (
  genre TEXT COLLATE NOCASE, songId TEXT,
  PRIMARY KEY (genre, songId)) WITHOUT ROWID;
`

/** Navidrome's weights for the columns there are here (sql_search_fts.go). */
const RANK = {
  song: 'bm25(song_fts, 10.0, 5.0, 3.0, 3.0, 2.0, 1.0)',
  album: 'bm25(album_fts, 10.0, 3.0, 2.0, 1.0)',
  artist: 'bm25(artist_fts, 10.0, 10.0)',
}

const OWN_ALBUM = 0
const ON_A_SONG = 1

type Json = Record<string, unknown>
type Row = Record<string, string | number | null>

export interface LibraryState {
  serverVersion: string | null
  /** The server's last scan, at the time of the last full read. */
  lastScan: string | null
  /** As getScanStatus counted them then. */
  songs: number
  fullReadAt: number
  checkedAt: number
  /** An artist's page also lists albums they only perform on. */
  participations: boolean
  /** Looks at the covers that are left, since which scan, and the last one. */
  coversLeft: number
  coversScan: string | null
  coversAt: number
}

/** A like or rating made here that a read may not know yet. */
export interface Edit {
  id: string
  /** The time of the like; null: taken back; left out: not changed. */
  starred?: string | null
  rating?: number
}

interface ListQuery {
  type: string
  size: number
  offset: number
  genre?: string
  fromYear?: number
  toYear?: number
}

interface SearchQuery {
  query: string
  artistCount: number
  artistOffset: number
  albumCount: number
  albumOffset: number
  songCount: number
  songOffset: number
}

/** What a change did: open pages are told only if something did change. */
export interface Changes {
  /** Rows that are different, new or gone. */
  rows: number
  /** Likes and ratings of songs that changed elsewhere (for the queue). */
  songs: { id: string; starred: string | null; rating: number }[]
}

/** An answer of the server, looked into on this thread. */
export interface Answer {
  ok: boolean
  /** Subsonic's error code when it isn't ok; -1: not an answer at all. */
  code: number
  serverVersion: string | null
}

const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
const int = (v: unknown) => (typeof v === 'number' ? Math.trunc(v) : 0)
const list = (v: unknown) => (Array.isArray(v) ? (v as Json[]) : [])

/**
 * A server time as text that sorts by when it was: in UTC, always with nine
 * digits (the server's own leaves out zeros at the end and names its zone).
 */
function timeKey(time: unknown): string | null {
  if (typeof time !== 'string' || !time) return null
  const ms = Date.parse(time)
  if (Number.isNaN(ms)) return '0'
  const fraction = /\.(\d+)/.exec(time)?.[1] ?? ''
  return `${new Date(ms).toISOString().slice(0, 19)}.${fraction.padEnd(9, '0').slice(0, 9)}`
}

/** "2024-03-07" as Navidrome keeps it, from {year, month, day}. */
function itemDate(v: unknown) {
  const d = (v ?? {}) as { year?: number; month?: number; day?: number }
  if (!d.year) return ''
  const two = (n: number) => String(n).padStart(2, '0')
  return [
    String(d.year),
    d.month && two(d.month),
    d.month && d.day && two(d.day),
  ]
    .filter(Boolean)
    .join('-')
}

const names = (people: unknown) =>
  list(people).map((p) => String((p as Json).name ?? ''))

/** What changes by itself has columns; the rest is kept as it came. */
function split(o: Json) {
  // An artist's picture address names the server; nobody uses it.
  const {
    starred,
    userRating,
    playCount,
    played,
    artistImageUrl: _,
    ...rest
  } = o
  // The server lists them in another order every time.
  if (Array.isArray(rest.roles)) rest.roles = [...rest.roles].sort()
  return {
    starred: text(starred),
    rating: int(userRating),
    plays: int(playCount),
    played: text(played),
    data: JSON.stringify(rest),
  }
}

/** The same with another cover, or none, where the server puts it. */
function withCover(data: string, cover: string | null, next: string) {
  const { coverArt: _, ...o } = JSON.parse(data) as Json
  const out: Json = {}
  for (const [k, v] of Object.entries(o)) {
    if (k === next && cover) out.coverArt = cover
    out[k] = v
  }
  if (cover) out.coverArt = cover
  return JSON.stringify(out)
}

/** The JSON of a row as the server would send it now. */
function whole(r: Row, more = ''): string {
  let end = more
  if (r.starred) end += `,"starred":${JSON.stringify(r.starred)}`
  if (r.rating) end += `,"userRating":${r.rating}`
  // An album without a rating says so, a song leaves it out.
  if (r.stars !== undefined) end += `,"userRating":${r.stars ?? 0}`
  if (r.plays) end += `,"playCount":${r.plays}`
  if (r.played) end += `,"played":${JSON.stringify(r.played)}`
  const data = r.data as string
  return end ? `${data.slice(0, -1)}${end}}` : data
}
const wholeList = (rows: Row[]) => `[${rows.map((r) => whole(r)).join(',')}]`

const SONG = 's.data, s.starred, s.rating, s.plays, s.played'
const ALBUM = 'a.data, a.starred, a.rating AS stars, a.plays, a.played'
const ARTIST = 'r.data, r.starred'
/** An album's songs in the server's order (its "album" sort). */
const IN_ALBUM = `coalesce(s.data ->> 'discNumber', 0),
  coalesce(s.data ->> 'track', 0), s.data ->> 'artist' COLLATE NOCASE,
  s.data ->> 'title', s.id`
/** Artist pages and years (Navidrome's max_year sort). */
const BY_DATE = (d: string) =>
  `CASE WHEN a.date <> '' THEN a.date ELSE CAST(a.maxYear AS TEXT) END ${d},
   a.releaseDate ${d}, a.name COLLATE NOCASE ${d}, a.pos ${d}`

export class LibraryDb {
  private db: DatabaseSync
  private statements = new Map<string, StatementSync>()
  /** A full read is under way: its file is there. */
  private staged = false
  /** Where `stage.` points: a full read's file, or one album in memory. */
  private at: 'stage' | 'one' = 'stage'
  /** The last Statistics, for as long as nothing changed. */
  private stats: { version: string; value: LibraryStats } | null = null

  readonly file: string
  private readonly mode: 'read' | 'write'

  constructor(file: string, mode: 'read' | 'write') {
    this.file = file
    this.mode = mode
    this.db = new DatabaseSync(file)
    try {
      this.prepare()
    } catch (error) {
      // Windows can't delete a file that is still open.
      this.close()
      throw error
    }
  }

  private prepare() {
    this.db.exec(
      'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 10000; PRAGMA cache_size = -4000',
    )
    this.db.function('time_key', { deterministic: true }, timeKey)
    this.db.function('day_key', { deterministic: true }, dayKey)
    const version = this.one<{ user_version: number }>('PRAGMA user_version')
    if (version?.user_version === SCHEMA) return
    const used = this.one(
      "SELECT 1 AS x FROM sqlite_schema WHERE name = 'state'",
    )
    if (used || this.mode === 'read')
      throw new Error('another version of the library')
    this.inOneStep(() =>
      this.db.exec(`${TABLES} PRAGMA user_version = ${SCHEMA}`),
    )
  }

  close() {
    this.statements.clear()
    try {
      if (this.staged) this.dropStage()
      // One file is left, not three.
      if (this.mode === 'write') this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    } catch {}
    this.db.close()
  }

  private sql(text: string) {
    return this.at === 'stage' ? text : text.replaceAll('stage.', `${this.at}.`)
  }
  private statement(written: string) {
    const sql = this.sql(written)
    let s = this.statements.get(sql)
    if (!s) {
      s = this.db.prepare(sql)
      this.statements.set(sql, s)
    }
    return s
  }
  private all<T = Row>(sql: string, ...values: (string | number | null)[]) {
    return this.statement(sql).all(...values) as T[]
  }
  private one<T = Row>(sql: string, ...values: (string | number | null)[]) {
    return this.statement(sql).get(...values) as T | undefined
  }
  private run(sql: string, ...values: (string | number | null)[]) {
    return Number(this.statement(sql).run(...values).changes)
  }
  private count(sql: string, ...values: (string | number | null)[]) {
    return Number(Object.values(this.one(sql, ...values) ?? { n: 0 })[0] ?? 0)
  }

  private inOneStep<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = work()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {}
      throw error
    }
  }

  // ---- what pages read ----

  state(): LibraryState | null {
    const rows = this.all<{ key: string; value: string }>('SELECT * FROM state')
    const v = Object.fromEntries(rows.map((r) => [r.key, r.value]))
    if (!v.fullReadAt) return null
    return {
      serverVersion: v.serverVersion || null,
      lastScan: v.lastScan || null,
      songs: Number(v.songs),
      fullReadAt: Number(v.fullReadAt),
      checkedAt: Number(v.checkedAt),
      participations: v.participations === 'true',
      coversLeft: Number(v.coversLeft ?? 0),
      coversScan: v.coversScan || null,
      coversAt: Number(v.coversAt ?? 0),
    }
  }

  /**
   * The one song with this artist and title ("artist:title"), for each of
   * `names`. None or several (a studio and a live version): not in the answer.
   */
  onlySongsCalled(names: string[]) {
    return this.all<{ name: string; id: string; duration: number | null }>(
      `SELECT name, id, duration FROM (
         SELECT id, json_extract(data, '$.duration') AS duration,
           coalesce(json_extract(data, '$.artist'), '') || ':' ||
           coalesce(json_extract(data, '$.title'), '') AS name FROM song)
       WHERE name IN (SELECT value FROM json_each(?))
       GROUP BY name HAVING count(*) = 1`,
      JSON.stringify(names),
    )
  }

  songCount() {
    return this.count('SELECT count(*) FROM song')
  }

  size() {
    return ['', '-wal'].reduce((sum, end) => {
      try {
        return sum + statSync(this.file + end).size
      } catch {
        return sum
      }
    }, 0)
  }

  albums(q: ListQuery): { list: string; count: number } {
    const page = 'LIMIT ? OFFSET ?'
    const some = (
      where: string,
      order: string,
      ...values: (string | number)[]
    ) => ({
      list: wholeList(
        this.all(
          `SELECT ${ALBUM} FROM album a ${where} ORDER BY ${order} ${page}`,
          ...values,
          q.size,
          q.offset,
        ),
      ),
      count: this.count(`SELECT count(*) FROM album a ${where}`, ...values),
    })
    switch (q.type) {
      case 'newest':
        return some('', 'a.created DESC, a.id DESC')
      case 'recent':
        return some(
          'WHERE a.played IS NOT NULL',
          `${KEY('a.played')} DESC, a.row`,
        )
      case 'frequent':
        return some('WHERE a.plays > 0', 'a.plays DESC, a.row')
      case 'starred':
        return some(
          'WHERE a.starred IS NOT NULL',
          `${KEY('a.starred')} DESC, a.row`,
        )
      case 'random':
        return some('', 'random()')
      case 'alphabeticalByArtist':
        return some('', 'a.artistPos, a.pos')
      case 'byGenre':
        return some(
          'WHERE a.id IN (SELECT albumId FROM album_genre WHERE genre = ?)',
          'a.pos',
          q.genre ?? '',
        )
      case 'byYear': {
        const from = q.fromYear ?? 0
        const to = q.toYear ?? 9999
        const [a, b] = from > to ? [to, from] : [from, to]
        return some(
          'WHERE (a.minYear BETWEEN ? AND ?) OR (a.maxYear BETWEEN ? AND ?)',
          BY_DATE(from > to ? 'DESC' : 'ASC'),
          a,
          b,
          a,
          b,
        )
      }
      default:
        return some('', 'a.pos')
    }
  }

  /**
   * Albums that were liked once and not heard for long (Home, 0.8.2): with a
   * heart, with 4 or 5 stars, or heard at least twice. `before`: not played
   * since then; the next one counts if that gives fewer than `least`. The same
   * ones all day, others on another day.
   */
  rediscover(q: {
    day: string
    before: string[]
    least: number
    size: number
  }): string {
    for (const before of q.before) {
      const found = this.all(
        `SELECT ${ALBUM} FROM album a
         WHERE a.plays > 0 AND a.played IS NOT NULL AND a.songCount > 0
           AND (a.starred IS NOT NULL OR a.rating >= 4
             OR a.plays >= 2 * a.songCount)
           AND ${KEY('a.played')} < ${KEY('?')}
         ORDER BY day_key(a.id, ?), a.id LIMIT ?`,
        before,
        q.day,
        q.size,
      )
      if (found.length >= q.least) return wholeList(found)
    }
    return '[]'
  }

  /** With its songs; null when it isn't known here. */
  album(id: string): string | null {
    const row = this.one(`SELECT ${ALBUM} FROM album a WHERE a.id = ?`, id)
    if (!row) return null
    const songs = this.all(
      `SELECT ${SONG} FROM song s WHERE s.albumId = ? ORDER BY ${IN_ALBUM}`,
      id,
    )
    return whole(row, `,"song":${wholeList(songs)}`)
  }

  artists(): string {
    return wholeList(
      this.all(
        `SELECT ${ARTIST} FROM artist r WHERE r.pos IS NOT NULL ORDER BY r.pos`,
      ),
    )
  }

  /** With their albums; null when they aren't known here. */
  artist(id: string): string | null {
    const row = this.one(
      `SELECT ${ARTIST}, r.pos FROM artist r WHERE r.id = ?`,
      id,
    )
    if (!row) return null
    const kept = this.one<{ ids: string }>(
      'SELECT ids FROM kept WHERE key = ?',
      `artist:${id}`,
    )
    // Not in the server's list (a guest on a song): only it knows the page.
    if (!kept && row.pos === null) return null
    const albums = kept
      ? this.all(
          `SELECT ${ALBUM} FROM json_each(?) k JOIN album a ON a.id = k.value ORDER BY k.key`,
          kept.ids,
        )
      : this.all(
          `SELECT ${ALBUM} FROM album a WHERE a.id IN
             (SELECT albumId FROM album_artist WHERE artistId = ? AND role <= ?)
           ORDER BY ${BY_DATE('ASC')}`,
          id,
          this.state()?.participations ? ON_A_SONG : OWN_ALBUM,
        )
    return whole(row, `,"album":${wholeList(albums)}`)
  }

  songs(size: number, offset: number): string {
    return wholeList(
      this.all(
        `SELECT ${SONG} FROM song s ORDER BY s.pos LIMIT ? OFFSET ?`,
        size,
        offset,
      ),
    )
  }

  song(id: string): string | null {
    const row = this.one(`SELECT ${SONG} FROM song s WHERE s.id = ?`, id)
    return row ? whole(row) : null
  }

  songsByGenre(genre: string, size: number, offset: number): string {
    return wholeList(
      this.all(
        `SELECT ${SONG} FROM song_genre g JOIN song s ON s.id = g.songId
         WHERE g.genre = ? ORDER BY s.pos LIMIT ? OFFSET ?`,
        genre,
        size,
        offset,
      ),
    )
  }

  randomSongs(q: {
    size: number
    genre?: string
    fromYear?: number
    toYear?: number
  }): string {
    return wholeList(
      this.all(
        `SELECT ${SONG} FROM song s WHERE s.n IN (
           SELECT n FROM song WHERE (?1 = '' OR id IN (SELECT songId FROM song_genre WHERE genre = ?1))
             AND (?2 = 0 OR year >= ?2) AND (?3 = 0 OR year <= ?3)
           ORDER BY random() LIMIT ?4) ORDER BY random()`,
        q.genre ?? '',
        q.fromYear ?? 0,
        q.toYear ?? 0,
        q.size,
      ),
    )
  }

  genres(): string {
    return (
      this.one<{ value: string }>(
        "SELECT value FROM state WHERE key = 'genres'",
      )?.value ?? '[]'
    )
  }

  playlists(): string {
    return `[${this.all<{ data: string }>(
      'SELECT data FROM playlist ORDER BY pos',
    )
      .map((r) => r.data)
      .join(',')}]`
  }

  /**
   * The playlist and its songs in groups, so a very long one is unpacked in
   * steps. Null: not known, or it has songs that aren't (new on the server).
   */
  playlist(id: string): { head: string; songs: string[] } | null {
    const row = this.one<{ data: string }>(
      'SELECT data FROM playlist WHERE id = ?',
      id,
    )
    if (!row) return null
    const rows = this.all(
      `SELECT ${SONG} FROM playlist_song p LEFT JOIN song s ON s.id = p.songId
       WHERE p.playlistId = ? ORDER BY p.position`,
      id,
    )
    if (rows.some((r) => r.data === null)) return null
    const songs: string[] = []
    for (let i = 0; i < rows.length; i += GROUP)
      songs.push(wholeList(rows.slice(i, i + GROUP)))
    return { head: row.data, songs }
  }

  /** Only which songs are in it, in order. Null: not known. */
  playlistIds(id: string): string[] | null {
    if (!this.one('SELECT 1 FROM playlist WHERE id = ?', id)) return null
    return this.all<{ songId: string }>(
      'SELECT songId FROM playlist_song WHERE playlistId = ? ORDER BY position',
      id,
    ).map((r) => r.songId)
  }

  starred(): { artist: string; album: string; song: string } {
    return {
      artist: wholeList(
        this.all(
          `SELECT ${ARTIST} FROM artist r WHERE r.starred IS NOT NULL ORDER BY ${KEY('r.starred')} DESC`,
        ),
      ),
      album: wholeList(
        this.all(
          `SELECT ${ALBUM} FROM album a WHERE a.starred IS NOT NULL ORDER BY ${KEY('a.starred')} DESC`,
        ),
      ),
      song: wholeList(
        this.all(
          `SELECT ${SONG} FROM song s WHERE s.starred IS NOT NULL ORDER BY ${KEY('s.starred')} DESC`,
        ),
      ),
    }
  }

  /** The same songs, albums and artists as search3, in the same order. */
  search(q: SearchQuery): { artist: string; album: string; song: string } {
    const plan = searchPlan(q.query)
    const find = (
      what: 'song' | 'album' | 'artist',
      alias: string,
      columns: string,
      size: number,
      offset: number,
    ) => {
      if (!size || plan.kind === 'none') return '[]'
      const name = what === 'song' ? 'title' : 'name'
      if (plan.kind === 'like') {
        // The server looks in its text of a row; here that is the names in it.
        const where = plan.words
          .map(
            () =>
              `(${LIKE_IN[what].map((c) => `coalesce(${alias}.data ->> '${c}', '') LIKE ? ESCAPE '\\'`).join(' OR ')})`,
          )
          .join(' AND ')
        return wholeList(
          this.all(
            `SELECT ${columns} FROM ${what} ${alias} WHERE ${where}
             ORDER BY ${alias}.data ->> '${name}' COLLATE NOCASE LIMIT ? OFFSET ?`,
            ...plan.words.flatMap((w) =>
              LIKE_IN[what].map(() => `%${w.replace(/[\\%_]/g, '\\$&')}%`),
            ),
            size,
            offset,
          ),
        )
      }
      return wholeList(
        this.all(
          `SELECT ${columns} FROM ${what}_fts JOIN ${what} ${alias} ON ${alias}.n = ${what}_fts.rowid
           WHERE ${what}_fts MATCH ?
           ORDER BY ${RANK[what]}, ${alias}.data ->> '${name}' COLLATE NOCASE LIMIT ? OFFSET ?`,
          plan.expression,
          size,
          offset,
        ),
      )
    }
    return {
      artist: find('artist', 'r', ARTIST, q.artistCount, q.artistOffset),
      album: find('album', 'a', ALBUM, q.albumCount, q.albumOffset),
      song: find('song', 's', SONG, q.songCount, q.songOffset),
    }
  }

  /** Statistics, counted on this thread. */
  statistics(): LibraryStats {
    const version = String(
      this.one<{ data_version: number }>('PRAGMA data_version')?.data_version,
    )
    if (this.stats?.version === version) return this.stats.value
    const songs: StatsSong[] = []
    for (const r of this.db
      .prepare(`SELECT ${SONG} FROM song s ORDER BY s.pos`)
      .iterate() as Iterable<Row>) {
      const s = JSON.parse(r.data as string)
      s.playCount = r.plays || undefined
      s.played = r.played ?? undefined
      songs.push(statsFields(s))
    }
    const value = computeStats(songs)
    this.stats = { version, value }
    return value
  }

  // ---- a read of the server ----

  /** The server's answer as it came over the line. */
  private open(body: Uint8Array): Answer & { data: Json } {
    let data: Json | undefined
    try {
      data = JSON.parse(
        Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString(
          'utf8',
        ),
      )['subsonic-response']
    } catch {}
    if (!data) return { ok: false, code: -1, serverVersion: null, data: {} }
    return {
      ok: data.status === 'ok',
      code: int((data.error as Json | undefined)?.code),
      serverVersion: text(data.serverVersion),
      data,
    }
  }

  private detach(name: 'stage' | 'one') {
    for (const sql of [...this.statements.keys()])
      if (sql.includes(`${name}.`)) this.statements.delete(sql)
    this.db.exec(`DETACH ${name}`)
  }

  private dropStage() {
    this.detach('stage')
    this.staged = false
    for (const end of ['', '-journal', '-wal', '-shm'])
      rmSync(`${this.file}.read${end}`, { force: true })
  }

  /** A read starts: whatever an earlier one left is gone. */
  begin() {
    if (this.staged) this.dropStage()
    for (const end of ['', '-journal', '-wal', '-shm'])
      rmSync(`${this.file}.read${end}`, { force: true })
    this.db.prepare('ATTACH ? AS stage').run(`${this.file}.read`)
    this.staged = true
    this.db.exec(
      `PRAGMA stage.journal_mode = OFF; PRAGMA stage.synchronous = OFF; ${STAGE}`,
    )
  }

  /** The read is given up. */
  discard() {
    if (this.staged) this.dropStage()
  }

  private stageAlbum(a: Json, pos: number) {
    const id = String(a.id)
    const { song: _, ...own } = a
    const s = split(own)
    const people = names(a.artists)
    const added = this.run(
      `INSERT OR IGNORE INTO stage.album VALUES (?,?,NULL,NULL,NULL,?,?,?,?,?,0,0,?,?,?,?,?,?,?)`,
      id,
      pos,
      String(a.name ?? ''),
      int(a.songCount),
      timeKey(a.created),
      itemDate(a.originalReleaseDate),
      itemDate(a.releaseDate),
      s.starred,
      s.rating,
      s.plays,
      s.played,
      s.data,
      String(a.displayArtist || a.artist || ''),
      normalized(String(a.name ?? ''), text(a.artist) ?? undefined),
    )
    if (!added) return
    this.stagePeople(id, people)
    const ids = list(a.artists).map((p) => text(p.id))
    for (const artist of ids.length ? ids : [text(a.artistId)])
      if (artist)
        this.run(
          'INSERT OR IGNORE INTO stage.album_artist VALUES (?,?,?)',
          artist,
          OWN_ALBUM,
          id,
        )
    const genres = list(a.genres).map((g) => text(g.name))
    for (const genre of genres.length ? genres : [text(a.genre)])
      if (genre)
        this.run(
          'INSERT OR IGNORE INTO stage.album_genre VALUES (?,?)',
          genre,
          id,
        )
  }

  private stageSong(o: Json, pos: number) {
    const id = String(o.id)
    const s = split(o)
    const people = [
      ...new Set([
        ...names(o.artists),
        ...names(o.albumArtists),
        ...list(o.contributors).map((c) =>
          String((c.artist as Json | undefined)?.name ?? ''),
        ),
      ]),
    ]
    const title = String(o.title ?? '')
    const artist = String(o.displayArtist || o.artist || '')
    const albumArtist = String(o.displayAlbumArtist ?? '')
    const added = this.run(
      `INSERT OR IGNORE INTO stage.song VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      pos,
      text(o.albumId),
      int(o.year),
      s.starred,
      s.rating,
      s.plays,
      s.played,
      s.data,
      title,
      String(o.album ?? ''),
      artist,
      albumArtist,
      people.join(' '),
      normalized(title, String(o.album ?? ''), artist, albumArtist),
    )
    if (!added) return
    const genres = list(o.genres).map((g) => text(g.name))
    for (const genre of genres.length ? genres : [text(o.genre)])
      if (genre)
        this.run(
          'INSERT OR IGNORE INTO stage.song_genre VALUES (?,?)',
          genre,
          id,
        )
    if (!text(o.albumId)) return
    this.stagePeople(String(o.albumId), people)
    const ids = list(o.artists).map((p) => text(p.id))
    for (const who of ids.length ? ids : [text(o.artistId)])
      if (who)
        this.run(
          'INSERT OR IGNORE INTO stage.album_artist VALUES (?,?,?)',
          who,
          ON_A_SONG,
          String(o.albumId),
        )
  }

  /** Everybody on an album: search finds it by them. */
  private stagePeople(album: string, people: string[]) {
    for (const name of people)
      if (name)
        this.run('INSERT OR IGNORE INTO stage.people VALUES (?,?)', album, name)
  }

  private stageArtist(a: Json, pos: number | null) {
    const { album: _, ...own } = a
    const s = split(own)
    const name = String(a.name ?? '')
    this.run(
      'INSERT OR IGNORE INTO stage.artist VALUES (?,?,?,?,?,?)',
      String(a.id),
      pos,
      s.starred,
      s.data,
      name,
      normalized(name),
    )
  }

  /** One page of getAlbumList2; `byArtist`: only the order is taken. */
  addAlbums(body: Uint8Array, offset: number, byArtist: boolean) {
    const { data, ...answer } = this.open(body)
    const albums = list((data.albumList2 as Json | undefined)?.album)
    this.inOneStep(() => {
      albums.forEach((a, i) => {
        if (byArtist)
          this.run(
            'UPDATE stage.album SET artistPos = ? WHERE id = ?',
            offset + i,
            String(a.id),
          )
        else this.stageAlbum(a, offset + i)
      })
    })
    return {
      ...answer,
      listed: albums.length,
      read: this.count('SELECT count(*) FROM stage.album'),
      songs: this.count('SELECT coalesce(sum(songCount), 0) FROM stage.album'),
    }
  }

  /**
   * One page of search3 with an empty query. Its albums and artists come from
   * the same place: the albums in the order in which the server has them (that
   * decides between two played equally often), and also those artists its own
   * list leaves out: guests on a song.
   */
  addSongs(body: Uint8Array, offset: number) {
    const { data, ...answer } = this.open(body)
    const found = (data.searchResult3 ?? {}) as Json
    const songs = list(found.song)
    const artists = list(found.artist)
    this.inOneStep(() => {
      list(found.album).forEach((a, i) => {
        this.run(
          'UPDATE stage.album SET row = ? WHERE id = ?',
          offset + i,
          String(a.id),
        )
      })
      for (const a of artists) this.stageArtist(a, null)
      songs.forEach((s, i) => {
        this.stageSong(s, offset + i)
      })
    })
    return {
      ...answer,
      listed: songs.length,
      artists: artists.length,
      read: this.count('SELECT count(*) FROM stage.song'),
    }
  }

  /** The songs are read once more. */
  dropSongs() {
    this.db.exec(
      `DELETE FROM stage.song; DELETE FROM stage.song_genre; DELETE FROM stage.people; DELETE FROM stage.album_artist WHERE role = ${ON_A_SONG}`,
    )
  }

  addArtists(body: Uint8Array) {
    const { data, ...answer } = this.open(body)
    let pos = 0
    this.inOneStep(() => {
      for (const index of list((data.artists as Json | undefined)?.index))
        for (const a of list(index.artist)) this.stageArtist(a, pos++)
    })
    return { ...answer, listed: pos }
  }

  /**
   * What was read becomes the library, all of it or nothing (docs/library.md).
   * Whoever reads meanwhile sees the old one until the last moment.
   */
  finish(o: {
    genres: Uint8Array
    state: Omit<LibraryState, 'participations'>
    edits: Edit[]
  }): Changes & Answer {
    const { data: named, ...answer } = this.open(o.genres)
    if (!answer.ok) return { ...answer, rows: 0, songs: [] }
    const changes = this.inOneStep(() => {
      this.editStage(o.edits)
      const participations = this.participations()
      const c = this.merge('all')
      const before = this.state()
      this.db.exec('DELETE FROM kept')
      this.putState({
        ...o.state,
        participations,
        genres: JSON.stringify((named.genres as Json | undefined)?.genre ?? []),
      })
      // The first read: every page changes over from the server.
      if (!before) c.rows = Math.max(c.rows, 1)
      return c
    })
    this.dropStage()
    this.db.exec('PRAGMA optimize; PRAGMA wal_checkpoint(TRUNCATE)')
    return { ...answer, ...changes }
  }

  private editStage(edits: Edit[]) {
    for (const e of edits) {
      if (e.starred !== undefined)
        for (const t of ['song', 'album', 'artist'])
          this.run(
            `UPDATE stage.${t} SET starred = ? WHERE id = ?`,
            e.starred,
            e.id,
          )
      if (e.rating !== undefined)
        this.run(
          'UPDATE stage.song SET rating = ? WHERE id = ?',
          e.rating,
          e.id,
        )
    }
  }

  /** Do artist pages list more than own albums? The server's counts tell. */
  private participations() {
    const r = this.one<{ own: number; every: number }>(
      `SELECT sum(c = own) AS own, sum(c = every) AS every FROM (
         SELECT r.data ->> 'albumCount' AS c, sum(x.role = 0) AS own,
           count(DISTINCT x.albumId) AS every
         FROM stage.artist r JOIN stage.album_artist x ON x.artistId = r.id
         WHERE r.pos IS NOT NULL GROUP BY r.id HAVING own <> every)`,
    )
    return (r?.every ?? 0) > (r?.own ?? 0)
  }

  private putState(values: Record<string, unknown>) {
    for (const [key, value] of Object.entries(values))
      this.run(
        'INSERT INTO state VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        key,
        value === null || value === undefined ? '' : String(value),
      )
  }

  /**
   * Writes what differs between the stage and the library. `all`: what isn't
   * on the stage is gone; an album: only its songs are looked at.
   */
  private merge(scope: 'all' | { album: string }): Changes {
    const all = scope === 'all'
    const album = all ? '' : scope.album
    const first = all && this.songCount() === 0
    let rows = 0
    const songs: Changes['songs'] = []

    this.run(
      `UPDATE stage.album SET
         minYear = coalesce((SELECT min(year) FROM stage.song WHERE albumId = album.id AND year > 0), 0),
         maxYear = coalesce((SELECT max(year) FROM stage.song WHERE albumId = album.id AND year > 0), 0)`,
    )
    this.run(
      `UPDATE stage.album SET people =
         (SELECT group_concat(name, ' ') FROM stage.people WHERE albumId = album.id)`,
    )
    // Places in the whole list aren't known from one album.
    if (!all) {
      this.run(
        `UPDATE stage.song SET pos = coalesce((SELECT pos FROM main.song o WHERE o.id = song.id),
           (SELECT coalesce(max(pos), 0) + 1 FROM main.song) + pos)`,
      )
      this.run(
        `UPDATE stage.album SET (pos, artistPos, row) = (SELECT coalesce(max(o.pos), 0) + 1, coalesce(max(o.artistPos), 0) + 1, coalesce(max(o.row), 0) + 1 FROM main.album o)
         WHERE id NOT IN (SELECT id FROM main.album)`,
      )
      this.run(
        `UPDATE stage.album SET (pos, artistPos, row) = (SELECT o.pos, o.artistPos, o.row FROM main.album o WHERE o.id = album.id)
         WHERE id IN (SELECT id FROM main.album)`,
      )
    }

    const gone = (what: string, where = '') => {
      const ids = this.all<{ n: number }>(
        `SELECT n FROM main.${what} WHERE id NOT IN (SELECT id FROM stage.${what}) ${where}`,
      )
      for (const { n } of ids) {
        this.run(`DELETE FROM ${what}_fts WHERE rowid = ?`, n)
        this.run(`DELETE FROM main.${what} WHERE n = ?`, n)
      }
      rows += ids.length
    }
    /** New rows and rows whose text differs, then what changes by itself. */
    const write = (
      what: 'song' | 'album' | 'artist',
      fixed: string[],
      moving: string[],
      words: string[],
    ) => {
      const differs = (columns: string[]) =>
        columns.map((c) => `o.${c} IS NOT s.${c}`).join(' OR ')
      if (!first) {
        const texts = this.all<{ n: number }>(
          `SELECT o.n FROM stage.${what} s JOIN main.${what} o ON o.id = s.id
           WHERE ${differs(what === 'album' ? ['data', 'people'] : ['data'])}`,
        )
        for (const { n } of texts) {
          this.run(`DELETE FROM ${what}_fts WHERE rowid = ?`, n)
          this.run(
            `INSERT INTO ${what}_fts (rowid, ${words.join(', ')})
             SELECT o.n, ${words.map((w) => `s.${w}`).join(', ')}
             FROM stage.${what} s JOIN main.${what} o ON o.id = s.id WHERE o.n = ?`,
            n,
          )
        }
        if (what === 'song')
          songs.push(
            ...this.all<Changes['songs'][number]>(
              `SELECT s.id, s.starred, s.rating FROM stage.song s JOIN main.song o ON o.id = s.id
               WHERE (o.starred IS NULL) <> (s.starred IS NULL) OR o.rating IS NOT s.rating`,
            ),
          )
        const every = [...fixed, ...moving]
        const changed = this.run(
          `UPDATE main.${what} AS o SET ${every.map((c) => `${c} = s.${c}`).join(', ')}
           FROM stage.${what} s WHERE s.id = o.id AND (${differs(every)})`,
        )
        rows += changed
      }
      const columns = ['id', ...fixed, ...moving].join(', ')
      const last = this.count(`SELECT coalesce(max(n), 0) FROM main.${what}`)
      rows += this.run(
        `INSERT INTO main.${what} (${columns}) SELECT ${columns} FROM stage.${what}
         WHERE id NOT IN (SELECT id FROM main.${what}) ORDER BY pos`,
      )
      this.run(
        `INSERT INTO ${what}_fts (rowid, ${words.join(', ')})
         SELECT o.n, ${words.map((w) => `s.${w}`).join(', ')}
         FROM main.${what} o JOIN stage.${what} s ON s.id = o.id WHERE o.n > ?`,
        last,
      )
    }

    if (all) {
      gone('song')
      gone('album')
      gone('artist')
    } else gone('song', `AND albumId = ${quote(album)}`)
    write(
      'song',
      ['pos', 'albumId', 'year', 'data'],
      ['starred', 'rating', 'plays', 'played'],
      ['title', 'album', 'artist', 'albumArtist', 'participants', 'normalized'],
    )
    write(
      'album',
      [
        'pos',
        'artistPos',
        'row',
        'people',
        'name',
        'songCount',
        'created',
        'date',
        'releaseDate',
        'minYear',
        'maxYear',
        'data',
      ],
      ['starred', 'rating', 'plays', 'played'],
      ['name', 'albumArtist', 'people', 'normalized'],
    )
    if (all)
      write('artist', ['pos', 'data'], ['starred'], ['name', 'normalized'])

    const links = (table: string, key: string, scoped: string) => {
      const same = key
        .split(', ')
        .map((k) => `x.${k} = ${table}.${k}`)
        .join(' AND ')
      this.run(
        `DELETE FROM main.${table} WHERE NOT EXISTS (SELECT 1 FROM stage.${table} x WHERE ${same}) ${all ? '' : scoped}`,
      )
      this.run(
        `INSERT OR IGNORE INTO main.${table} SELECT * FROM stage.${table}`,
      )
    }
    links(
      'album_artist',
      'artistId, role, albumId',
      `AND albumId = ${quote(album)}`,
    )
    links('album_genre', 'genre, albumId', `AND albumId = ${quote(album)}`)
    links(
      'song_genre',
      'genre, songId',
      'AND songId IN (SELECT id FROM stage.song)',
    )
    return { rows, songs: songs.slice(0, 5000) }
  }

  // ---- a check: likes, playlists, listens ----

  /** getStarred2, with what was changed here since it was asked on top. */
  putStarred(body: Uint8Array, edits: Edit[]): Changes & Answer {
    const { data, ...answer } = this.open(body)
    if (!answer.ok) return { ...answer, rows: 0, songs: [] }
    const starred2 = (data.starred2 ?? {}) as Json
    const mine = new Set(
      edits.filter((e) => e.starred !== undefined).map((e) => e.id),
    )
    const rated = new Set(
      edits.filter((e) => e.rating !== undefined).map((e) => e.id),
    )
    let rows = 0
    const songs: Changes['songs'] = []
    this.inOneStep(() => {
      for (const what of ['song', 'album', 'artist'] as const) {
        const rating = what === 'artist' ? '0' : 'rating'
        const now = new Map(list(starred2[what]).map((o) => [String(o.id), o]))
        const had = new Map(
          this.all<{ id: string; starred: string; rating: number }>(
            `SELECT id, starred, ${rating} AS rating FROM ${what} WHERE starred IS NOT NULL`,
          ).map((r) => [r.id, r]),
        )
        const set = (id: string, at: string | null) =>
          this.run(`UPDATE ${what} SET starred = ? WHERE id = ?`, at, id)
        for (const [id, o] of now) {
          const at = text(o.starred)
          const old = had.get(id)
          const stars = int(o.userRating)
          if (!mine.has(id) && old?.starred !== at && set(id, at) && !old) {
            rows++
            if (what === 'song') songs.push({ id, starred: at, rating: stars })
          }
          if (
            what !== 'artist' &&
            !rated.has(id) &&
            this.run(
              `UPDATE ${what} SET rating = ? WHERE id = ? AND rating IS NOT ?`,
              stars,
              id,
              stars,
            )
          ) {
            rows++
            if (what === 'song') songs.push({ id, starred: at, rating: stars })
          }
        }
        for (const [id, old] of had)
          if (!now.has(id) && !mine.has(id)) {
            rows += set(id, null)
            if (what === 'song')
              songs.push({ id, starred: null, rating: old.rating })
          }
      }
    })
    return { ...answer, rows, songs }
  }

  /** The stored playlists, to be compared with the server's. */
  playlistStates() {
    return this.all<{
      id: string
      changed: string | null
      songCount: number
      validUntil: string | null
    }>('SELECT id, changed, songCount, validUntil FROM playlist')
  }

  /** Playlists that name a song the library doesn't have. */
  playlistsWithUnknown() {
    return this.all<{ id: string }>(
      'SELECT DISTINCT playlistId AS id FROM playlist_song WHERE songId NOT IN (SELECT id FROM song)',
    ).map((r) => r.id)
  }

  /** getPlaylists: which there are, and their names and numbers. */
  readPlaylists(body: Uint8Array) {
    const { data, ...answer } = this.open(body)
    const all = list((data.playlists as Json | undefined)?.playlist)
    return {
      ...answer,
      playlists: all.map((p) => ({
        id: String(p.id),
        changed: text(p.changed),
        created: text(p.created),
        songCount: int(p.songCount),
        validUntil: text(p.validUntil),
        data: JSON.stringify(p),
      })),
    }
  }

  /** getPlaylist, as one of readPlaylists' lists; with `songs`, their ids. */
  readPlaylist(body: Uint8Array, songs = false) {
    const { data, ...answer } = this.open(body)
    const none = { ids: [] as string[], readonly: false, list: null }
    if (!answer.ok || !data.playlist) return { ...answer, ...none }
    const { entry, ...p } = data.playlist as Json
    return {
      ...answer,
      ids: songs ? list(entry).map((s) => String(s.id)) : [],
      readonly: p.readonly === true,
      list: {
        id: String(p.id),
        changed: text(p.changed),
        created: text(p.created),
        songCount: int(p.songCount),
        validUntil: text(p.validUntil),
        data: JSON.stringify(p),
      },
    }
  }

  /**
   * Playlists as the server has them. `songs`: getPlaylist's answers for those
   * that were read; the others didn't change. One that no longer exists on the
   * server (it was deleted between the two questions) is left out.
   */
  putPlaylists(o: {
    lists: ReturnType<LibraryDb['readPlaylists']>['playlists']
    songs: Record<string, Uint8Array>
    /** Only these; the others stay as they are. */
    only?: boolean
  }): Changes {
    let rows = 0
    this.inOneStep(() => {
      const keep = new Set<string>()
      o.lists.forEach((p, i) => {
        let { data, changed, songCount, validUntil } = p
        const body = o.songs[p.id]
        if (!body) {
          // The list rounds the length in another way than the page.
          const had = this.one<{ data: string }>(
            'SELECT data FROM playlist WHERE id = ?',
            p.id,
          )
          const { duration } = JSON.parse(had?.data ?? '{}') as Json
          if (duration !== undefined)
            data = JSON.stringify({ ...JSON.parse(data), duration })
        } else {
          const answer = this.open(body)
          if (!answer.ok) return
          const { entry, ...head } = (answer.data.playlist ?? {}) as Json
          // A smart playlist chooses its songs, and its times, when it is read.
          data = JSON.stringify(head)
          changed = text(head.changed)
          songCount = int(head.songCount)
          validUntil = text(head.validUntil)
          const ids = JSON.stringify(list(entry).map((s) => String(s.id)))
          const had = this.one<{ ids: string }>(
            `SELECT json_group_array(songId) AS ids FROM
               (SELECT songId FROM playlist_song WHERE playlistId = ? ORDER BY position)`,
            p.id,
          )
          if (had?.ids !== ids) {
            this.run('DELETE FROM playlist_song WHERE playlistId = ?', p.id)
            this.run(
              'INSERT INTO playlist_song SELECT ?, key, value FROM json_each(?)',
              p.id,
              ids,
            )
            rows++
          }
        }
        keep.add(p.id)
        rows += this.run(
          `INSERT INTO playlist VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT (id) DO UPDATE SET pos = ?2, changed = ?3, songCount = ?4, validUntil = ?5, data = ?6
           WHERE (?7 = 0 AND pos IS NOT ?2) OR data IS NOT ?6`,
          p.id,
          o.only
            ? (this.one<{ pos: number }>(
                'SELECT pos FROM playlist WHERE id = ?',
                p.id,
              )?.pos ?? 1e6)
            : i,
          changed,
          songCount,
          validUntil,
          data,
          o.only ? 1 : 0,
        )
      })
      if (o.only) return
      for (const { id } of this.playlistStates())
        if (!keep.has(id)) rows += this.dropPlaylistRows(id)
    })
    return { rows, songs: [] }
  }

  private dropPlaylistRows(id: string) {
    this.run('DELETE FROM playlist_song WHERE playlistId = ?', id)
    return this.run('DELETE FROM playlist WHERE id = ?', id)
  }

  /** Deleted here, or no longer on the server. */
  dropPlaylist(id: string): Changes {
    return { rows: this.inOneStep(() => this.dropPlaylistRows(id)), songs: [] }
  }

  /**
   * getAlbumList2, last played first: the albums whose listens differ from the
   * stored ones. `more`: all on this page do, so the next one may have some.
   */
  playedAlbums(body: Uint8Array) {
    const { data, ...answer } = this.open(body)
    const albums = list((data.albumList2 as Json | undefined)?.album)
    const differ: string[] = []
    for (const a of albums) {
      const had = this.one<{ plays: number; played: string | null }>(
        'SELECT plays, played FROM album WHERE id = ?',
        String(a.id),
      )
      // Not known here: the next full read brings it.
      if (!had) continue
      // From here on nothing was played since: newer listens come first.
      if (
        had.plays === int(a.playCount) &&
        timeKey(had.played) === timeKey(a.played)
      )
        return { ...answer, differ, more: false }
      differ.push(String(a.id))
    }
    return { ...answer, differ, more: albums.length > 0 }
  }

  /**
   * getAlbumList2: only the names of the covers are taken, for the albums and
   * for those of their songs that show the album's.
   */
  putCovers(body: Uint8Array) {
    const { data, ...answer } = this.open(body)
    const albums = list((data.albumList2 as Json | undefined)?.album)
    let rows = 0
    this.inOneStep(() => {
      for (const a of albums) {
        const id = String(a.id)
        const cover = text(a.coverArt)
        const had = this.one<{ data: string; cover: string | null }>(
          "SELECT data, data ->> 'coverArt' AS cover FROM album WHERE id = ?",
          id,
        )
        if (!had || had.cover === cover) continue
        rows += this.run(
          'UPDATE album SET data = ? WHERE id = ?',
          withCover(had.data, cover, 'songCount'),
          id,
        )
        for (const s of this.all<{ n: number; data: string }>(
          `SELECT n, data FROM song WHERE albumId = ?
             AND coalesce(data ->> 'coverArt', 'al-') LIKE 'al-%'`,
          id,
        ))
          rows += this.run(
            'UPDATE song SET data = ? WHERE n = ?',
            withCover(s.data, cover, 'size'),
            s.n,
          )
      }
    })
    return { ...answer, rows, listed: albums.length }
  }

  coversLooked(
    o: Pick<LibraryState, 'coversLeft' | 'coversScan' | 'coversAt'>,
  ) {
    this.inOneStep(() => this.putState(o))
  }

  /** getAlbum: this album and its songs as the server has them now. */
  putAlbum(
    body: Uint8Array,
    edits: Edit[],
  ): Changes & Answer & { known: boolean } {
    const { data, ...answer } = this.open(body)
    const album = data.album as Json | undefined
    if (!answer.ok || !album)
      return { ...answer, rows: 0, songs: [], known: false }
    const id = String(album.id)
    const known = this.count('SELECT count(*) FROM album WHERE id = ?', id) > 0
    this.at = 'one'
    this.db.exec(this.sql(`ATTACH ':memory:' AS one; ${STAGE}`))
    try {
      const songs = list(album.song)
      const changes = this.inOneStep(() => {
        this.stageAlbum(album, 0)
        songs.forEach((s, i) => {
          this.stageSong(s, i)
        })
        this.editStage(edits)
        // A full read under way may have asked for this album earlier.
        if (this.staged)
          for (const t of ['song', 'album'])
            this.db.exec(
              `UPDATE stage.${t} AS o SET starred = x.starred, rating = x.rating, plays = x.plays, played = x.played
               FROM one.${t} x WHERE x.id = o.id`,
            )
        return this.merge({ album: id })
      })
      return { ...answer, ...changes, known }
    } finally {
      this.detach('one')
      this.at = 'stage'
    }
  }

  /**
   * getArtists: the server finds their pictures by itself, without a scan.
   * Artists that are new or gone come with the next full read.
   */
  putArtists(body: Uint8Array): Changes & Answer {
    const { data, ...answer } = this.open(body)
    if (!answer.ok) return { ...answer, rows: 0, songs: [] }
    let rows = 0
    this.inOneStep(() => {
      for (const index of list((data.artists as Json | undefined)?.index))
        for (const a of list(index.artist)) {
          const s = split(a)
          rows += this.run(
            'UPDATE artist SET data = ?1 WHERE id = ?2 AND data IS NOT ?1',
            s.data,
            String(a.id),
          )
        }
    })
    return { ...answer, rows, songs: [] }
  }

  /** getArtist: the artist and which albums the server lists for them. */
  putArtist(body: Uint8Array, edits: Edit[]): Changes & Answer {
    const { data, ...answer } = this.open(body)
    const artist = data.artist as Json | undefined
    if (!answer.ok || !artist) return { ...answer, rows: 0, songs: [] }
    const id = String(artist.id)
    const { album, ...own } = artist
    const s = split(own)
    const mine = edits.find((e) => e.id === id && e.starred !== undefined)
    if (mine) s.starred = mine.starred ?? null
    const rows = this.inOneStep(() => {
      const ids = list(album).map((a) => String(a.id))
      const before = this.artist(id)
      const seen = before
        ? list((JSON.parse(before) as Json).album).map((a) => String(a.id))
        : []
      let n = 0
      if (JSON.stringify(seen) !== JSON.stringify(ids))
        n += this.run(
          'INSERT INTO kept VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET ids = ?2 WHERE ids IS NOT ?2',
          `artist:${id}`,
          JSON.stringify(ids),
        )
      const had = this.one<{ starred: string | null; data: string }>(
        'SELECT starred, data FROM artist WHERE id = ?',
        id,
      )
      if (!had)
        n += this.run(
          'INSERT INTO artist (id, pos, starred, data) VALUES (?, NULL, ?, ?)',
          id,
          s.starred,
          s.data,
        )
      else if (
        had.data !== s.data ||
        (had.starred === null) !== (s.starred === null)
      )
        n += this.run(
          'UPDATE artist SET starred = ?, data = ? WHERE id = ?',
          s.starred,
          s.data,
          id,
        )
      return n
    })
    return { ...answer, rows, songs: [] }
  }

  /** Everything was compared with the server at this time. */
  checked(at: number) {
    this.inOneStep(() => this.putState({ checkedAt: at }))
  }

  // ---- changes made here (the server has them already) ----

  edit(edits: Edit[]): Changes {
    let rows = 0
    this.inOneStep(() => {
      if (this.staged) this.editStage(edits)
      for (const e of edits) {
        if (e.starred !== undefined)
          for (const t of ['song', 'album', 'artist'])
            rows += this.run(
              `UPDATE ${t} SET starred = ? WHERE id = ?`,
              e.starred,
              e.id,
            )
        if (e.rating !== undefined)
          rows += this.run(
            'UPDATE song SET rating = ? WHERE id = ?',
            e.rating,
            e.id,
          )
      }
    })
    return { rows, songs: [] }
  }

  /** A listen the server has counted. */
  listened(id: string, at: string): Changes {
    const rows = this.inOneStep(() => {
      this.run(
        'UPDATE album SET plays = plays + 1, played = ? WHERE id = (SELECT albumId FROM song WHERE id = ?)',
        at,
        id,
      )
      return this.run(
        'UPDATE song SET plays = plays + 1, played = ? WHERE id = ?',
        at,
        id,
      )
    })
    return { rows, songs: [] }
  }
}

/** Songs that are unpacked in one go. */
const GROUP = 250

/** Where Chinese, Japanese and signs are looked for. */
const LIKE_IN = {
  song: ['title', 'album', 'displayArtist', 'displayAlbumArtist'],
  album: ['name', 'displayArtist'],
  artist: ['name'],
}

/** An order that looks like chance and is the same all day. */
function dayKey(id: unknown, day: unknown): number {
  let h = 0x811c9dc5
  for (const c of `${day}${id}`)
    h = Math.imul(h ^ (c.codePointAt(0) ?? 0), 0x01000193)
  // One letter more or less changes every bit.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}

/** By when it was: a server's times name their zone, which changes in spring. */
const KEY = (column: string) => `time_key(${column})`

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`
