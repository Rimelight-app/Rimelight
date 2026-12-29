// Scrolling happens in the compositor (0.8.0, part F): the content of a list
// is painted once and then only moved. In 0.7.5 every step painted it again,
// and on a real screen about every fifth picture came late. Chromium says in
// its trace how it made each frame of a scroll:
//   SCROLL_COMPOSITOR_THREAD   moved only
//   SCROLL_RASTER              painted again (with a graphics card)
//   SCROLL_MAIN_THREAD         laid out and painted by the page (without one)
// Opens every place that scrolls, in both themes, finds what can be scrolled
// there by itself, and scrolls it with one continuous gesture.
// Needs the big library.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-scroll-layers.mjs
//   ONLY=<regex on the place>  THEMES=glass,liquid-glass  CSS=<rule to try>
import path from 'node:path'
import { scrollFrames, scrollersOnScreen } from './lib/scroll-frames.mjs'
import { api, findAlbum, findPlaylist, launch, RIG, setWindowSize, sleep } from './perf/lib.mjs'
import { clickFullscreen } from './lib/open-fullscreen.mjs'

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const THEMES = (process.env.THEMES ?? 'glass,liquid-glass').split(',')
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}

const album = await findAlbum('Fault Test')
const big = await findAlbum('Big Album')
const p300 = await findPlaylist('Playlist 300')
const songs = (await api('getPlaylist', { id: p300.id })).playlist.entry
const genre = ((await api('getGenres')).genres.genre ?? []).sort((a, b) => b.albumCount - a.albumCount)[0]
if (((await api('getStarred2')).starred2?.song ?? []).length < 25)
  for (const x of songs.slice(0, 30)) await api('star', { id: x.id })

// Low, so that short pages scroll, too.
// Enough playlists for a menu that scrolls; gone again at the end.
const mine = []
for (let i = 0; i < 9; i++) mine.push((await api('createPlaylist', { name: `Scroll ${i}`, songId: songs[0].id })).playlist.id)

const SIZE = [1180, 620]
const s = await launch({ userData: path.join(RIG, 'userdata-scroll-layers'), fresh: true, size: SIZE })
const { win, cdp } = s
await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
if (process.env.CSS) await win.addStyleTag({ content: process.env.CSS })

const go = async (hash, ms = 1500) => {
  await win.evaluate((h) => { window.location.hash = h }, hash)
  await sleep(ms)
}
const act = (name, ...args) => win.evaluate(({ name, args }) => window.__cp.player.getState().actions[name](...args), { name, args })
const pressEscape = async (n = 1) => {
  for (let i = 0; i < n; i++) {
    await win.keyboard.press('Escape')
    await sleep(350)
  }
}
const settings = async (page) => {
  await win.evaluate((p) => {
    const x = window.__cp.app.getState().settings
    x.setCurrentPage(p)
    x.setOpenDialog(true)
  }, page)
  await sleep(900)
}
const closeSettings = () => win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false)).then(() => sleep(500))
// Lyrics without times: a plain list. (With times they move by themselves.)
const text = Array.from({ length: 60 }, (_, i) => `Line ${i} of a long song`)
await win.route(/\/rest\/getLyrics(BySongId)?\b/, (r) => r.fulfill({ json: { 'subsonic-response': { status: 'ok', version: '1.16.1', type: 'navidrome', serverVersion: '0.64.2', openSubsonic: true, lyrics: { value: text.join('\n') }, lyricsList: { structuredLyrics: [{ lang: 'eng', synced: false, line: text.map((value) => ({ value })) }] } } } }))

