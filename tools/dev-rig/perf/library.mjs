// How fast pages open with the library on this computer, next to 0.7.5, at
// home and over a slow line; the first read; memory and disk (part E, 0.8.0).
// "Open" is from the click to the page's own text on screen, nothing loaded
// before (the window's lists are cleared each time).
// Usage (from tools/dev-rig, big library):
//   perf/xrun.sh node perf/library.mjs --app <new> --base <0.7.5> [--n 5]
//     [--delay 80] [--out file.json]
import fs from 'node:fs'
import path from 'node:path'
import { api, findPlaylist, launch, libraryReady, login, median, processMetrics, RIG, sleep, startProxy } from './lib.mjs'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? fallback : process.argv[i + 1]
}
const N = Number(arg('n', 5))
const DELAY = Number(arg('delay', 80))
const BUILDS = [['0.7.5', arg('base')], ['new', arg('app')]].filter(([, a]) => a)

const album = (await api('getAlbumList2', { type: 'alphabeticalByName', size: 1, offset: 777 })).albumList2.album[0]
const p300 = await findPlaylist('Playlist 300')
const p10k = await findPlaylist('Big Playlist 10000')
const PAGES = [
  ['Home', '/', /Recently added/i],
  ['Albums', '/library/albums', /5011/],
  ['Artists', '/library/artists', /2005/],
  ['Songs', '/library/songs', /50543|50 543/],
  ['Genres', '/library/genres', /Ambient/],
  ['Playlists', '/library/playlists', /Big Playlist/],
  ['Playlist of 300', `/library/playlists/${p300.id}`, /300 songs/],
  ['Playlist of 10 000', `/library/playlists/${p10k.id}`, /10,?000 songs|10 000 songs/],
  ['An album', `/library/albums/${album.id}`, new RegExp(album.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))],
  ['An artist', `/library/artists/${album.artistId}`, new RegExp(album.artist)],
  ['Search', '/search?q=echo', /Echo/],
  ['Statistics', '/stats', /Library explored/i],
]

const memory = async (s) => {
  let kb = 0
  for (const p of await processMetrics(s.app)) {
    try {
      kb += Number(fs.readFileSync(`/proc/${p.pid}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+)/m)[1])
    } catch {}
  }
  return Math.round(kb / 1024)
}
/** Blocks of the window longer than a frame at 60 Hz, watched all the time. */
const watchBlocks = (win) =>
  win.evaluate(() => {
    window.__blocks = []
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__blocks.push(Math.round(e.duration))
    }).observe({ type: 'long-animation-frame' })
  })

async function openTime(win, hash, re) {
  await win.evaluate(() => (window.location.hash = '/nowhere'))
  await sleep(250)
  await win.evaluate(async () => {
    const { app, queryClient } = window.__cp
    if (queryClient) return queryClient.clear()
    // 0.7.5 forgets its lists when the account changes, and back.
    const as = (n) => app.setState((st) => {
      st.data.username = n
    })
    as('somebody')
    await new Promise((r) => setTimeout(r, 50))
    as('admin')
  })
  await sleep(250)
  return win.evaluate(
    ([hash, source]) =>
      new Promise((resolve) => {
        const re = new RegExp(source[0], source[1])
        const t0 = performance.now()
        window.location.hash = hash
        const look = () => {
          const text = document.querySelector('#main-scroll-area')?.innerText ?? ''
          if (re.test(text)) return resolve(Math.round(performance.now() - t0))
          if (performance.now() - t0 > 60_000) return resolve(null)
          requestAnimationFrame(look)
        }
        look()
      }),
    [hash, [re.source, re.flags]],
  )
}

const proxy = await startProxy(4547)
const out = {}
for (const [name, app] of BUILDS) {
  const r = { open: {}, slow: {} }
  out[name] = r
  const electron = path.join(app, 'node_modules/electron/dist/electron')
  if (fs.existsSync(electron)) process.env.ELECTRON_BIN = electron
  const userData = path.join(RIG, `userdata-library-perf-${name}`)
  const s = await launch({ appDir: app, userData, fresh: true, login: false, size: [1440, 900] })
  await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  await watchBlocks(s.win)
  await login(s.win, proxy.url)
  const signedIn = Date.now()
  if (await s.win.evaluate(() => Boolean(window.__cp.library))) {
    // The first read runs: use the app meanwhile.
    await s.win.evaluate(() => (window.__blocks.length = 0))
    const during = []
    for (const [page, hash, re] of PAGES.filter(([p]) => ['Albums', 'An album', 'Playlists'].includes(p))) {
      const ms = await openTime(s.win, hash, re)
      during.push(`${page} ${ms}`)
    }
    const busy = await s.win.evaluate(() => window.__cp.library.store.getState().progress.kind)
    r.during = { pages: during.join(', '), stillReading: busy === 'reading' }
    await libraryReady(s.win)
    r.firstReadMs = Date.now() - signedIn + 3000 // login() waits 3 s after Enter
    r.blocksDuringRead = (await s.win.evaluate(() => window.__blocks)).filter((x) => x > 50)
    const { size, songs } = await s.win.evaluate(() => window.__cp.library.store.getState())
    r.disk = `${(size / 1e6).toFixed(1)} MB for ${songs} songs`
  }
  await sleep(2000)
  r.memoryAfterStart = await memory(s)
  for (const [kind, delay] of [['open', 0], ['slow', DELAY]]) {
    await proxy.setRules(delay ? [`*:delay=${delay}`] : [])
    for (const [page, hash, re] of PAGES) {
      const v = []
      // Statistics reads the whole library in 0.7.5: twice is enough.
      const times = page === 'Statistics' && name === '0.7.5' ? 2 : N
      for (let i = 0; i < times; i++) v.push(await openTime(s.win, hash, re))
      r[kind][page] = median(v)
    }
  }
  await proxy.clear()
  r.memoryAfterPages = await memory(s)
  await s.close()
  console.log(name, JSON.stringify(r, null, 1))
}
proxy.stop()
if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify(out, null, 2))
const old = out['0.7.5']
const now = out.new
if (old && now) {
  console.log(`\n${'ms until the page is there'.padEnd(28)}0.7.5   new  | with ${DELAY} ms per request: 0.7.5   new`)
  for (const [page] of PAGES)
    console.log(`${page.padEnd(26)}${String(old.open[page]).padStart(7)}${String(now.open[page]).padStart(6)}  |${String(old.slow[page]).padStart(32)}${String(now.slow[page]).padStart(6)}`)
}
