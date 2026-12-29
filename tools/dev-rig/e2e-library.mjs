// The library on this computer (0.8.0, docs/library.md) in the real app, with
// a Navidrome of its own that plays "the phone" and "the server at home":
// pages without requests, changes from elsewhere and from here, no
// connection, no server, two accounts, two addresses, a damaged file.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-library.mjs   ONLY=<regex>
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { ownServer } from './lib/own-server.mjs'
import { launch, RIG, sleep, startProxy } from './perf/lib.mjs'

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const PORT = 4655
const home = await ownServer({ rig: RIG, dir: path.join(RIG, 'library-home'), port: PORT })
// lib.mjs starts the proxy in front of ND; here it stands before our server.
const proxy = await startProxy(4656, [], home.url)
const userData = path.join(RIG, 'userdata-library')
let s
let win
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const group = async (name, fn) => {
  if (ONLY && !ONLY.test(name)) return
  try {
    await fn()
  } catch (e) {
    check(name, false, String(e.message ?? e).split('\n')[0].slice(0, 220))
    await win?.screenshot({ path: path.join(RIG, `library-${name.replace(/\W+/g, '-')}.png`) }).catch(() => {})
  } finally {
    await proxy.clear()
  }
}
const until = async (fn, ms = 12_000, step = 100) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await sleep(step)
  }
}
const open = async (more = {}) => {
  s = await launch({ size: [1440, 900], userData, login: false, ...more })
  win = s.win
  await win.waitForFunction(() => window.__cp?.library)
}
const library = () => win.evaluate(() => {
  const x = window.__cp.library.store.getState()
  return { account: x.account, lib: x.lib, songs: x.songs, progress: x.progress.kind, checkedAt: x.state?.checkedAt ?? 0, fullReadAt: x.state?.fullReadAt ?? 0, coversLeft: x.state?.coversLeft ?? 0 }
})
const stored = (ms) => until(async () => { const l = await library(); return l.checkedAt && l.progress === 'idle' && l }, ms)
const signIn = (url, username = 'admin') =>
  win.evaluate(([url, username]) => window.__cp.app.getState().actions.saveConfig({ url, username, password: 'test1234' }).then((r) => r.ok), [url, username])