/** A paused song, so the player bar and the fullscreen player have one. */
await act('setSongList', songs.slice(0, 60), 3)
await act('setPlayingState', false)
/** A low window, for a page that fits otherwise. */
const page = (name, hash, height) => ({ name, height, open: () => go(hash) })
const PLACES = [
  page('Home', '/'),
  page('Albums', '/library/albums'),
  page('Artists', '/library/artists'),
  page('Songs', '/library/songs'),
  page('Favorites', '/library/favorites'),
  page('Playlists', '/library/playlists', 330),
  page('Genres', '/library/genres'),
  page('a genre', `/library/genres/${encodeURIComponent(genre.value)}`),
  page('an album', `/library/albums/${album.id}`),
  page('an album of 500 songs', `/library/albums/${big.id}`),
  page('an artist', `/library/artists/${album.artistId}`),
  page('a playlist', `/library/playlists/${p300.id}`),
  page('Statistics', '/stats'),
  { name: 'Search', open: async () => { await go('/search'); await win.locator('#main-scroll-area input').first().fill('tide'); await sleep(1500); await win.mouse.move(600, 300); await win.mouse.wheel(0, 250); await sleep(400) } },
  { name: 'Now playing', open: () => go('/now-playing') },
  { name: 'the Queue panel', open: async () => { await go(`/library/albums/${album.id}`); await act('toggleQueueAction'); await sleep(1200) }, own: 'aside', close: async () => { await act('closeDrawer'); await sleep(700) } },
  { name: 'the Lyrics panel', open: async () => { await act('toggleLyricsAction'); await sleep(1800) }, own: 'aside', close: async () => { await act('closeDrawer'); await sleep(700) } },
  ...['servers', 'appearance', 'audio', 'content', 'desktop', 'privacy', 'history', 'about'].map((p) => ({ name: `Settings, ${p}`, mayFit: /desktop|privacy/.test(p), open: () => settings(p), own: '[role="dialog"]', close: closeSettings })),
  { name: 'keyboard shortcuts', open: async () => { await win.locator('header button[aria-haspopup="menu"]').last().click(); await sleep(500); await win.getByRole('menuitem', { name: /shortcuts/i }).first().click(); await sleep(900) }, own: '[role="dialog"]', mayFit: true, close: () => pressEscape() },
  { name: 'song info', open: async () => { await go(`/library/albums/${album.id}`); await win.locator('[data-test-id="table-row"]').nth(1).click({ button: 'right' }); await sleep(500); await win.getByRole('menuitem', { name: /info/i }).first().click(); await sleep(1000) }, own: '[role="dialog"]', close: () => pressEscape() },
  { name: 'add to playlist', open: async () => { await win.locator('[data-test-id="table-row"]').nth(1).click({ button: 'right' }); await sleep(500); await win.getByRole('menuitem', { name: /Add to playlist/ }).first().hover(); await win.keyboard.press('ArrowRight'); await sleep(900) }, own: '[role="menu"]', close: () => pressEscape(2) },
  { name: 'the genre filter', open: async () => { await go(`/library/albums?filter=byGenre&genre=${encodeURIComponent(genre.value)}`); await win.locator('#main-scroll-area button[role="combobox"], #main-scroll-area button[aria-haspopup="dialog"]').first().click(); await sleep(700) }, own: '[data-radix-popper-content-wrapper]', close: () => pressEscape() },
  { name: 'the command menu', open: async () => { await go('/'); await win.keyboard.press('Control+k'); await sleep(700); await win.keyboard.type('tide'); await sleep(1300) }, own: '[role="dialog"]', close: () => pressEscape(2) },
  { name: 'fullscreen, queue', open: () => fullscreen('Queue'), own: '.cp-fullscreen-drawer', close: () => pressEscape(2) },
  { name: 'fullscreen, lyrics', open: () => fullscreen('Lyrics'), own: '.cp-fullscreen-drawer', close: () => pressEscape(2) },
]
async function fullscreen(list) {
  await go(`/library/albums/${album.id}`)
  await clickFullscreen(win)
  await sleep(1600)
  const drawer = win.locator('.cp-fullscreen-drawer')
  // Its list may be open from the last time.
  const there = list === 'Queue' ? drawer.locator('[data-testid="queue-remove"]') : drawer.getByText('Line 3 of a long song')
  if (!(await there.count()))
    await drawer.getByRole('button', { name: list, exact: true }).first().click()
  await sleep(1500)
}

