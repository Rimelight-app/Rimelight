// The app used at random, like somebody who clicks before anything is ready:
// pages, cards, rows, menus, the queue, the panels, fullscreen, search, the
// command menu, Settings, themes, window sizes, seeking, skipping, dragging in
// the queue and in a playlist of its own (0.8.2). After every few steps the app
// has to make sense, and no song may be lost (0.8.0, before the release).
//
// The same SEED gives the same steps. A failure prints the last ones.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-random-walk.mjs
//   SEED=7 STEPS=400 LOG=1 (every step)
//   FAULTS=1  the server also goes away, answers late or with errors in
//             between, and before each look it is back
import path from 'node:path'
import { api, findAlbum, findPlaylist, launch, libraryReady, login, RIG, setWindowSize, sleep, startProxy } from './perf/lib.mjs'
import { resizeMini, shown, until } from './lib/mini.mjs'
import { FULLSCREEN } from './lib/open-fullscreen.mjs'

const SEED = Number(process.env.SEED ?? 1)
const STEPS = Number(process.env.STEPS ?? 400)
const FAULTS = process.env.FAULTS === '1'
let x = SEED * 2654435761
const random = () => {
  x = (x + 0x6d2b79f5) | 0
  let t = Math.imul(x ^ (x >>> 15), 1 | x)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = (list) => list[Math.floor(random() * list.length)]
const between = (a, b) => a + random() * (b - a)

const proxy = FAULTS ? await startProxy(4541) : null
const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-walk'), fresh: true, login: !FAULTS })
const { app, win } = s
if (proxy) {
  await login(win, proxy.url)
  await libraryReady(win)
}
let failed = 0
const last = []
const check = (name, ok, detail = '') => {
  if (ok && !process.env.LOG) return
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) {
    failed++
    console.log(`      the last steps: ${last.slice(-12).join(' → ')}`)
  }
}
const album = await findAlbum('Three Discs')
const p300 = await findPlaylist('Playlist 300')
const p10k = await findPlaylist('Big Playlist 10000')
const some = (await api('getAlbumList2', { type: 'alphabeticalByName', size: 30, offset: 900 })).albumList2.album
const real = (await api('search3', { query: 'Perf Song', songCount: 5 })).searchResult3.song
const long = (await api('getAlbum', { id: (await findAlbum('Three Hours')).id })).album.song
// One that may be put in another order: a playlist of the rig comes from a file.
const mine = (await api('search3', { query: 'Cold', songCount: 40, albumCount: 0, artistCount: 0 })).searchResult3.song.map((s) => s.id)
const walk = (await api('createPlaylist', { name: 'Walk' })).playlist.id
for (const id of mine) await api('updatePlaylist', { playlistId: walk, songIdToAdd: id })
/** What is liked on the server; the next script finds it as this one did. */
const likes = async () => {
  const all = (await api('getStarred2')).starred2
  return [['id', all.song], ['albumId', all.album], ['artistId', all.artist]].flatMap(([kind, list]) => (list ?? []).map((x) => `${kind} ${x.id}`))
}
const liked = await likes()
const held = async () => ((await api('getPlaylist', { id: walk })).playlist.entry ?? []).map((s) => s.id)

/** Takes a row that can be seen, somewhere else, and lets go or changes its mind. */
const drag = async (rows) => {
  const seen = await win.evaluate((q) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).filter((r) => r.top > 130 && r.bottom < innerHeight - 110).map((r) => [r.x + r.width * 0.55, r.y + r.height / 2]), rows)
  if (!seen.length) return
  const [x, y] = pick(seen)
  await win.mouse.move(x, y)
  await win.mouse.down()
  // Now and then past the edge of the list.
  const to = between(40, 880)
  await win.mouse.move(x + between(-30, 30), to, { steps: pick([2, 6, 20]) })
  await sleep(pick([0, 0, 150, 600]))
  const end = pick(['drop', 'drop', 'drop', 'wheel', 'escape', 'page', 'panel'])
  if (end === 'wheel') await win.mouse.wheel(0, between(-400, 400))
  if (end === 'escape') await key('Escape')
  if (end === 'page') await hash('/')
  if (end === 'panel') await key('Control+j')
  await win.mouse.up()
}

