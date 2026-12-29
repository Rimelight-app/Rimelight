// Compares the library on this computer with a real Navidrome, list by list
// (docs/library.md): the same songs, albums and artists in the same order, and
// the same search results. Plain node: the database runs as it is, no app.
// Usage: node library-server.mjs   (from dev-rig, Node 22.18+)
//   SERVER=http://127.0.0.1:4533   the server to compare with (only read)
//   SPREAD=1                       first plays songs there until no two albums
//                                  have the same number of listens
//   OWN=1 RIG=<small rig>          a server of its own instead, with difficult
//                                  music, likes, ratings and listens added
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '../..')
const load = (p) => import(pathToFileURL(path.join(root, p)).href)
const { LibraryDb } = await load('electron/main/core/library/db.ts')

const own = process.env.OWN === '1' ? await difficultServer() : null
const SERVER = own?.url ?? process.env.SERVER ?? 'http://127.0.0.1:4533'

/** Compilations, guests, signs and accents in names, dates, likes, listens. */
async function difficultServer() {
  const { ownServer } = await import('./lib/own-server.mjs')
  const RIG = process.env.RIG || '/tmp/rimelight-rig'
  const s = await ownServer({
    rig: RIG,
    dir: path.join(RIG, 'library-compare'),
    port: 4658,
  })
  const from = (await s.api('search3', { query: 'static', songCount: 1 }))
    .searchResult3.song[0].path
  let n = 0
  const add = (album, album_artist, tracks, more = {}) =>
    tracks.forEach(([title, artist = album_artist, extra = {}], i) =>
      s.song(from, `Difficult/${++n}.mp3`, {
        title,
        artist,
        album_artist,
        album,
        track: String(i + 1),
        ...more,
        ...extra,
      }),
    )
  add(
    'Best of Many',
    'Various Artists',
    [
      ['One', 'Björk'],
      ['Two', 'AC/DC'],
      ['Three', 'R.E.M.'],
      ['Four', 'Beyoncé'],
    ],
    { compilation: '1', date: '2001' },
  )
  add(
    'Another Mix',
    'Various Artists',
    [
      ['Left', 'Sigur Rós'],
      ['Right', 'Mira Vale'],
    ],
    { compilation: '1', date: '1998' },
  )
  add(
    'Neon Nights',
    'Mira Vale',
    [['Alone'], ['Together', 'Guest Star'], ['Together Again', 'Guest Star']],
    { date: '2020-05-03' },
  )
  add('Back Then', 'Mira Vale', [['Old Song']], {
    date: '2015',
    originaldate: '1979-03-02',
    TDOR: '1979-03-02',
  })
  add('Debut', 'Björk', [['Human Behaviour'], ['Crying']], {
    date: '1993-07-05',
  })
  add('Bjørk', 'Bjørk', [['Fjørd'], ["Don't Stop"], ['!!!']], { date: '1994' })
  add('High Voltage', 'AC/DC', [['T.N.T.'], ['High Voltage']], { date: '1975' })
  add('Up', 'R.E.M.', [['Airportman']], { date: '1998' })
  add('Volume 10', 'The Numbers', [['10'], ['2'], ['1']], {
    track: '1',
    date: '2010',
  })
  add('Volume 2', 'The Numbers', [['a'], ['B'], ['c']], {
    disc: '2',
    date: '2010',
  })
  add('Straße', 'Œuvre', [['Größe'], ['Cœur']], {
    genre: 'Chanson',
    date: '1960',
  })
  add('日本の歌', '日本', [['東京の夜'], ['大阪']], { genre: 'J-Pop' })
  add('( )', 'Sigur Rós', [['Untitled #1'], ['Untitled #2']], { genre: 'rock' })
  add('Rocks', 'Rocky', [['Rock'], ['Rocket'], ['Rock Rock Rock']], {
    genre: 'Rock',
  })
  await s.scan()
  const all = (
    await s.api('search3', {
      query: '',
      songCount: 500,
      albumCount: 500,
      artistCount: 500,
    })
  ).searchResult3
  for (const [i, x] of all.song.entries()) {
    if (i % 7 === 0) await s.api('star', { id: x.id })
    if (i % 9 === 0) await s.api('setRating', { id: x.id, rating: 1 + (i % 5) })
    if (i % 4 === 0)
      for (let k = 0; k <= i % 3; k++)
        await s.api('scrobble', {
          id: x.id,
          submission: true,
          time: Date.UTC(2026, i % 12, 1 + (i % 27), 12, k),
        })
  }
  for (const x of all.album.filter((_, i) => i % 4 === 0))
    await s.api('star', { albumId: x.id })
  for (const x of all.artist.filter((_, i) => i % 5 === 0))
    await s.api('star', { artistId: x.id })
  await s.api('setRating', { id: all.album[0].id, rating: 5 })
  await s.api('createPlaylist', {
    name: 'Mixed',
    songId: all.song.filter((_, i) => i % 3 === 0).map((x) => x.id),
  })
  await s.api('createPlaylist', { name: 'Empty' })
  return s
}
const AUTH = 'u=admin&p=test1234&v=1.16.1&c=rig&f=json'
const PAGE = 500
let passed = 0
let failed = 0
const check = (name, ok, note = '') => {
  if (ok) passed++
  else failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? `  (${note})` : ''}`)
}
const bytes = async (what, q = {}) => {
  const p = new URLSearchParams(q).toString()
  const r = await fetch(`${SERVER}/rest/${what}?${AUTH}${p ? `&${p}` : ''}`)
  return {
    body: new Uint8Array(await r.arrayBuffer()),
    total: Number(r.headers.get('x-total-count')),
  }
}
const ask = async (what, q) =>
  JSON.parse(Buffer.from((await bytes(what, q)).body).toString())[
    'subsonic-response'
  ]

// Albums with the same number of listens have no order of their own in
// Navidrome: SQLite gives them as its plan for this library happens to (in the
// big one by id since 0.66). So each gets a number of its own.
if (process.env.SPREAD === '1') {
  const played = async () =>
    (await ask('getAlbumList2', { type: 'frequent', size: 500 })).albumList2
      .album ?? []
  const last = (await ask('getAlbumList2', { type: 'frequent', size: 1 }))
    .albumList2.album?.[0]?.playCount
  const list = (await played()).reverse()
  let least = 0
  for (const album of list) {
    const song = (await ask('getAlbum', { id: album.id })).album.song[0].id
    let n = album.playCount
    for (; n <= least; n++)
      await ask('scrobble', { id: song, submission: true, time: Date.now() })
    least = n
  }
  const now = (await played()).map((a) => a.playCount)
  check(
    'every album has a number of listens of its own',
    new Set(now).size === now.length,
    `${now.length} albums, ${now[0] ?? 0} at most (${last ?? 0} before)`,
  )
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-library-'))
const file = path.join(dir, 'a.db')
const w = new LibraryDb(file, 'write')

/** A full read, the way src/library/sync.ts does it. */
async function fullRead() {
  let scan = (await ask('getScanStatus')).scanStatus
  while (scan.scanning) scan = (await ask('getScanStatus')).scanStatus
  w.begin()
  let total = 0
  let r
  for (let at = 0; ; at += PAGE) {
    const a = await bytes('getAlbumList2', {
      type: 'alphabeticalByName',
      size: PAGE,
      offset: at,
    })
    total = a.total
    r = w.addAlbums(a.body, at, false)
    if (at + r.listed >= total || !r.listed) break
  }
  for (let at = 0; at < total; at += PAGE)
    w.addAlbums(
      (
        await bytes('getAlbumList2', {
          type: 'alphabeticalByArtist',
          size: PAGE,
          offset: at,
        })
      ).body,
      at,
      true,
    )
  w.addArtists((await bytes('getArtists')).body)
  let s = { read: 0 }
  for (let at = 0; s.read < r.songs; at += PAGE)
    s = w.addSongs(
      (
        await bytes('search3', {
          query: '""',
          artistCount: PAGE,
          artistOffset: at,
          albumCount: PAGE,
          albumOffset: at,
          songCount: PAGE,
          songOffset: at,
        })
      ).body,
      at,
    )
  const genres = (await bytes('getGenres')).body
  const t = performance.now()
  const c = w.finish({
    genres,
    edits: [],
    state: {
      serverVersion: 'x',
      lastScan: scan.lastScan,
      songs: scan.count,
      fullReadAt: Date.now(),
      checkedAt: Date.now(),
    },
  })
  const lists = w.readPlaylists((await bytes('getPlaylists')).body).playlists
  const songs = {}
  for (const p of lists)
    songs[p.id] = (await bytes('getPlaylist', { id: p.id })).body
  const l = w.putPlaylists({ lists, songs })
  return {
    albums: total,
    songs: s.read,
    expected: r.songs,
    rows: c.rows + l.rows,
    ms: Math.round(performance.now() - t),
  }
}

const t0 = performance.now()
const first = await fullRead()
console.log(
  `read ${first.songs} songs, ${first.albums} albums in ${Math.round(performance.now() - t0)} ms, stored in ${first.ms} ms, ${(w.size() / 1e6).toFixed(1)} MB`,
)
check(
  'all songs of all albums',
  first.songs === first.expected,
  `${first.songs} of ${first.expected}`,
)

/** The look at the covers' names, the way src/library/sync.ts does it. */
async function coverLook() {
  let rows = 0
  let ms = 0
  for (let at = 0; ; ) {
    const a = await bytes('getAlbumList2', {
      type: 'alphabeticalByName',
      size: PAGE,
      offset: at,
    })
    const t = performance.now()
    const r = w.putCovers(a.body)
    ms += performance.now() - t
    rows += r.rows
    at += r.listed
    if (!r.listed || at >= a.total) break
  }
  // Playlists have such a name, too; every check reads their list.
  const { playlists: lists } = w.readPlaylists(
    (await bytes('getPlaylists')).body,
  )
  rows += w.putPlaylists({ lists, songs: {} }).rows
  return { rows, ms: Math.round(ms) }
}
// The server names its covers in the background, for minutes after its first
// scan. Everything below is compared when it has finished.
{
  const t = performance.now()
  let rows = 0
  let quiet = 0
  let look
  for (let i = 0; i < 120 && quiet < 2; i++) {
    look = await coverLook()
    rows += look.rows
    quiet = look.rows ? 0 : quiet + 1
    if (quiet < 2) await new Promise((r) => setTimeout(r, 5000))
  }
  check(
    'the server has named its covers, and the library has the names',
    quiet === 2,
    `${rows} rows in ${Math.round((performance.now() - t) / 1000)} s; the last look ${look.ms} ms of work`,
  )
}
const db = new LibraryDb(file, 'read')
const j = JSON.parse

/** Same things, same order; times that count on (plays) are left alone. */
const ids = (l) => l.map((x) => x.id).join(' ')
const same = (name, mine, theirs) => {
  const at = mine.findIndex((x, i) => x.id !== theirs[i]?.id)
  const ok = ids(mine) === ids(theirs)
  check(
    name,
    ok,
    ok
      ? `${mine.length}`
      : `${mine.length} / ${theirs.length}, first difference at ${at}: ${JSON.stringify(mine[at]?.name ?? mine[at]?.title)} / ${JSON.stringify(theirs[at]?.name ?? theirs[at]?.title)}`,
  )
  return ok
}
// The server names an artist's roles in another order every time, and it
// looks for their pictures in the background, also while this runs.
const strip = ({ artistImageUrl: _, coverArt: __, ...x }) => ({
  ...x,
  ...(x.roles ? { roles: [...x.roles].sort() } : {}),
})
const equal = (a, b) => {
  const sort = (o) =>
    Array.isArray(o)
      ? o.map(sort)
      : o && typeof o === 'object'
        ? Object.fromEntries(
            Object.keys(o)
              .sort()
              .map((k) => [k, sort(o[k])]),
          )
        : o
  return JSON.stringify(sort(a)) === JSON.stringify(sort(b))
}
/** The first field that differs, for the message. */
const where = (a, b, at = '') => {
  if (equal(a, b)) return ''
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object')
    return `${at}: ${JSON.stringify(a)?.slice(0, 80)} / ${JSON.stringify(b)?.slice(0, 80)}`
  const key = [...new Set([...Object.keys(a), ...Object.keys(b)])].find(
    (k) => !equal(a[k], b[k]),
  )
  return where(a[key], b[key], at ? `${at}.${key}` : key)
}
const everyField = (mine, theirs) =>
  check('  and every field', equal(mine, theirs), where(mine, theirs))

// ---- lists ----
for (const [type, more] of [
  ['newest'],
  ['alphabeticalByName'],
  ['alphabeticalByArtist'],
  ['frequent'],
  ['recent'],
  ['starred'],
  ['byYear', { fromYear: 1, toYear: 2026 }],
  ['byYear', { fromYear: 2026, toYear: 1 }],
  ['byYear', { fromYear: 1990, toYear: 1999 }],
])
  for (const offset of [0, Math.max(0, Math.floor(first.albums / 2))]) {
    const q = { type, size: 128, offset, ...more }
    const theirs = await bytes('getAlbumList2', q)
    const list =
      j(Buffer.from(theirs.body))['subsonic-response'].albumList2.album ?? []
    const mine = db.albums(q)
    const ok = same(
      `albums ${type} ${more ? `${more.fromYear}–${more.toYear} ` : ''}from ${offset}`,
      j(mine.list),
      list,
    )
    if (mine.count !== theirs.total)
      check(`  the number of them`, false, `${mine.count} / ${theirs.total}`)
    if (ok && list.length) everyField(j(mine.list), list)
  }
const genres = (await ask('getGenres')).genres.genre ?? []
check('genres', equal(j(db.genres()), genres), `${genres.length}`)
for (const g of genres.slice(0, 4)) {
  const q = { type: 'byGenre', genre: g.value, size: 500, offset: 0 }
  same(
    `albums of the genre ${g.value}`,
    j(db.albums(q).list),
    (await ask('getAlbumList2', q)).albumList2.album ?? [],
  )
  const songs =
    (await ask('getSongsByGenre', { genre: g.value, count: 500 })).songsByGenre
      .song ?? []
  check(
    `songs of the genre ${g.value}: as many`,
    j(db.songsByGenre(g.value, 500, 0)).length === songs.length,
    `${songs.length}`,
  )
}
{
  const theirs = ((await ask('getArtists')).artists.index ?? []).flatMap(
    (i) => i.artist,
  )
  if (same('artists', j(db.artists()), theirs))
    everyField(j(db.artists()).map(strip), theirs.map(strip))
}
for (const offset of [0, Math.max(0, first.songs - 300)]) {
  const theirs =
    (
      await ask('search3', {
        query: '',
        artistCount: 0,
        albumCount: 0,
        songCount: 100,
        songOffset: offset,
      })
    ).searchResult3.song ?? []
  if (same(`songs from ${offset}`, j(db.songs(100, offset)), theirs))
    everyField(j(db.songs(100, offset)), theirs)
}
let status = (await ask('getScanStatus')).scanStatus
while (status.scanning) status = (await ask('getScanStatus')).scanStatus
check(
  'one request gives the number of songs',
  status.count === db.songCount(),
  `${status.count}`,
)

// ---- one album, one artist, one playlist ----
const every = j(
  db.albums({ type: 'alphabeticalByName', size: 1e6, offset: 0 }).list,
)
const step = Math.max(1, Math.floor(every.length / 60))
const pick = every.filter(
  (a, i) => i % step === 0 || /Disc|Big Album|Audit|Names/.test(a.name),
)
let wrong = []
for (const a of pick) {
  const theirs = (await ask('getAlbum', { id: a.id })).album
  if (!equal(j(db.album(a.id)), theirs))
    wrong.push(`${a.name} (${where(j(db.album(a.id)), theirs)})`)
}
check(
  `album pages, songs in order`,
  !wrong.length,
  `${pick.length} albums${wrong.length ? `, different: ${wrong.slice(0, 5).join(', ')}` : ''}`,
)
const people = j(db.artists())
const some = people.filter(
  (_, i) => i % Math.max(1, Math.floor(people.length / 40)) === 0,
)
wrong = []
for (const a of some) {
  const theirs = strip((await ask('getArtist', { id: a.id })).artist)
  if (!equal(strip(j(db.artist(a.id))), theirs))
    wrong.push(`${a.name} (${where(strip(j(db.artist(a.id))), theirs)})`)
}
check(
  'artist pages, albums in order',
  !wrong.length,
  `${some.length} artists${wrong.length ? `, different: ${wrong.slice(0, 5).join(', ')}` : ''}`,
)
for (const p of j(db.playlists())) {
  const { entry = [], ...head } = (await ask('getPlaylist', { id: p.id }))
    .playlist
  const mine = db.playlist(p.id)
  same(
    `playlist ${p.name}`,
    mine.songs.flatMap((s) => j(s)),
    entry,
  )
  check(
    '  and its own fields',
    equal(j(mine.head), head),
    where(j(mine.head), head),
  )
}
{
  const theirs = (await ask('getStarred2')).starred2
  const mine = db.starred()
  for (const k of ['artist', 'album', 'song'])
    same(`liked: ${k}s`, j(mine[k]), theirs[k] ?? [])
}

// ---- search ----
const words = (
  process.env.WORDS ??
  'ne|neon|neon tides|mira|the|vale static|echo|o|ö|beyonce|r.e.m.|ac/dc|"static hearts"|hearts static|rock|!!!|1|10|100|album 12|artist 0250|ветр|Ветрове|日本|שלום|don\'t|a-ha|big|zzzz|song 7|three discs|bjork|björk|bjørk|acdc|ac dc|rem|dont|stop|t.n.t|tnt|rock|rocky|strasse|straße|grosse|cœur|coeur|東京|日本の|( )|sigur ros|vol|volume 2|various|guest star|guest|untitled #1|"rock rock"|mira neon|ne*'
).split('|')
let first10 = 0
for (const query of words) {
  const q = {
    query,
    artistCount: 12,
    artistOffset: 0,
    albumCount: 18,
    albumOffset: 0,
    songCount: 60,
    songOffset: 0,
  }
  const theirs = (await ask('search3', q)).searchResult3 ?? {}
  const mine = db.search(q)
  const notes = []
  for (const k of ['artist', 'album', 'song']) {
    const a = j(mine[k])
    const b = theirs[k] ?? []
    const set = new Set(b.map((x) => x.id))
    const both = a.filter((x) => set.has(x.id)).length
    const full = b.length === q[`${k}Count`]
    notes.push(
      `${k} ${a.length}/${b.length}${ids(a) === ids(b) ? ' same' : ` ${both} in both${full ? ', cut' : ''}`}`,
    )
    if (a.length !== b.length || (!full && both !== b.length))
      notes.push('DIFFERENT')
    if (ids(a.slice(0, 5)) === ids(b.slice(0, 5))) first10++
  }
  check(`search "${query}"`, !notes.includes('DIFFERENT'), notes.join(', '))
}
console.log(`the first five the same: ${first10} of ${words.length * 3}`)

// ---- reading again changes nothing ----
{
  /** Everything stored, by id: as it is, and without the cover's name. */
  const everything = () => {
    const out = new Map()
    for (const x of [
      ...j(db.songs(1e6, 0)),
      ...j(
        db.albums({ type: 'alphabeticalByName', size: 1e6, offset: 0 }).list,
      ),
      ...j(db.artists()),
      // Guests on a song: stored, but in no list of artists.
      ...db
        .all('SELECT data FROM artist WHERE pos IS NULL')
        .map((r) => j(r.data)),
      ...j(db.playlists()),
    ]) {
      const { coverArt: _, ...rest } = x
      out.set(x.id, [JSON.stringify(x), JSON.stringify(rest)])
    }
    return out
  }
  // The server goes on finding pictures, also while this runs. So: every row
  // that was written has another cover, and nothing else is different.
  const onlyCovers = (before, rows) => {
    const now = everything()
    const different = [...now].filter(([id, x]) => before.get(id)?.[0] !== x[0])
    const more = different.filter(([id, x]) => before.get(id)?.[1] !== x[1])
    return {
      ok: now.size === before.size && !more.length && rows === different.length,
      note: `${rows} rows, ${different.length} covers of ${now.size}${more.length ? `, different: ${more[0][1][0].slice(0, 200)}` : ''}`,
    }
  }
  let before = everything()
  const r = await fullRead()
  const read = onlyCovers(before, r.rows)
  check(
    'a second full read changes nothing but new covers',
    read.ok,
    `${read.note}, ${r.ms} ms`,
  )
  before = everything()
  let rows = 0
  for (const a of pick.slice(0, 20))
    rows += w.putAlbum((await bytes('getAlbum', { id: a.id })).body, []).rows
  for (const a of some.slice(0, 20))
    rows += w.putArtist((await bytes('getArtist', { id: a.id })).body, []).rows
  rows += w.putStarred((await bytes('getStarred2')).body, []).rows
  const look = onlyCovers(before, rows)
  check('looking at 20 albums and 20 artists, too', look.ok, look.note)
  const p = w.playedAlbums(
    (await bytes('getAlbumList2', { type: 'recent', size: 50 })).body,
  )
  check(
    'no album was played since',
    p.differ.length === 0,
    `${p.differ.length}`,
  )
}
{
  const t = performance.now()
  const s = db.statistics()
  check(
    'Statistics are counted',
    s.songs === db.songCount(),
    `${Math.round(performance.now() - t)} ms`,
  )
}
// ---- Rediscover (Home, 0.8.2): chosen here, the server has no such list ----
{
  // Only in the copy: every album gets one of these stories.
  const ago = (days) => new Date(Date.now() - days * 864e5).toISOString()
  const now = ago(0)
  const stories = [
    // starred, rating, plays, last played, in after 180 days, after 90 days
    [now, 0, 1, ago(200), true, true],
    [null, 4, 1, ago(181), true, true],
    [null, 0, 2, ago(400), true, true],
    [null, 5, 1, ago(1000), true, true],
    [null, 0, 1.5, ago(200), false, false],
    [now, 0, 1, ago(100), false, true],
    [now, 0, 0, null, false, false],
    [null, 3, 1, ago(300), false, false],
    [now, 5, 9, ago(1), false, false],
    [now, 5, 9, ago(89), false, false],
  ]
  const want = { 180: new Set(), 90: new Set() }
  every.forEach((a, i) => {
    const [starred, rating, times, played, old, older] =
      stories[i % stories.length]
    // `times`: as often as the album has songs; 1.5 is one listen too few.
    const songs = a.songCount
    const plays =
      times === 1.5 ? 2 * songs - 1 : times > 1 ? times * songs : times
    w.run(
      'UPDATE album SET starred = ?, rating = ?, plays = ?, played = ? WHERE id = ?',
      starred,
      rating,
      plays,
      played,
      a.id,
    )
    if (old && songs) want[180].add(a.id)
    if (older && songs) want[90].add(a.id)
  })
  const find = (more = {}) =>
    j(
      db.rediscover({
        day: '2026-12-29',
        before: [ago(180), ago(90)],
        least: 4,
        size: 1e6,
        ...more,
      }),
    )
  const all = (list, set) =>
    list.length === set.size && list.every((a) => set.has(a.id))
  const enough = want[180].size >= 4
  check(
    'Rediscover: liked, rated 4 or 5, or heard twice, and not for 180 days',
    all(find(), want[enough ? 180 : 90]),
    `${find().length} of ${every.length} albums`,
  )
  check(
    '  fewer than asked for: 90 days instead',
    all(find({ least: want[180].size + 1 }), want[90]),
    `${want[90].size}`,
  )
  check(
    '  still fewer: none',
    find({ least: want[90].size + 1 }).length === 0,
  )
  const t = performance.now()
  const today = find({ size: 16 })
  const ms = performance.now() - t
  check(
    '  the same 16 all day',
    ids(find({ size: 16 })) === ids(today) && today.length <= 16,
    `${today.length} albums, ${ms.toFixed(1)} ms`,
  )
  const tomorrow = find({ size: 16, day: '2026-12-30' })
  const again = tomorrow.filter((a) => today.some((b) => b.id === a.id)).length
  check(
    '  others on the next day',
    ids(tomorrow) !== ids(today) && (want[180].size < 200 || again < 6),
    `${again} of ${tomorrow.length} again`,
  )
  const song = j(db.album(today[0].id)).song[0]
  w.listened(song.id, now)
  const rest = find({ size: 16 })
  check(
    '  one that is played leaves, the others stay',
    !rest.some((a) => a.id === today[0].id) &&
      today.slice(1).every((a) => rest.some((b) => b.id === a.id)),
  )
}
console.log(`${(w.size() / 1e6).toFixed(1)} MB on disk`)
db.close()
w.close()
await own?.stop()
fs.rmSync(dir, { recursive: true, force: true })
console.log(
  failed ? `${failed} FAILED, ${passed} passed` : `all ${passed} passed`,
)
process.exit(failed ? 1 : 0)