for (const theme of THEMES) {
  await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
  await sleep(500)
  for (const p of PLACES) {
    if (ONLY && !ONLY.test(p.name)) continue
    const label = `${theme === 'glass' ? 'Glass' : 'Liquid Glass'}, ${p.name}`
    try {
      if (p.height) await setWindowSize(s.app, [1180, p.height])
      await p.open()
      const all = await scrollersOnScreen(win)
      const mine = []
      for (const x of all) {
        const inside = p.own ? await win.evaluate(([n, own]) => Boolean(document.querySelector(`[data-scroller="${n}"]`)?.closest(own)), [x.n, p.own]) : true
        // A list inside another one first: afterwards it is somewhere else.
        if (inside) mine.unshift(x)
      }
      if (process.env.LIST) console.log(label, JSON.stringify(mine.map((x) => x.name)))
      if (!mine.length && p.mayFit) {
        console.log(`  --  ${label}: all of it fits`)
        continue
      }
      if (!mine.length) {
        check(`${label}: something scrolls there`, false, `on screen: ${all.map((x) => x.name).join(', ') || 'nothing'}`)
        continue
      }
      for (const x of mine) {
        const axis = x.down ? 'yDistance' : 'xDistance'
        const states = await scrollFrames(cdp, () => cdp.send('Input.synthesizeScrollGesture', { x: Math.round(x.x), y: Math.round(x.y), [axis]: -700, speed: 1000, gestureSourceType: 'mouse' }))
        const moved = await win.evaluate((n) => { const e = document.querySelector(`[data-scroller="${n}"]`); return e ? Math.round(e.scrollTop + e.scrollLeft) : null }, x.n)
        const good = states.SCROLL_COMPOSITOR_THREAD ?? 0
        const bad = Object.entries(states).filter(([k]) => k !== 'SCROLL_COMPOSITOR_THREAD')
        // A list that is only a few pixels too long has no frames to look at.
        if (moved !== null && moved < 24 && !bad.length) { console.log(`  --  ${label}, ${x.name}: only ${moved} px to scroll`); continue }
        check(`${label}${mine.length > 1 ? `, ${x.name}` : ''}`, good >= 3 && !bad.length, `${moved} px, ${Object.entries(states).map(([k, v]) => `${v} ${k}`).join(', ') || 'no scroll frames'}`)
      }
    } catch (e) {
      check(label, false, String(e.message ?? e).split('\n')[0].slice(0, 200))
    } finally {
      await p.close?.().catch(() => {})
      if (p.height) await setWindowSize(s.app, SIZE)
    }
  }
}
// With a dialog or a menu open, the wheel doesn't move the page behind it.
if (!ONLY || ONLY.test('behind')) {
  const top = () => win.evaluate(() => document.querySelector('#main-scroll-area [data-radix-scroll-area-viewport]').scrollTop)
  const wheel = async () => { await win.mouse.move(260, 330); await win.mouse.wheel(0, 300); await sleep(400) }
  await go('/library/albums')
  await wheel()
  check('the page scrolls with nothing over it', (await top()) > 100, `${await top()} px`)
  for (const [name, open, close] of [
    ['a dialog', () => settings('about'), closeSettings],
    ['a menu', async () => { await win.locator('header button[aria-haspopup="menu"]').last().click(); await sleep(500) }, () => pressEscape()],
  ]) {
    await open()
    const before = await top()
    await wheel()
    check(`the page stays where it is behind ${name}`, (await top()) === before, `${before} → ${await top()} px`)
    await close()
  }
}
for (const id of mine) await api('deletePlaylist', { id })
check('no errors in the window', !s.errors.length, s.errors[0] ?? '')
await s.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