/** A real click in the middle of something that can be clicked now. */
const click = async (selector, options = {}) => {
  const places = await win.evaluate((q) => {
    const out = []
    for (const e of document.querySelectorAll(q)) {
      const r = e.getBoundingClientRect()
      const [cx, cy] = [r.x + r.width / 2, r.y + r.height / 2]
      if (r.width < 2 || r.height < 2 || cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) continue
      const top = document.elementFromPoint(cx, cy)
      if (top && (e.contains(top) || top.contains(e))) out.push([cx, cy])
    }
    return out
  }, selector)
  if (!places.length) return false
  const [cx, cy] = options.first ? places[0] : pick(places)
  await win.mouse.move(cx, cy, { steps: 2 })
  await win.mouse.click(cx, cy, { button: options.button ?? 'left', clickCount: options.twice ? 2 : 1 })
  return true
}
const act = (name, ...args) => win.evaluate(({ name, args }) => {
  window.__cp.player.getState().actions[name](...args)
}, { name, args })
/** The mini player's page, while there is one. */
const miniPage = () => app.windows().findLast((p) => !p.isClosed() && /mini\.html/.test(p.url()))
const hash = (h) => win.evaluate((v) => (window.location.hash = v), h)
const key = (k) => win.keyboard.press(k)
const pages = ['/', '/search', '/library/albums', '/library/artists', '/library/songs', '/library/playlists', '/library/favorites', '/library/genres', '/stats', '/now-playing', `/library/albums/${album.id}`, `/library/artists/${album.artistId}`, `/library/playlists/${p300.id}`, `/library/playlists/${p10k.id}`, '/library/albums?filter=random', '/library/albums?filter=frequent', ...some.slice(0, 6).map((a) => `/library/albums/${a.id}`)]

