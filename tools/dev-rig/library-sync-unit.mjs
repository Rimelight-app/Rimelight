// The library on this computer (docs/library.md): the rules shared with
// Rimelight for Android (library-sync-cases.json), and the sync with the real
// database against a pretend server that scans, loses connections and counts
// wrong. No app, no network.
// Usage: node tools/dev-rig/library-sync-unit.mjs   (Node 22.18+)
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const root = path.resolve(import.meta.dirname, '../..')
const load = (p) => import(pathToFileURL(path.join(root, p)).href)
const rules = await load('src/library/sync-rules.ts')
const { createSync } = await load('src/library/sync.ts')
const { LibraryDb } = await load('electron/main/core/library/db.ts')

let passed = 0
let failed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}\n      ${String(e.message).split('\n').slice(0, 12).join('\n      ')}`)
  }
}

// ---- the shared cases ----
const file = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'library-sync-cases.json'), 'utf8'))
const run = {
  when: (i) => rules.start(i),
  plan: (i) => rules.plan(i),
  songPages: (i) => rules.songPages(i),
  accept: (i) => rules.accept(i),
  playlist: (i) => rules.playlist(i),
  waiting: (i) => rules.shown(i.song, i.waiting),
  merge: (i) => rules.merge(i.changes),
}
// "sent" is about likes that wait for the server. The desktop has none: it
// sends a like at once and says so when that fails (Hristo, 24 December 2026).
const NOT_HERE = ['sent']
await t('the case file has no section this check does not know', () =>
  assert.deepEqual(Object.keys(file.cases).filter((s) => !run[s]), NOT_HERE))
for (const [section, work] of Object.entries(run))
  for (const c of file.cases[section])
    await t(`${section}: ${c.name}`, () => assert.deepEqual(work(c.in), c.out))

// ---- a pretend server ----
const pad = (n) => String(n).padStart(4, '0')
function server({ albums = 1200, perAlbum = 3 } = {}) {
  const s = {
    version: '0.64.2 (test)', lastScan: '2026-12-24T00:00:00.123456789Z', scanning: false,
    albums: new Map(), songs: new Map(), playlists: new Map(), starred: new Map(), ratings: new Map(), plays: new Map(),
    log: [], away: false, fail: () => null, covers: new Map(),
  }
  s.addAlbum = (id, songs = perAlbum) => {
    s.albums.set(id, { id, name: `Album ${id}`, artist: 'Ann', artistId: 'ann', artists: [{ id: 'ann', name: 'Ann' }], genres: [{ name: 'Pop' }], created: '2026-01-01T00:00:00Z' })
    for (let i = 0; i < songs; i++)
      s.songs.set(`${id}-${i}`, { id: `${id}-${i}`, title: `Song ${id} ${i}`, album: `Album ${id}`, albumId: id, artist: 'Ann', artistId: 'ann', track: i + 1, duration: 100, size: 1, suffix: 'mp3', year: 2000, artists: [{ id: 'ann', name: 'Ann' }] })
  }
  for (let i = 0; i < albums; i++) s.addAlbum(`a${pad(i)}`)
  // Like Navidrome 0.64: the album's cover, unless the song has its own.
  const cover = (id, own) => { const c = own ?? s.covers.get(id); return c === undefined ? {} : { coverArt: c } }
  const song = ({ size, ...x }) => ({ ...x, ...cover(x.albumId, x.coverArt), size, ...(s.starred.has(x.id) && { starred: s.starred.get(x.id) }), ...(s.ratings.has(x.id) && { userRating: s.ratings.get(x.id) }), ...s.plays.get(x.id) })
  const album = (x) => ({ ...x, ...cover(x.id), songCount: [...s.songs.values()].filter((y) => y.albumId === x.id).length, ...(s.starred.has(x.id) && { starred: s.starred.get(x.id) }), userRating: 0, ...s.plays.get(x.id) })
  const counts = new Map()
  const answers = {
    '/getScanStatus': () => ({ scanStatus: { scanning: s.scanning, count: s.songs.size, lastScan: s.lastScan } }),
    '/getAlbumList2': ({ type, size, offset }) => {
      let all = [...s.albums.values()]
      if (type === 'recent') all = all.filter((a) => s.plays.has(a.id)).sort((a, b) => s.plays.get(b.id).played.localeCompare(s.plays.get(a.id).played))
      counts.set('total', all.length)
      return { albumList2: { album: all.slice(offset, offset + size).map(type === 'alphabeticalByArtist' ? (a) => a : album) } }
    },
    '/getArtists': () => ({ artists: { index: [{ name: 'A', artist: [{ id: 'ann', name: 'Ann', albumCount: s.albums.size }] }] } }),
    '/getGenres': () => ({ genres: { genre: [{ value: 'Pop', songCount: s.songs.size, albumCount: s.albums.size }] } }),
    '/search3': ({ songCount, songOffset }) => ({ searchResult3: { song: [...s.songs.values()].slice(songOffset, songOffset + songCount).map(song) } }),
    '/getStarred2': () => ({ starred2: { song: [...s.starred.keys()].filter((id) => s.songs.has(id)).map((id) => song(s.songs.get(id))), album: [...s.starred.keys()].filter((id) => s.albums.has(id)).map((id) => album(s.albums.get(id))) } }),
    '/getPlaylists': () => ({ playlists: { playlist: [...s.playlists.values()].map(({ entry: _, ...p }) => p) } }),
    '/getPlaylist': ({ id }) => {
      const p = s.playlists.get(id)
      return p ? { playlist: { ...p, entry: p.entry.map((x) => song(s.songs.get(x))) } } : { error: { code: 70, message: 'not found' } }
    },
    '/getAlbum': ({ id }) => (s.albums.has(id) ? { album: { ...album(s.albums.get(id)), song: [...s.songs.values()].filter((x) => x.albumId === id).map(song) } } : { error: { code: 70 } }),
  }
  s.ask = async (p, q = {}) => {
    s.log.push(p)
    await null
    const special = s.fail(p, q, s.log.filter((x) => x === p).length)
    if (s.away || special === 'lost') throw new Error('no answer')
    const data = special ?? answers[p](q)
    const body = { 'subsonic-response': { status: data.error ? 'failed' : 'ok', serverVersion: s.version, ...data } }
    return { total: p === '/getAlbumList2' ? (s.noTotal ? null : counts.get('total')) : null, body: new TextEncoder().encode(JSON.stringify(body)) }
  }
  s.playlist = (id, entry, changed = '2026-12-01T00:00:00Z', more = {}) => s.playlists.set(id, { id, name: id, songCount: entry.length, changed, created: changed, entry, ...more })
  s.asked = () => s.log.splice(0)
  return s
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-sync-'))
let n = 0
function desktop(s, { state = null, at = path.join(dir, `${n++}.db`) } = {}) {
  const w = new LibraryDb(at, 'write')
  const d = { s, state, at, changes: [], progress: [], log: [], edits: [], time: Date.parse('2026-12-24T10:00:00Z'), waits: [], later: [], w }
  d.sync = createSync({
    ask: s.ask,
    write: async (op, ...args) => { d.onWrite?.(op); return w[op](...args) },
    serverAnswers: () => d.known || !s.away,
    state: () => d.state,
    setState: (x) => { d.state = x },
    editsSince: (since) => d.edits.filter((e) => e.at >= since).map(({ at: _, ...e }) => e),
    changed: (c) => { d.changes.push(c) },
    progress: (p) => d.progress.push(p),
    log: (x) => d.log.push(x),
    now: () => d.time,
    wait: async (ms) => { d.waits.push(ms); await d.onWait?.(ms) },
    later: (ms, work) => { d.later.push([ms, work]) },
  })
  d.event = async (e) => { d.sync.event(e); await d.sync.idle() }
  /** What was put off is due now. */
  d.soon = async () => { for (const [ms, work] of d.later.splice(0)) { d.time += ms; work(); await d.sync.idle() } }
  /** The server has long named its covers, and the app has seen it. */
  d.settle = async () => { await d.soon(); d.time += 5 * 60_000; await d.event('appOpened'); d.time += 5 * 60_000; s.asked(); d.changes.length = 0 }
  d.read = () => { const r = new LibraryDb(at, 'read'); const out = { songs: JSON.parse(r.songs(1e6, 0)), albums: JSON.parse(r.albums({ type: 'alphabeticalByName', size: 1e6, offset: 0 }).list), playlists: JSON.parse(r.playlists()), state: r.state(), list: (id) => null, count: r.songCount() }; out.song = (id) => out.songs.find((x) => x.id === id); const lists = Object.fromEntries(out.playlists.map((p) => [p.id, r.playlist(p.id)?.songs.flatMap((x) => JSON.parse(x)).map((x) => x.id)])); out.list = (id) => lists[id]; r.close(); return out }
  d.close = () => { d.sync.stop(); w.close() }
  return d
}

// ---- the first read ----
await t('first read: everything is there, once, and only then in use', async () => {
  const s = server()
  s.playlist('p1', ['a0001-1', 'a0000-0', 'a0001-1'])
  s.starred.set('a0002-0', '2026-12-01T00:00:00Z')
  const d = desktop(s)
  await d.event('appOpened')
  const l = d.read()
  assert.equal(l.count, 3600)
  assert.equal(l.albums.length, 1200)
  assert.deepEqual(l.list('p1'), ['a0001-1', 'a0000-0', 'a0001-1'])
  assert.equal(l.song('a0002-0').starred, '2026-12-01T00:00:00Z')
  assert.ok(d.state.checkedAt > 0 && l.state.checkedAt > 0)
  assert.ok(d.progress.some((p) => p.kind === 'reading' && p.songs > 0 && p.of === 3600))
  assert.deepEqual(d.progress.at(-1), { kind: 'idle' })
  assert.ok(!fs.existsSync(`${d.at}.read`), 'the file of the read is gone')
  d.close()
})
await t('nothing new: one small check, no row is written, no page is told', async () => {
  const s = server({ albums: 3 })
  const d = desktop(s)
  await d.event('appOpened')
  await d.settle()
  await d.event('appOpened')
  assert.deepEqual(s.asked(), ['/getScanStatus', '/getStarred2', '/getPlaylists', '/getAlbumList2'])
  assert.deepEqual(d.changes, [{ rows: 0, songs: [] }])
  d.time += 1000
  await d.event('appOpened')
  assert.deepEqual(s.asked(), [], 'not again within five minutes')
  d.close()
})

// ---- changes on the server ----
await t('after a scan: songs and albums added, changed and deleted', async () => {
  const s = server({ albums: 20 })
  const d = desktop(s)
  await d.event('appOpened')
  s.addAlbum('new', 2)
  s.albums.delete('a0003')
  for (const id of ['a0003-0', 'a0003-1', 'a0003-2', 'a0004-1']) s.songs.delete(id)
  s.songs.get('a0005-0').title = 'Another title'
  s.lastScan = '2026-12-24T09:00:00Z'
  d.changes.length = 0
  await d.event('scanFinished')
  const l = d.read()
  assert.equal(l.count, 20 * 3 + 2 - 4)
  assert.equal(l.song('a0005-0').title, 'Another title')
  assert.ok(!l.albums.some((a) => a.id === 'a0003') && l.albums.some((a) => a.id === 'new'))
  assert.ok(d.changes[0].rows > 0)
  const r = new LibraryDb(d.at, 'read')
  const find = (query) => JSON.parse(r.search({ query, artistCount: 0, artistOffset: 0, albumCount: 9, albumOffset: 0, songCount: 9, songOffset: 0 }).song).map((x) => x.id)
  assert.deepEqual(find('another title'), ['a0005-0'], 'search knows the new title')
  assert.deepEqual(find('a0003'), [], 'and not what is gone')
  r.close()
  d.close()
})
await t('likes from the phone: added and taken back, songs and albums', async () => {
  const s = server({ albums: 5 })
  s.starred.set('a0001-0', '2026-12-01T00:00:00Z')
  const d = desktop(s)
  await d.event('appOpened')
  d.changes.length = 0
  s.starred.delete('a0001-0')
  s.starred.set('a0002-0', '2026-12-24T09:30:00Z')
  s.starred.set('a0002', '2026-12-24T09:31:00Z')
  await d.event('serverBack')
  const l = d.read()
  assert.equal(l.song('a0001-0').starred, undefined)
  assert.ok(l.song('a0002-0').starred && l.albums[2].starred)
  assert.deepEqual(d.changes[0].songs.map((x) => [x.id, Boolean(x.starred)]).sort(), [['a0001-0', false], ['a0002-0', true]])
  d.close()
})
await t('a rating from the phone shows when its album is opened', async () => {
  const s = server({ albums: 5 })
  const d = desktop(s)
  await d.event('appOpened')
  s.ratings.set('a0001-0', 4)
  const c = await d.sync.album('a0001')
  assert.equal(d.read().song('a0001-0').userRating, 4)
  assert.deepEqual(c.songs.map((x) => ({ ...x })), [{ id: 'a0001-0', starred: null, rating: 4 }])
  assert.equal((await d.sync.album('a0001')).rows, 0, 'and only once')
  d.close()
})
await t('listens from the phone: only the albums played since are read', async () => {
  const s = server({ albums: 80 })
  s.plays.set('a0001', { playCount: 1, played: '2026-12-01T00:00:00Z' })
  s.plays.set('a0001-0', { playCount: 1, played: '2026-12-01T00:00:00Z' })
  const d = desktop(s)
  await d.event('appOpened')
  await d.settle()
  for (let i = 10; i < 70; i++) {
    s.plays.set(`a00${i}`, { playCount: 1, played: `2026-12-24T09:${i - 10}:00Z`.replace(/T09:(\d):/, 'T09:0$1:') })
    s.plays.set(`a00${i}-1`, { playCount: 1, played: '2026-12-24T09:00:00Z' })
  }
  s.asked()
  await d.event('serverBack')
  const log = s.asked()
  assert.equal(log.filter((x) => x === '/getAlbum').length, 60)
  assert.equal(log.filter((x) => x === '/getAlbumList2').length, 2)
  assert.equal(d.read().song('a0042-1').playCount, 1)
  await d.event('serverBack')
  assert.equal(s.asked().filter((x) => x === '/getAlbum').length, 0)
  d.close()
})
await t('listens: stopped half-way, the next look finds the rest', async () => {
  const s = server({ albums: 40 })
  const d = desktop(s)
  await d.event('appOpened')
  for (let i = 10; i < 30; i++) for (const id of [`a00${i}`, `a00${i}-0`]) s.plays.set(id, { playCount: 1, played: `2026-12-24T09:${i}:00Z` })
  s.log.length = 0
  s.fail = (p, q, k) => (p === '/getAlbum' && k > 9 ? 'lost' : null)
  await assert.rejects(d.sync.listens())
  s.fail = () => null
  await d.sync.listens()
  const l = d.read()
  for (let i = 10; i < 30; i++) assert.equal(l.song(`a00${i}-0`).playCount, 1, `a00${i}`)
  d.close()
})
await t('playlists: added, changed, renamed and deleted; the others are not read', async () => {
  const s = server({ albums: 5 })
  for (const id of ['keep', 'edit', 'gone']) s.playlist(id, ['a0000-0', 'a0001-0'])
  const d = desktop(s)
  await d.event('appOpened')
  s.playlists.delete('gone')
  s.playlist('edit', ['a0001-0', 'a0002-0'], '2026-12-24T09:00:00Z')
  s.playlists.get('edit').name = 'Another name'
  s.playlist('added', ['a0004-2'])
  s.asked()
  await d.event('serverBack')
  assert.equal(s.asked().filter((x) => x === '/getPlaylist').length, 2)
  const l = d.read()
  assert.deepEqual(l.playlists.map((p) => p.name), ['keep', 'Another name', 'added'])
  assert.deepEqual(l.list('edit'), ['a0001-0', 'a0002-0'])
  assert.deepEqual(l.list('added'), ['a0004-2'])
  d.close()
})
await t('a smart playlist is read again when its time is up', async () => {
  const s = server({ albums: 5 })
  s.playlist('smart', ['a0000-0'], '2026-12-24T09:00:00Z', { validUntil: '2026-12-24T10:05:00Z' })
  const d = desktop(s)
  await d.event('appOpened')
  s.asked()
  s.playlists.get('smart').entry = ['a0001-0']
  await d.event('serverBack')
  assert.ok(!s.asked().includes('/getPlaylist'), 'still valid')
  d.time += 6 * 60_000
  await d.event('serverBack')
  assert.deepEqual(d.read().list('smart'), ['a0001-0'])
  d.close()
})
await t('a playlist with a song the library does not have yet is not shown from it', async () => {
  const s = server({ albums: 5 })
  s.playlist('p', ['a0000-0'])
  const d = desktop(s)
  await d.event('appOpened')
  s.addAlbum('new', 1)
  s.playlist('p', ['a0000-0', 'new-0'], '2026-12-24T09:00:00Z')
  await d.sync.playlists()
  assert.equal(d.read().list('p'), undefined, 'the server is asked for it')
  s.lastScan = '2026-12-24T09:59:00Z'
  await d.event('scanFinished')
  assert.deepEqual(d.read().list('p'), ['a0000-0', 'new-0'])
  d.close()
})

// ---- the covers (docs/library.md, "Covers") ----
for (const [name, i, out] of [
  ['looks are left: look', { looksLeft: 1, scannedSince: false, msSinceLook: 1000 }, true],
  ['all looks done, no scan since: nothing', { looksLeft: 0, scannedSince: false, msSinceLook: 9e9 }, false],
  ['a scan since, the last look an hour ago: look', { looksLeft: 0, scannedSince: true, msSinceLook: 3600_000 }, true],
  ['a scan since, looked a moment ago: a server that scans every minute costs no more', { looksLeft: 0, scannedSince: true, msSinceLook: 3599_999 }, false],
  ['the clock was set back: look', { looksLeft: 0, scannedSince: true, msSinceLook: -5 }, true],
])
  await t(`covers: ${name}`, () => assert.equal(rules.lookAtCovers(i), out))
await t('covers: looks go on while there is something new, and end when there is not', () => {
  assert.equal(rules.coverLooksLeft({ before: rules.COVER_LOOKS, found: false }), 1)
  assert.equal(rules.coverLooksLeft({ before: 1, found: true }), 1)
  assert.equal(rules.coverLooksLeft({ before: 1, found: false }), 0)
})
await t('covers named after the scan: seen half a minute later, and until nothing is new', async () => {
  const s = server({ albums: 1200 })
  for (const id of s.albums.keys()) s.covers.set(id, `al-${id}`)
  s.songs.get('a0002-1').coverArt = 'mf-a0002-1'
  const d = desktop(s)
  await d.event('appOpened')
  assert.deepEqual(d.later.map(([ms]) => ms), [30_000])
  assert.equal(d.state.coversLeft, 2)
  // The server has done half of them by then.
  for (let i = 0; i < 600; i++) s.covers.set(`a${pad(i)}`, `al-a${pad(i)}_1111`)
  s.covers.delete('a0005')
  s.asked()
  d.changes.length = 0
  await d.soon()
  assert.deepEqual(s.asked(), ['/getAlbumList2', '/getAlbumList2', '/getAlbumList2'], 'a page of 500 at a time, nothing else')
  let l = d.read()
  assert.equal(l.albums[1].coverArt, 'al-a0001_1111')
  assert.equal(l.song('a0002-0').coverArt, 'al-a0002_1111')
  assert.equal(l.song('a0002-1').coverArt, 'mf-a0002-1', 'its own picture')
  assert.ok(!('coverArt' in l.albums[5]) && !('coverArt' in l.song('a0005-0')), 'no picture after all')
  assert.equal(l.albums[700].coverArt, 'al-a0700')
  assert.equal(d.changes.length, 1)
  assert.ok(d.changes[0].rows >= 600 && d.changes[0].songs.length === 0)
  assert.equal(d.state.coversLeft, 1)
  // The rest is found by the normal checks, until one finds nothing.
  for (let i = 600; i < 1200; i++) s.covers.set(`a${pad(i)}`, `al-a${pad(i)}_2222`)
  const names = () => s.asked().filter((x) => x === '/getAlbumList2').length - 1
  for (const [after, left, looks] of [['the rest', 1, 3], ['nothing new', 0, 3], ['a quiet check', 0, 0]]) {
    d.time += 5 * 60_000
    await d.event('appOpened')
    assert.equal(d.state.coversLeft, left, after)
    assert.equal(names(), looks, after)
  }
  l = d.read()
  assert.equal(l.albums[1199].coverArt, 'al-a1199_2222')
  assert.equal(l.state.coversLeft, 0, 'kept in the file')
  // As a full read would have it.
  d.changes.length = 0
  await d.event('reload')
  assert.equal(d.changes[0].rows, 0)
  d.close()
})
await t('a cover is changed in a big library: seen without reading everything again', async () => {
  const s = server({ albums: 600, perAlbum: 10 })
  for (const id of s.albums.keys()) s.covers.set(id, `al-${id}_1111`)
  const d = desktop(s)
  await d.event('appOpened')
  await d.settle()
  assert.equal(d.state.coversLeft, 0)
  d.time += 3600_000
  // The server has scanned; it names the new picture only after our look.
  s.lastScan = '2026-12-24T12:00:00Z'
  await d.event('appOpened')
  assert.ok(!s.asked().includes('/search3'), 'the songs are not read')
  assert.equal(d.state.coversLeft, 1)
  s.covers.set('a0001', 'al-a0001_2222')
  d.time += 5 * 60_000
  await d.event('appOpened')
  assert.equal(d.read().albums[1].coverArt, 'al-a0001_2222')
  assert.equal(d.read().song('a0001-9').coverArt, 'al-a0001_2222')
  d.close()
})
await t('covers: no answer, or a refusal, changes nothing; the next check looks', async () => {
  const s = server({ albums: 3 })
  for (const id of s.albums.keys()) s.covers.set(id, `al-${id}`)
  const d = desktop(s)
  await d.event('appOpened')
  s.covers.set('a0001', 'al-a0001_1111')
  s.fail = (p) => (p === '/getAlbumList2' ? 'lost' : null)
  await d.soon()
  assert.equal(d.state.coversLeft, 2)
  assert.deepEqual(d.progress.at(-1), { kind: 'idle' }, 'not a reason to say that something failed')
  s.fail = (p) => (p === '/getAlbumList2' ? { error: { code: 40 } } : null)
  await d.event('serverBack')
  assert.equal(d.read().albums[1].coverArt, 'al-a0001')
  s.fail = () => null
  await d.event('serverBack')
  assert.equal(d.read().albums[1].coverArt, 'al-a0001_1111')
  d.close()
})
await t('something happens during that look: the check comes right after it', async () => {
  const s = server({ albums: 3 })
  const d = desktop(s)
  await d.event('appOpened')
  s.asked()
  s.fail = (p) => { if (p === '/getAlbumList2') { s.fail = () => null; d.sync.event('serverBack') } return null }
  await d.soon()
  assert.deepEqual(s.asked().slice(0, 2), ['/getAlbumList2', '/getScanStatus'])
  s.lastScan = '2026-12-24T09:59:00Z'
  await d.event('scanFinished')
  s.asked()
  s.fail = (p) => { if (p === '/getAlbumList2') { s.fail = () => null; d.sync.event('appOpened') } return null }
  await d.soon()
  assert.deepEqual(s.asked(), ['/getAlbumList2'], 'the window came back a moment after the last check: nothing')
  d.close()
})
await t('the app is closed before that look: the next start does it', async () => {
  const s = server({ albums: 3 })
  for (const id of s.albums.keys()) s.covers.set(id, `al-${id}`)
  const d = desktop(s)
  await d.event('appOpened')
  d.close()
  s.covers.set('a0001', 'al-a0001_1111')
  const state = d.read().state
  assert.equal(state.coversLeft, 2)
  const again = desktop(s, { at: d.at, state })
  await again.event('appOpened')
  assert.equal(again.read().albums[1].coverArt, 'al-a0001_1111')
  again.close()
})
await t("a playlist's length in the list and on its page differ by rounding: that is no change", async () => {
  const s = server({ albums: 3 })
  s.playlist('p', ['a0000-0'], undefined, { duration: 60791 })
  const page = s.fail
  s.fail = (p, q) => (p === '/getPlaylists' ? { playlists: { playlist: [...s.playlists.values()].map(({ entry: _, ...x }) => ({ ...x, duration: 60800 })) } } : page(p, q))
  const d = desktop(s)
  await d.event('appOpened')
  await d.settle()
  await d.event('serverBack')
  assert.deepEqual(d.changes, [{ rows: 0, songs: [] }])
  assert.equal(d.read().playlists[0].duration, 60791, 'as its page says')
  s.playlists.get('p').name = 'Another name'
  await d.event('serverBack')
  assert.equal(d.read().playlists[0].name, 'Another name')
  assert.equal(d.read().playlists[0].duration, 60791, 'and stays when only the rest is new')
  d.close()
})
await t('the picture of a playlist gets its name later, too', async () => {
  const s = server({ albums: 3 })
  s.playlist('p', ['a0000-0'], undefined, { coverArt: 'pl-p' })
  const d = desktop(s)
  await d.event('appOpened')
  s.playlists.get('p').coverArt = 'pl-p_1111'
  s.asked()
  await d.event('serverBack')
  assert.equal(d.read().playlists[0].coverArt, 'pl-p_1111')
  assert.ok(!s.asked().includes('/getPlaylist'))
  d.close()
})

// ---- trouble ----
await t('a lost request is tried twice more', async () => {
  const s = server({ albums: 1200 })
  let lost = 0
  s.fail = (p, q) => (p === '/search3' && q.songOffset === 500 && lost++ < 2 ? 'lost' : null)
  const d = desktop(s)
  await d.event('appOpened')
  assert.equal(d.read().count, 3600)
  assert.deepEqual(d.waits, [500, 2000])
  d.close()
})
await t('the connection is lost during a read: the old library stays, then it is read again', async () => {
  const s = server({ albums: 1200 })
  const d = desktop(s)
  await d.event('appOpened')
  s.addAlbum('new', 1)
  s.lastScan = '2026-12-24T09:00:00Z'
  s.fail = (p, q) => { if (p === '/search3' && q.songOffset >= 1500) s.away = true; return null }
  await d.event('scanFinished')
  const l = d.read()
  assert.equal(l.count, 3600)
  assert.equal(l.albums.length, 1200)
  assert.equal(d.state.lastScan, '2026-12-24T00:00:00.123456789Z')
  assert.ok(!fs.existsSync(`${d.at}.read`))
  s.away = false
  s.fail = () => null
  await d.event('serverBack')
  assert.equal(d.read().count, 3601)
  d.close()
})
await t('the server is back between two tries: not a moment longer', async () => {
  const s = server({ albums: 5 })
  s.away = true
  const d = desktop(s)
  // The app does not know yet that nobody answers.
  d.known = true
  d.onWait = (ms) => { if (ms === 30_000) { s.away = false; setTimeout(() => d.sync.event('serverBack'), 5); return new Promise(() => {}) } }
  await d.event('appOpened')
  assert.equal(d.read().count, 15)
  assert.ok(!d.waits.includes(120_000))
  d.close()
})
await t('the app is closed in the middle of the first read: nothing half is left', async () => {
  const s = server({ albums: 1200 })
  const d = desktop(s)
  d.onWrite = (op) => { if (op === 'addSongs') d.sync.stop() }
  await d.event('appOpened')
  assert.equal(d.read().state, null)
  assert.equal(d.read().count, 0)
  d.w.close()
  const again = desktop(s, { at: d.at })
  await again.event('appOpened')
  assert.equal(again.read().count, 3600)
  again.close()
})
await t('the server scans in the middle of a read: thrown away, read again when it is done', async () => {
  const s = server({ albums: 1200 })
  const d = desktop(s)
  let once = true
  s.fail = (p) => { if (p === '/search3' && once) { once = false; s.scanning = true; s.addAlbum('new', 1) } return null }
  d.onWait = (ms) => { if (ms >= 10_000) { s.scanning = false; s.lastScan = '2026-12-24T09:00:00Z' } }
  await d.event('appOpened')
  assert.ok(d.progress.some((p) => p.kind === 'serverScans'))
  assert.equal(d.read().count, 3601)
  assert.equal(d.read().state.lastScan, '2026-12-24T09:00:00Z')
  d.close()
})
await t('a search that fails inside the server (an empty page) is read once more', async () => {
  const s = server({ albums: 1200 })
  let bad = 3
  s.fail = (p, q) => (p === '/search3' && q.songOffset === 500 && bad-- === 3 ? { searchResult3: {} } : null)
  const d = desktop(s)
  await d.event('appOpened')
  assert.equal(d.read().count, 3600)
  assert.ok(d.log.some((x) => x.startsWith('readSongsAgain')))
  d.close()
})
await t('every search fails: nothing is accepted, the old library stays', async () => {
  const s = server({ albums: 10 })
  const d = desktop(s)
  await d.event('appOpened')
  s.lastScan = '2026-12-24T09:00:00Z'
  s.fail = (p) => (p === '/search3' ? { searchResult3: {} } : null)
  await d.event('scanFinished')
  assert.equal(d.read().count, 30)
  assert.deepEqual(d.progress.at(-1), { kind: 'failed' })
  d.close()
})
await t('a server that does not say how many albums it has is never read', async () => {
  const s = server({ albums: 10 })
  s.noTotal = true
  const d = desktop(s)
  await d.event('appOpened')
  assert.equal(d.read().state, null)
  d.close()
})
await t('a refused request deletes nothing (login no longer valid)', async () => {
  const s = server({ albums: 5 })
  s.playlist('p', ['a0000-0'])
  s.starred.set('a0001-0', '2026-12-01T00:00:00Z')
  const d = desktop(s)
  await d.event('appOpened')
  s.fail = (p) => (p === '/getScanStatus' ? null : { error: { code: 40, message: 'wrong' } })
  await d.event('serverBack')
  const l = d.read()
  assert.deepEqual(l.list('p'), ['a0000-0'])
  assert.ok(l.song('a0001-0').starred)
  assert.equal(l.count, 15)
  d.close()
})

// ---- changes made here ----
await t('a like made here during a read stays, also one taken back', async () => {
  const s = server({ albums: 1200 })
  s.starred.set('a0003-0', '2026-12-01T00:00:00Z')
  const d = desktop(s)
  // The server has it a moment after the answer about likes was asked for.
  const old = new Map(s.starred)
  s.fail = (p, q, k) => {
    // At the end of the full read, and again in the small check.
    if (p === '/getGenres' || p === '/getStarred2') {
      d.edits.push({ id: 'a0001-0', starred: '2026-12-24T10:00:00.500Z', at: d.time + 1 }, { id: 'a0003-0', starred: null, at: d.time + 1 }, { id: 'a0004-0', rating: 5, at: d.time + 1 })
      if (p === '/getGenres') return null
      return { starred2: { song: [...old.keys()].map((id) => ({ ...s.songs.get(id), starred: old.get(id) })) } }
    }
    return null
  }
  await d.event('appOpened')
  let l = d.read()
  assert.ok(l.song('a0001-0').starred)
  assert.equal(l.song('a0003-0').starred, undefined)
  assert.equal(l.song('a0004-0').userRating, 5)
  // The same during a small check.
  d.edits.length = 0
  await d.event('serverBack')
  l = d.read()
  assert.ok(l.song('a0001-0').starred)
  assert.equal(l.song('a0003-0').starred, undefined)
  d.close()
})
await t('looking at an album during a full read reaches the page and the read', async () => {
  const s = server({ albums: 1200 })
  const d = desktop(s)
  await d.event('appOpened')
  s.lastScan = '2026-12-24T09:00:00Z'
  let look
  d.onWrite = (op) => {
    if (op !== 'finish' || look) return
    // The songs are read; now a rating arrives, and the album is opened.
    s.ratings.set('a0001-0', 3)
    look = true
    d.w.putAlbum(new TextEncoder().encode(JSON.stringify({ 'subsonic-response': { status: 'ok', album: { ...s.albums.get('a0001'), songCount: 3, userRating: 0, song: [0, 1, 2].map((i) => ({ ...s.songs.get(`a0001-${i}`), ...(i ? {} : { userRating: 3 }) })) } } })), [])
  }
  await d.event('scanFinished')
  assert.ok(look)
  assert.equal(d.read().song('a0001-0').userRating, 3)
  d.close()
})

// ---- the file ----
await t('a damaged file is noticed', async () => {
  const s = server({ albums: 1200 })
  const d = desktop(s)
  await d.event('appOpened')
  d.close()
  const f = fs.openSync(d.at, 'r+')
  const size = fs.statSync(d.at).size
  fs.writeSync(f, Buffer.alloc(size - 8192, 0x5a), 0, size - 8192, 4096)
  fs.closeSync(f)
  let code
  let r
  try {
    r = new LibraryDb(d.at, 'read')
    r.state()
    r.songs(100, 0)
  } catch (e) { code = e.errcode & 0xff }
  r?.close()
  assert.ok([11, 26].includes(code), `errcode ${code}`)
})
await t('a file that is no database: noticed, and it can be deleted', () => {
  const at = path.join(dir, 'none.db')
  fs.writeFileSync(at, 'this is no database, and it is longer than a hundred bytes '.repeat(20))
  assert.throws(() => new LibraryDb(at, 'read'), (e) => (e.errcode & 0xff) === 26)
  // Windows refuses this while the file is open.
  fs.rmSync(at)
})
await t('a file of another version is not used', () => {
  const at = path.join(dir, 'other.db')
  const w = new LibraryDb(at, 'write')
  w.db.exec('PRAGMA user_version = 99')
  w.close()
  assert.throws(() => new LibraryDb(at, 'read'), /another version/)
})

fs.rmSync(dir, { recursive: true, force: true })
console.log(failed ? `${failed} FAILED, ${passed} passed` : `all ${passed} passed`)
process.exit(failed ? 1 : 0)