const go = async (hash, ms = 0) => {
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const text = () => win.locator('#main-scroll-area').innerText().catch(() => '')
const shows = (re, ms) => until(async () => re.test(await text()), ms)
/** The Songs page has more rows than fit: what it holds, by title. */
const listed = (title, ms = 12_000) => until(async () => (await shows(/^Songs/, 200)) && win.evaluate((t) => window.__cp.queryClient.getQueryData(['get-all-songs', '', '', ''])?.pages.some((p) => p.songs.some((x) => x.title === t)) ?? false, title), ms)
/** Requests at the server since the last call, without covers and sound. */
const asked = async () => {
  const { requests } = await proxy.log()
  await proxy.resetLog()
  return Object.entries(requests ?? {}).flatMap(([k, n]) => (/getCoverArt|stream|scrobble|reportPlayback|NowPlaying|PlayQueue|ping|Info|TopSongs|Lyrics|Extensions/i.test(k) ? [] : new Array(n).fill(k)))
}
/** The window comes back after a while: the check that follows. */
const check5 = () => win.evaluate(() => window.__cp.library.checkNow())
const files = () => fs.readdirSync(path.join(userData, 'library')).filter((f) => f.endsWith('.db'))

const all = (await home.api('search3', { query: '', songCount: 100, albumCount: 50, artistCount: 50 })).searchResult3
const albumOf = (name) => all.album.find((a) => a.name === name)
const tides = albumOf('Neon Tides')
const lanterns = albumOf('Paper Lanterns')
const songsOf = (a) => all.song.filter((x) => x.albumId === a.id)

try {
  await open({ fresh: true })
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))

  await group('first read', async () => {
    // The read is held back: pages have to work meanwhile, from the server.
    await proxy.setRules(['getArtists:delay=4000:times=1'])
    check('signed in', await signIn(proxy.url))
    await go('/library/songs')
    check('during the first read Songs works', await listed('Static Hearts', 3500))
    check('and it is not in use yet', !(await library()).checkedAt)
    const l = await stored(20_000)
    check('the first read ends by itself', Boolean(l), `${l?.songs} songs`)
    check('all songs are there', l.songs === all.song.length, `${l.songs} of ${all.song.length}`)
    check('the open page stays', await listed('Static Hearts', 1000))
  })
  if (!(await library()).checkedAt) { await signIn(proxy.url); await stored(20_000) }

  await group('requests', async () => {
    // Half a minute after a full read the names of the covers are looked at.
    await asked()
    const looked = await until(async () => (await library()).coversLeft < 2, 45_000)
    const c = await asked()
    check('the covers are looked at once after the read: 1 request', looked && c.join(' ') === 'getAlbumList2', c.join(' '))
    await sleep(500)
    for (const [name, hash, re] of [
      ['Songs', '/library/songs', /^Songs\s+44/],
      ['Statistics', '/stats', /Library explored/],
      ['Albums', '/library/albums', /Neon Tides/],
      ['Genres', '/library/genres', /Synthpop/],
    ]) {
      await asked()
      await go(hash)
      const ok = await shows(re)
      await sleep(700)
      const n = await asked()
      check(`${name} opens without a request`, ok && n.length === 0, n.join(' ') || '0')
    }
    await asked()
    await go('/search?q=neon')
    check('search finds without a request', await shows(/Neon Tides/))
    await sleep(500)
    const n = await asked()
    check('  0 requests', n.length === 0, n.join(' '))
    await go(`/library/albums/${tides.id}`)
    check('an album is there', await shows(/Static Hearts/, 1500))
    await sleep(600)
    const m = await asked()
    check('and is looked at once, behind the page', m.filter((x) => /getAlbum$/.test(x)).length === 1 && !m.some((x) => /getArtist$/.test(x)), m.join(' '))
    // The server finds artists' pictures without a scan.
    await go('/library/artists')
    check('Artists is there', await shows(/Mira Vale/, 1500))
    await sleep(600)
    const a = await asked()
    check('and is looked at once', a.join(' ') === 'getArtists', a.join(' '))
  })

  await group('phone', async () => {
    const [one, two] = songsOf(lanterns)
    await go('/library/songs', 300)
    await home.api('star', { id: one.id })
    await go('/library/favorites')
    check('a like from the phone shows in Favorites', await shows(new RegExp(one.title)))
    await home.api('unstar', { id: one.id })
    await go('/library/songs', 10_200)
    await go('/library/favorites')
    check('and goes when it is taken back there', await until(async () => !new RegExp(one.title).test(await text())))
    await home.api('setRating', { id: two.id, rating: 4 })
    await go(`/library/albums/${lanterns.id}`)
    check('a rating from the phone, after the album was opened', await until(() => win.evaluate(([a, id]) => window.__cp.queryClient.getQueryData(['get-album', a])?.song.find((x) => x.id === id)?.userRating === 4, [lanterns.id, two.id])))
    const p = (await home.api('createPlaylist', { name: 'From the phone', songId: [one.id] })).playlist
    await go('/library/playlists')
    check('a new playlist from the phone', await shows(/From the phone/))
    await go(`/library/playlists/${p.id}`)
    check('opens', await shows(new RegExp(one.title)))
    await go('/library/songs', 10_200)
    await home.api('updatePlaylist', { playlistId: p.id, songIdToAdd: two.id, name: 'Renamed there' })
    await go(`/library/playlists/${p.id}`)
    check('a song added there, and its new name', (await shows(new RegExp(two.title))) && (await shows(/Renamed there/)))
    await go('/library/songs', 10_200)
    await home.api('deletePlaylist', { id: p.id })
    await go('/library/playlists')
    check('and gone when it is deleted there', await until(async () => !/Renamed there/.test(await text())))
    // Listens: Statistics is open and asks nothing itself.
    await go('/stats')
    await shows(/Library explored/)
    const plays = async () => Number(/Total plays\s+([\d ]+)/i.exec(await text())?.[1].replace(/\D/g, ''))
    const before = await plays()
    await home.api('scrobble', { id: one.id, submission: true, time: Date.now() })
    await check5()
    check('a listen on the phone counts in Statistics', await until(async () => (await plays()) === before + 1), `${before} → ${await plays()}`)
    await go('/')
    check('and its album is among the recently played', await shows(/Paper Lanterns/))
  })

  await group('here', async () => {
    const song = songsOf(tides)[2]
    await go('/library/favorites', 400)
    await win.evaluate((id) => window.__cp.star(id, true), song.id)
    await go('/library/songs', 200)
    await go('/library/favorites')
    check('a like made here is in Favorites at once', await shows(new RegExp(song.title), 1000))
    check('and on the server', (await home.api('getStarred2')).starred2.song?.some((x) => x.id === song.id))
    await win.evaluate((id) => window.__cp.star(id, false), song.id)
    await go('/library/songs', 200)
    await go('/library/favorites')
    check('and goes at once', await until(async () => !new RegExp(song.title).test(await text()), 1000))
    await go('/library/playlists', 300)
    await win.evaluate((ids) => window.__cp.playlists.createWithDetails({ name: 'Made here', comment: '', isPublic: 'false', songIdToAdd: ids }), [song.id])
    await go('/library/songs', 100)
    await go('/library/playlists')
    check('a playlist made here is there at once', await shows(/Made here/, 1000))
    const p = (await home.api('getPlaylists')).playlists.playlist.find((x) => x.name === 'Made here')
    await win.evaluate((id) => window.__cp.playlists.remove(id), p.id)
    await go('/library/songs', 100)
    await go('/library/playlists', 500)
    check('and gone at once when it is deleted', !/Made here/.test(await text()))
  })

  await group('rediscover', async () => {
    // Loved on the phone long ago; this server has counted it.
    const row = async () =>
      win.evaluate(() => {
        const title = [...document.querySelectorAll('[data-testid=preview-list-title]')].find((e) => e.textContent === 'Rediscover')
        return title ? [...title.parentElement.parentElement.querySelectorAll('[data-testid=card-title]')].map((e) => e.textContent) : null
      })
    const titles = () => win.evaluate(() => [...document.querySelectorAll('[data-testid=preview-list-title]')].map((e) => e.textContent))
    const listen = async (album, days, times = 1) => {
      for (let i = 0; i < times; i++) for (const x of songsOf(album)) await home.api('scrobble', { id: x.id, submission: true, time: Date.now() - days * 864e5 })
    }
    const known = async () => {
      await check5()
      await stored(20_000)
      await sleep(400)
    }
    await go('/', 800)
    check('no row while nothing fits', !(await titles()).includes('Rediscover'), (await titles()).join())
    const quiet = all.album.filter((a) => !a.played && ![tides.id, lanterns.id].includes(a.id) && songsOf(a).length)
    const [a, b, c, d, e] = quiet
    check('albums to try with', quiet.length >= 5, `${quiet.length}`)
    // Three from last winter, one from autumn: together four.
    await listen(a, 200, 2)
    await listen(b, 210)
    await home.api('star', { albumId: b.id })
    await listen(c, 220)
    await home.api('setRating', { id: c.id, rating: 5 })
    await listen(d, 100, 2)
    await listen(e, 230)
    await go('/library/songs', 300)
    // Ratings and hearts of albums come with the next full read.
    await win.evaluate(() => window.__cp.library.readAgain())
    await known()
    await go('/', 1200)
    let r = await row()
    const names = (list) => list.map((x) => x.name).sort().join()
    check('few from half a year ago: 90 days count', r && [...r].sort().join() === names([a, b, c, d]), JSON.stringify(r))
    check('between Most played and Recently added', /Most played,Rediscover,Recently added/.test((await titles()).join()), (await titles()).join())
    await asked()
    await go('/library/songs', 400)
    await go('/', 1000)
    const n = (await asked()).filter((x) => !/getAlbumList2|getScanStatus|getStarred2|getPlaylists|getRandomSongs/.test(x))
    check('opening Home asks for nothing more', n.length === 0, n.join(' '))
    check('the same albums again, in the same order', (await row())?.join() === r.join(), JSON.stringify(await row()))
    // A fourth old one: now 180 days are enough, and the autumn one goes.
    await home.api('star', { albumId: e.id })
    await go('/library/songs', 300)
    await win.evaluate(() => window.__cp.library.readAgain())
    await known()
    await go('/', 1200)
    r = await row()
    check('four from half a year ago: only those', r && [...r].sort().join() === names([a, b, c, e]), JSON.stringify(r))
    // Heard again: at the next visit it is no longer one of them.
    await listen(a, 0)
    await go('/library/songs', 300)
    await known()
    await go('/', 1200)
    r = await row()
    check('one that is played leaves', !r || !r.includes(a.name), JSON.stringify(r))
  })

  await group('scan', async () => {
    const [first, second] = songsOf(lanterns)
    const all0 = (await library()).songs
    home.song(first.path, 'Phone Band/Fresh Paint/01.mp3', { title: 'Wet Colours', album: 'Fresh Paint', artist: 'Phone Band', album_artist: 'Phone Band', track: '1' })
    home.song(second.path, second.path.replace('.mp3', '-2.mp3'), { title: 'A Better Title', album: 'Paper Lanterns', artist: 'Oskar Lind', album_artist: 'Oskar Lind', track: '2' })
    fs.rmSync(path.join(home.folder, second.path))
    fs.rmSync(path.join(home.folder, path.dirname(songsOf(tides)[0].path)), { recursive: true })
    await go('/library/albums')
    await shows(/Neon Tides/)
    await home.scan()
    await check5()
    check('a new album shows after the server has scanned', await shows(/Fresh Paint/))
    check('a deleted one is gone', !/Neon Tides/.test(await text()))
    await go('/search?q=better')
    check('a new title is found', await shows(/A Better Title/))
    await go(`/search?q=${encodeURIComponent(second.title)}`, 700)
    check('the old one is not', !(await text()).includes(second.title), second.title)
    const l = await library()
    check('the number of songs', l.songs === all0 + 1 - songsOf(tides).length, `${all0} → ${l.songs}`)
  })

  await group('covers', async () => {
    // The server gives a changed picture its new name some seconds after the
    // scan, so a library read right after the scan still has the old one.
    const named = async () => (await home.api('getAlbum', { id: lanterns.id })).album.coverArt
    const old = await named()
    await go('/library/albums')
    const shown = () => win.evaluate((id) => [...document.querySelectorAll('#main-scroll-area img')].map((i) => /[?&]id=([^&]+)/.exec(i.src)?.[1]).find((x) => x?.startsWith(`al-${id}`)), lanterns.id)
    check('the cover on screen has the server\'s name', await until(async () => (await shown()) === old), old)
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=640x640', '-frames:v', '1', path.join(home.folder, path.dirname(songsOf(lanterns)[0].path), 'cover.jpg')])
    await home.scan()
    await check5()
    const after = await shown()
    const now = await until(async () => { const x = await named(); return x !== old && x }, 20_000)
    check('a changed cover has another name', Boolean(now), `${after === old ? 'the read still had the old one, ' : ''}${now}`)
    check('and shows in Albums by itself', await until(async () => (await shown()) === now, 45_000), `${await shown()}`)
    check('  and is a picture', await until(() => win.evaluate((id) => [...document.querySelectorAll('#main-scroll-area img')].some((i) => i.src.includes(id) && i.complete && i.naturalWidth > 0), now), 5000))
    if (process.env.SHOT) await win.screenshot({ path: process.env.SHOT })
  })

  await group('lost', async () => {
    const { songs } = await library()
    home.song('Phone Band/Fresh Paint/01.mp3', 'Phone Band/Fresh Paint/02.mp3', { title: 'Second Coat', album: 'Fresh Paint', artist: 'Phone Band', album_artist: 'Phone Band', track: '2' })
    await home.scan()
    await go('/library/albums', 300)
    await proxy.setRules(['search3:down'])
    await win.evaluate(() => window.__cp.library.readAgain())
    await until(async () => (await library()).progress !== 'idle')
    await until(async () => (await library()).progress === 'failed' || (await win.locator('[data-testid=offline-pill]').count()), 15_000)
    await go('/library/songs')
    check('the connection is lost in a read: the old library stays', (await listed('Wet Colours')) && !(await listed('Second Coat', 300)) && (await library()).songs === songs)
    await proxy.clear()
    await win.evaluate(() => window.__cp.library.readAgain())
    check('and it is complete when the next read is', await until(async () => (await library()).songs === songs + 1, 45_000))
    check('the open page shows it', await listed('Second Coat'))
  })

  await group('settings', async () => {
    await win.evaluate(() => { const { settings } = window.__cp.app.getState(); settings.setCurrentPage('servers'); settings.setOpenDialog(true) })
    const line = () => win.locator('[data-testid=library-status]').innerText().catch(() => '')
    check('Settings → Servers says how it is', await until(async () => /^\d+ songs · .+B · checked /.test(await line())), await line())
    await win.screenshot({ path: path.join(RIG, 'library-settings.png') })
    const before = (await library()).fullReadAt
    await win.click('[data-testid=library-read-again]')
    check('"Read again" reads everything', await until(async () => (await library()).fullReadAt > before))
    await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
  })

  await group('no server', async () => {
    await s.close()
    await home.stop()
    await open()
    await go('/library/albums')
    check('started without the server: Albums is there', await shows(/Cold Harbour/, 6000))
    await go('/library/songs')
    check('Songs, too', await listed(songsOf(lanterns)[0].title, 3000))
    await go('/stats')
    check('Statistics, too', await shows(/Library explored/, 3000))
    await go('/search?q=harbour')
    check('and search', await shows(/Cold Harbour/, 3000))
    check('the pill says that the server does not answer', await until(() => win.locator('[data-testid=offline-pill]').count(), 15_000))
    const l = await library()
    await home.start()
    await home.api('star', { id: songsOf(lanterns)[0].id })
    // The app asks again after 5, 15, 30 and 60 s (service/connection.ts).
    const t0 = Date.now()
    check('when it is back, what is new comes by itself', await until(async () => (await library()).checkedAt > l.checkedAt, 90_000), `${Math.round((Date.now() - t0) / 1000)} s, ${JSON.stringify(await library())}`)
    await home.api('unstar', { id: songsOf(lanterns)[0].id })
  })

  await group('accounts', async () => {
    await home.user('bob')
    const mine = (await home.api('createPlaylist', { name: 'Only Alice', songId: [songsOf(lanterns)[0].id] })).playlist
    await home.api('star', { id: songsOf(lanterns)[2].id })
    await check5()
    const one = await library()
    await go('/library/playlists')
    await shows(/Only Alice/)
    await proxy.setRules(['getPlaylists:delay=1500'])
    // Signing in happens on a page of its own.
    await go('/search', 300)
    check('signed in as somebody else', await signIn(proxy.url, 'bob'))
    await go('/library/playlists')
    let leaked = false
    for (let i = 0; i < 25; i++) { leaked ||= /Only Alice/.test(await text()); await sleep(60) }
    await proxy.clear()
    check('nothing of the first account is shown', !leaked)
    const l = await stored(20_000)
    check('the second one has a library of its own', l && l.lib !== one.lib && l.account.startsWith('bob@'))
    await go('/library/playlists', 800)
    check('  without the playlists of the first', !/Only Alice/.test(await text()))
    await go('/library/favorites', 800)
    check('  and without its likes', !new RegExp(songsOf(lanterns)[2].title).test(await text()))
    await asked()
    await signIn(proxy.url)
    const back = await stored(20_000)
    check('back to the first: the same library, not read again', back.lib === one.lib && back.fullReadAt === one.fullReadAt, JSON.stringify([one, back]))
    await go('/library/playlists')
    check('  with its playlists', await shows(/Only Alice/))
    await home.api('deletePlaylist', { id: mine.id })
  })

  await group('addresses', async () => {
    const one = await library()
    const n = files().length
    check('signed in at another address of the same server', await signIn(home.url))
    const l = await stored(20_000)
    check('it is the same library', l?.lib === one.lib && files().length === n, `${files().length} files`)
    check('and is not read again', l.fullReadAt === one.fullReadAt)
    const away = await ownServer({ rig: RIG, dir: path.join(RIG, 'library-away'), port: 4657 })
    check('signed in at another server, same name, same music', await signIn(away.url))
    const other = await stored(30_000)
    check('that is another library', other && other.lib !== one.lib)
    await go('/library/favorites', 800)
    check('without the likes of the first', !new RegExp(songsOf(lanterns)[2].title).test(await text()))
    await away.stop()
    await signIn(proxy.url)
    await stored(20_000)
  })

  await group('damaged', async () => {
    const { lib, songs } = await library()
    await s.close()
    const file = path.join(userData, 'library', `${lib}.db`)
    const size = fs.statSync(file).size
    const f = fs.openSync(file, 'r+')
    for (let at = 4096; at < size; at += 4096) fs.writeSync(f, Buffer.alloc(2048, 0x5a), 0, 2048, at)
    fs.closeSync(f)
    await open()
    await go('/library/songs')
    check('a damaged file: the page is there, from the server', await listed(songsOf(lanterns)[0].title))
    const l = await stored(30_000)
    check('and the library is read again', l?.songs === songs, `${l?.songs} songs`)
    await s.close()
    fs.writeFileSync(file, 'this is no database')
    await open()
    await go('/library/songs')
    check('a file that is none: the same', (await listed(songsOf(lanterns)[0].title)) && (await stored(30_000))?.songs === songs)
  })

  await group('removed', async () => {
    const { lib } = await library()
    await win.evaluate(() => {
      const servers = JSON.parse(localStorage.getItem('clearplay_servers') ?? '{}')
      return servers
    })
    await win.evaluate((keep) => window.api.library.keep([keep]), (await library()).account)
    await sleep(500)
    check('only the library in use is left when the others are not needed', files().length === 1 && files()[0].startsWith(lib), files().join(' '))
  })

  check('no page errors', s.errors.filter((e) => !/ERR_|net::|Failed to fetch|server doesn/i.test(e)).length === 0, s.errors.slice(0, 3).join(' | '))
} finally {
  await s?.close()
  proxy.stop()
  await home.stop()
}
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