/** What somebody might do next, and how often. */
const STEPS_BY_WEIGHT = [
  [14, 'page', () => hash(pick(pages))],
  [6, 'rail', () => click('nav button, nav a')],
  [6, 'tab', () => click('header [role=tab], header a, [data-testid=library-tabs] a')],
  [6, 'card', () => click('#main-scroll-area [data-testid=card-image-link]')],
  [6, 'back', () => win.evaluate(() => history.back())],
  [3, 'forward', () => win.evaluate(() => history.forward())],
  [7, 'row, twice', () => click('#main-scroll-area [data-row-index]', { twice: true })],
  [4, 'row, right button', () => click('#main-scroll-area [data-row-index], #main-scroll-area [data-testid=card-image-link]', { button: 'right' })],
  [6, 'menu item', () => click('[role=menuitem]:not([aria-haspopup])')],
  [3, 'escape', () => key('Escape')],
  [8, 'next', () => click('[data-testid=player-button-next]')],
  [3, 'previous', () => click('[data-testid=player-button-prev]')],
  [4, 'play or pause', () => key('Space')],
  [3, 'shuffle', () => click('[data-testid=player-button-shuffle]')],
  [3, 'repeat', () => click('[data-testid=player-button-loop]')],
  [7, 'Queue', () => click('[data-testid=player-queue-button]')],
  [6, 'Lyrics', () => click('[data-testid=player-lyrics-button]')],
  [4, 'a song of the queue', () => click('aside [data-row-index]', { twice: true })],
  [4, 'out of the queue', async () => { if (await click('aside [data-row-index]')) await key('Delete') }],
  [4, 'drag in the queue', () => drag('aside [data-row-index]')],
  [4, 'the menu of a song in the queue', () => click('aside [data-row-index]', { button: 'right' })],
  [4, 'the playlist to drag in', () => hash(`/library/playlists/${walk}`)],
  [9, 'drag in the playlist', async () => {
    if (!(await win.evaluate(() => location.hash)).includes(walk)) await hash(`/library/playlists/${walk}`)
    await sleep(pick([200, 900]))
    for (let n = pick([1, 1, 3]); n; n--) await drag('#main-scroll-area [data-place]')
  }],
  [5, 'a shortcut', () => key(pick(['Control+j', 'Control+l', 'Control+d', 'Control+Shift+M', 'Control+Shift+M']))],
  [3, 'undo', () => click('[data-testid=undo-remove]')],
  [6, 'fullscreen', () => click(FULLSCREEN)],
  [2, 'fullscreen, closed', () => key('Escape')],
  [4, 'seek', () => click('[data-testid=player-progress-slider], [data-testid=fullscreen-progress-slider]')],
  [3, 'like', () => click('[data-testid=player-like-button]')],
  [12, 'wheel', async () => {
    await win.mouse.move(between(200, 1100), between(200, 700))
    for (let i = 0; i < 6; i++) await win.mouse.wheel(0, between(-900, 1800))
  }],
  [3, 'command menu', async () => {
    await key('Control+k')
    await sleep(between(0, 400))
    await win.keyboard.type(pick(['perf', 'rig', 'album 0', 'qqqq', 'ш']), { delay: 15 })
    await sleep(between(0, 500))
    await key(pick(['Enter', 'Escape', 'ArrowDown']))
  }],
  [3, 'search', async () => {
    await hash('/search')
    await sleep(500)
    await click('#main-scroll-area input')
    await win.keyboard.type(pick(['perf', 'cold', '"', '%', 'three']), { delay: 20 })
  }],
  [4, 'Settings', () => win.evaluate((p) => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage(p)
    st.setOpenDialog(true)
  }, pick(['servers', 'appearance', 'audio', 'content', 'desktop', 'privacy', 'history', 'about']))],
  [3, 'Settings, closed', () => win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))],
  [2, 'theme', () => win.evaluate((t) => window.__cp.theme.getState().setTheme(t), pick(['glass', 'liquid-glass']))],
  [2, 'background', () => win.evaluate((b) => window.__cp.settings.getState().set({ backdrop: b }), pick(['normal', 'vivid', 'dim', 'off']))],
  [2, 'window size', () => setWindowSize(app, pick([[1440, 900], [1100, 700], [960, 620], [1300, 860]]))],
  [3, 'play something', () => act('setSongList', pick([real, real, long]), 0)],
  [2, 'play next', () => act('setNextOnQueue', [pick(real)])],
  [1, 'clear the queue', () => act('clearQueue')],
  [2, 'reload', () => win.reload()],
  // The mini player (0.8.1): open, closed, used, in every layout
  [6, 'mini player', () => click('[data-testid=player-mini-button]')],
  [3, 'mini player, from anywhere', () => win.evaluate(() => window.api.mini?.toggle())],
  [2, 'mini player, a setting', () => win.evaluate(([k, v]) => {
    const { set, miniPlayer } = window.__cp.settings.getState()
    if (window.api.mini) set({ miniPlayer: { ...miniPlayer, [k]: v } })
  }, [pick(['keepOnTop', 'minimizeMain', 'lyrics', 'nextSongs', 'wheelVolume']), random() < 0.5])],
  [12, 'in the mini player', async () => {
    const m = miniPage()
    if (!m) return
    const what = pick(['button', 'button', 'button', 'key', 'wheel', 'size', 'line'])
    // It may close under the hand.
    try {
      if (what === 'button') await m.evaluate((n) => {
        const all = [...document.querySelectorAll('button:not(:disabled)')].filter((b) => b.checkVisibility())
        all[Math.floor(n * all.length)]?.click()
      }, random())
      else if (what === 'key') await m.keyboard.press(pick(['Space', 'Control+ArrowRight', 'Control+ArrowLeft', 'Control+s', 'Control+r', 'Control+m', 'Tab']))
      else if (what === 'size') await resizeMini(s, ...pick([[200, 64], [340, 72], [340, 124], [480, 220], [260, 260], [270, 430], [290, 600]]))
      else {
        const { w, h } = await m.evaluate(() => ({ w: innerWidth, h: innerHeight }))
        await m.mouse.move(w * random(), what === 'line' ? h - 6 : h * random())
        if (what === 'line') await m.mouse.click(w * random(), h - 6)
        else await m.mouse.wheel(0, pick([-120, 120]))
      }
    } catch (e) {
      if (!/closed|destroyed|Target|null/i.test(String(e))) throw e
    }
  }],
  ...(proxy
    ? [
        [4, 'the server is away', () => proxy.setRules(['*:down'])],
        [3, 'the server is slow', () => proxy.setRules(['*:delay=1200'])],
        [3, 'the server has errors', () => proxy.setRules(['*:500'])],
        [3, 'pages get no answer', () => proxy.setRules(['getAlbum:hang', 'getPlaylist:hang', 'search3:hang', 'getArtist:hang'])],
        [5, 'the server is back', () => proxy.clear()],
      ]
    : []),
]
const total = STEPS_BY_WEIGHT.reduce((n, [w]) => n + w, 0)
const step = () => {
  let at = random() * total
  for (const entry of STEPS_BY_WEIGHT) {
    at -= entry[0]
    if (at < 0) return entry
  }
  return STEPS_BY_WEIGHT[0]
}

const up = () => win.waitForFunction(() => window.__cp && document.querySelector('[data-testid=player-queue-button]'), null, { timeout: 20_000 })
/** The app, looked at after it had a moment. */
const look = () =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    const q = p.songlist
    const el = p.playerState.audioPlayerRef
    // Shuffled in the middle, the queue has only what was still to come.
    const all = new Set(q.originalList.map((s) => s.queueKey))
    const keys = q.currentList.map((s) => s.queueKey)
    const bar = document.querySelector('[data-testid=track-title]')
    return {
      sameSongs: keys.every((k) => all.has(k)) && new Set(keys).size === keys.length && (p.playerState.isShuffleActive || keys.length === all.size),
      why: `${keys.filter((k) => !all.has(k)).length} not in the original order, ${keys.length - new Set(keys).size} twice, ${all.size} there, shuffle ${p.playerState.isShuffleActive}`,
      inRange: q.currentList.length === 0 ? q.currentSongIndex === 0 : q.currentSongIndex >= 0 && q.currentSongIndex < q.currentList.length,
      isCurrent: q.currentList.length === 0 || q.currentList[q.currentSongIndex]?.queueKey === q.currentSong.queueKey,
      length: q.currentList.length,
      title: q.currentSong.title ?? null,
      shown: bar?.textContent ?? null,
      playing: p.playerState.isPlaying,
      sounds: Boolean(el && !el.paused),
      progress: p.playerProgress.progress,
      time: el?.currentTime ?? -1,
      crashed: Boolean(document.querySelector('[data-testid=page-error]')) || !document.querySelector('nav'),
      loading: document.querySelectorAll('#main-scroll-area .animate-pulse').length,
      // Things that must not stay when nothing moves or is open
      open: document.querySelectorAll('[role=dialog][data-state=open], [role=menu]').length,
      off: document.documentElement.hasAttribute('data-page-off'),
      body: getComputedStyle(document.body).pointerEvents,
      gliding: document.querySelectorAll('[data-gliding]').length,
      dragged: document.querySelectorAll('[data-dragging]').length,
      nodes: document.getElementsByTagName('*').length,
      hash: location.hash,
    }
  })

try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    window.__cp.player.getState().actions.setSongList(list, 0)
  }, real)
  await sleep(1500)
  let most = 0
  let looks = 0
  for (let i = 1; i <= STEPS; i++) {
    const [, name, run] = step()
    last.push(name)
    if (process.env.LOG) console.log(`      ${i} ${name}`)
    try {
      await run()
    } catch (e) {
      // The page was just being loaded again: the next step finds it.
      if (!/context was destroyed|navigat|Target page/i.test(String(e))) throw e
    }
    if (name === 'reload') await up()
    // Sometimes at once, sometimes after the page is there.
    await sleep(pick([0, 30, 120, 120, 400, 900]))
    if (i % 8) continue
    if (proxy) {
      await proxy.clear()
      await up()
      // It asks again after 5, 15 and 30 s; what hangs is given up after 15 s.
      const back = await win
        .waitForFunction(() => !/can.t reach/i.test(document.body.innerText) && !document.querySelector('#main-scroll-area .animate-pulse'), null, { timeout: 65_000, polling: 250 })
        .then(() => true, () => false)
      check('the server is back: the app says so and the page is there', back, `step ${i}, ${await win.evaluate(() => location.hash)}`)
      // What failed on purpose isn't an error of the app.
      const own = s.errors.splice(0).filter((e) => !/Audio (load error|playback failed)|\[request\]|\[mpv\] load failed|\[library\]/.test(e))
      s.errors.push(...own)
    }
    await up()
    await sleep(1600)
    let a = await look()
    const where = () => `step ${i}, ${a.hash}`
    if (a.loading) {
      await sleep(6000)
      a = await look()
    }
    looks++
    most = Math.max(most, a.nodes)
    check('no page of errors, the frame is there', !a.crashed, where())
    check('nothing is still loading', a.loading === 0, `${a.loading} placeholders, ${where()}`)
    check('the queue is in one piece', a.sameSongs && a.inRange && a.isCurrent, `${a.why}; ${JSON.stringify([a.inRange, a.isCurrent, a.length])} ${where()}`)
    check('the player bar shows the song', a.title === null || (a.shown ?? '').includes(a.title), `"${a.shown}" for "${a.title}", ${where()}`)
    check('it sounds when it says so', a.playing === a.sounds || a.length === 0, `says ${a.playing}, sounds ${a.sounds}, ${where()}`)
    const m = miniPage()
    if (m) {
      let b = null
      const agrees = await until(async () => {
        const x = await look()
        b = await shown(m).catch(() => null)
        return !b || (b.title === x.title && (x.title === null || b.play === (x.playing ? 'Pause' : 'Play')))
      }, 4000)
      check('the mini player says the same', Boolean(agrees), `${b?.title} ${b?.play} for ${a.title} ${a.playing}, ${where()}`)
    }
    // A slide that has just begun ends by itself, also in a hidden window.
    const still = a.gliding === 0 || (await until(async () => (await look()).gliding === 0, 2000))
    check('nothing is left of a slide', Boolean(still), where())
    check('no row is still held', a.dragged === 0, where())
    check('the page can be used again', a.open > 0 || (!a.off && a.body !== 'none'), `${a.off} ${a.body}, ${where()}`)
    check('no errors', s.errors.length === 0, s.errors.splice(0).join(' | ').slice(0, 500))
    if (a.playing) {
      const t = a.time
      await sleep(1300)
      const b = await look()
      check('the music goes on', !b.playing || b.time !== t || b.title !== a.title, `at ${t} s, ${where()}`)
    } else if (a.length) {
      // Whatever happened to the song meanwhile: Play plays.
      await act('setPlayingState', true)
      // Seen while it plays, not afterwards: these songs are short, and the
      // last one of the queue stops at 0 when it has ended.
      let b = a
      let heard = false
      for (let n = 0; n < 20 && !heard; n++) {
        await sleep(200)
        b = await look()
        heard = b.sounds && b.time > 0 && (b.time !== a.time || b.title !== a.title)
        // It stood a moment before its end, and that was too short to be
        // seen: once more, now from its start.
        if (n === 5 && !heard && a.time > 0 && b.time === 0 && !b.playing) await act('setPlayingState', true)
      }
      check('Play plays', heard, `${a.time} → ${b.time} s, says ${b.playing}, sounds ${b.sounds}, ${where()}`)
      await act('setPlayingState', false)
    }
    if (looks % 5 === 0) {
      // Wherever the pointer and the keyboard are: Escape gets out of everything.
      for (let n = 0; n < 5; n++) {
        await key('Escape')
        await sleep(450)
      }
      await sleep(500)
      const left = await win.evaluate(() => [...document.querySelectorAll('[role=dialog][data-state=open], [role=menu], .cp-fullscreen-drawer')].map((e) => e.className.toString().slice(0, 40) || e.getAttribute('role')))
      check('Escape closes everything that is open', left.length === 0, `${left.join(', ')}, ${where()}`)
    }
    if (failed > 5) break
  }
  // At rest: everything closed, one page, one click.
  if (proxy) {
    await proxy.clear()
    await up()
    await win.waitForFunction(() => !/can.t reach/i.test(document.body.innerText), null, { timeout: 65_000, polling: 250 }).catch(() => {})
  }
  for (let i = 0; i < 6; i++) {
    await key('Escape')
    await sleep(300)
  }
  await win.evaluate(() => {
    window.__cp.app.getState().settings.setOpenDialog(false)
    window.__cp.player.getState().actions.closeDrawer()
  })
  if (miniPage()) {
    await win.evaluate(() => window.api.mini.toggle())
    const gone = await until(() => !miniPage())
    check('the mini player closes', Boolean(gone))
  }
  await setWindowSize(app, [1440, 900])
  await sleep(1200)
  await hash('/library/albums')
  await sleep(2500)
  // The playlist: every song is still there, and the page shows what the server has.
  const has = await held()
  const left = [...has]
  const lost = mine.filter((id) => {
    const n = left.indexOf(id)
    if (n >= 0) left.splice(n, 1)
    return n < 0
  })
  check('no song of the playlist is lost', lost.length === 0, `${lost.length} of ${mine.length}`)
  await hash(`/library/playlists/${walk}`)
  await sleep(2500)
  // Every row that is drawn, by its place: the page may be where it was left.
  const rows = await win.evaluate(() => [...document.querySelectorAll('#main-scroll-area [data-place]')].map((r) => [Number(r.dataset.place), r.querySelector('span.font-medium')?.textContent]).sort((x, y) => x[0] - y[0]))
  const want = (await api('getPlaylist', { id: walk })).playlist.entry.map((s) => s.title)
  const other = rows.filter(([place, title]) => want[place] !== title)
  check('the page shows the order the server has', rows.length > 5 && other.length === 0, `${rows.length} rows from ${rows[0]?.[0]}, ${other.length} other ones ${other.slice(0, 3)}`)
  console.log(`      the playlist was put in another order: ${has.join() !== mine.join()}`)
  await hash('/library/albums')
  await sleep(1500)
  const a = await look()
  console.log(`${failed ? 'FAIL' : 'PASS'}  ${STEPS} steps with seed ${SEED}: ${looks} looks, ${failed} things wrong`)
  if (process.env.SHOT) await win.screenshot({ path: process.env.SHOT })
  const clicked = await click('#main-scroll-area [data-testid=card-image-link]', { first: true })
  await sleep(1500)
  const b = await look()
  const good = clicked && b.hash !== a.hash && !b.off && b.gliding === 0
  console.log(`${good ? 'PASS' : 'FAIL'}  afterwards a click on an album opens it  (${clicked ? '' : 'nothing to click, '}${a.hash} → ${b.hash})`)
  if (!good) failed++
  console.log(`      elements on the page: at most ${most}, at rest ${b.nodes}`)
} catch (e) {
  failed++
  console.log(`FAIL  stopped after: ${last.slice(-12).join(' → ')}\n${e.stack}`)
} finally {
  await api('deletePlaylist', { id: walk })
  const now = await likes()
  for (const [list, other, call] of [[now, liked, 'unstar'], [liked, now, 'star']])
    for (const x of list.filter((x) => !other.includes(x))) {
      const [kind, id] = x.split(' ')
      await api(call, { [kind]: id })
    }
  await s.close()
  await proxy?.stop()
}
process.exit(failed ? 1 : 0)
