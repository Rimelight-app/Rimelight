// The 0.7.1 "look" screenshots (Testing B): Home, Albums, an album page, the
// 10 000-song playlist, Queue and Lyrics panels open, Settings → Appearance
// and → About, the fullscreen player, a menu and a tooltip — on a frozen
// clock with a paused song, for comparing two builds pixel by pixel
// (perf/pixel-diff.mjs). Random server lists (Home's "Explore") are asked for
// in a fixed order so two runs show the same albums.
// CROPS=1 also saves the glass pieces cut out at 100 % (player bar, top
// pieces, Queue panel, menu, tooltip), for the Liquid Glass checkpoint.
// Usage (from tools/dev-rig):
//   THEME=glass|liquid-glass COVER=white|black|fault [BG=dim|normal|vivid|off]
//   SIZE=1440x900 perf/xrun.sh node perf/look-shots.mjs <out dir>
import fs from 'node:fs'
import path from 'node:path'
import { PNG } from 'pngjs'
import { api, findAlbum, findPlaylist, go, launch, RIG, sleep } from './lib.mjs'

const outDir = process.argv[2]
if (!outDir) throw new Error('usage: look-shots.mjs <out dir>')
fs.mkdirSync(outDir, { recursive: true })
const THEME = process.env.THEME || 'glass'
const COVER = process.env.COVER || 'fault'
const CROPS = process.env.CROPS === '1'

const s = await launch({
  userData: `${RIG}/userdata-look-${THEME}`,
  fresh: true,
})
const { win } = s
// Fixed order instead of random lists.
await win.context().route(/\/rest\/getAlbumList2?\b.*type=(random|recent|frequent|highest)/, (route) =>
  route.continue({
    url: route
      .request()
      .url()
      .replace('type=random', 'type=alphabeticalByName'),
  }),
)
await win.context().route(/\/rest\/getRandomSongs\b/, (route) =>
  route.continue({
    url: route
      .request()
      .url()
      .replace('getRandomSongs', 'getSongsByGenre')
      .concat('&genre=Rock'),
  }),
)
await win.reload()
await win.waitForLoadState('domcontentloaded')
await sleep(3000)
await win
  .evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  .catch(() => {})
await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), THEME)
if (process.env.BG)
  await win.evaluate(
    (b) => window.__cp.settings.getState().set({ backdrop: b }),
    process.env.BG,
  )
await sleep(800)

await win.evaluate(() => {
  const realNow = performance.now.bind(performance)
  const realRaf = window.requestAnimationFrame.bind(window)
  window.__clock = realNow()
  performance.now = () => window.__clock
  window.requestAnimationFrame = (cb) => realRaf(() => cb(window.__clock))
})
const advance = (ms) => win.evaluate((t) => (window.__clock += t), ms)

async function shot(name, { keepMouse = false } = {}) {
  await advance(5000)
  await win.evaluate(() => {
    // Finish CSS transitions and animations (not the progress bar's: the song
    // is paused, so it has none).
    for (const a of document.getAnimations()) a.finish?.()
  })
  if (!keepMouse) {
    await win.evaluate(() => document.activeElement?.blur?.())
    await win.mouse.move(2, 400)
  }
  await sleep(900)
  const file = path.join(outDir, `${name}.png`)
  await win.screenshot({ path: file })
  console.log(`saved ${name}`)
  return file
}

function crop(file, name, box) {
  const src = PNG.sync.read(fs.readFileSync(file))
  const x = Math.max(0, Math.round(box.x))
  const y = Math.max(0, Math.round(box.y))
  const w = Math.min(src.width - x, Math.round(box.width))
  const h = Math.min(src.height - y, Math.round(box.height))
  const out = new PNG({ width: w, height: h })
  PNG.bitblt(src, out, x, y, w, h, 0, 0)
  fs.writeFileSync(path.join(outDir, `crop-${name}.png`), PNG.sync.write(out))
}
const boxOf = async (sel, pad = 14) => {
  const b = await win.locator(sel).first().boundingBox()
  return (
    b && {
      x: b.x - pad,
      y: b.y - pad,
      width: b.width + 2 * pad,
      height: b.height + 2 * pad,
    }
  )
}

// The song: the white or black cover (bright / dark), or the rig's usual one.
const coverAlbum =
  COVER === 'white'
    ? await findAlbum('Perf Colours 1 White')
    : COVER === 'black'
      ? await findAlbum('Perf Colours 2 Black')
      : await findAlbum('Fault Test')
const songs = (await api('getAlbum', { id: coverAlbum.id })).album.song
await win.evaluate((list) => {
  const a = window.__cp.player.getState().actions
  a.setSongList(list, 0)
  a.setPlayingState(false)
}, songs)
await sleep(1500)
await win.evaluate(() => {
  for (const el of document.querySelectorAll('audio')) el.currentTime = 0
  window.__cp.player.getState().actions.setProgress(0)
})
await sleep(800)
const p10k = await findPlaylist('Big Playlist 10000')

const home = await (async () => {
  await go(win, '/', 4500)
  return shot('home')
})()
await go(win, '/library/albums', 3500)
await shot('albums')
await go(win, `/library/albums/${coverAlbum.id}`, 3000)
const albumShot = await shot('album')
await go(win, `/library/playlists/${p10k.id}`, 4000)
await shot('playlist-10000')

await go(win, '/library/albums', 3000)
await win.evaluate(() =>
  window.__cp.player.getState().actions.toggleQueueAction(),
)
await sleep(1200)
const queueShot = await shot('queue-panel')
await win.evaluate(() => {
  const a = window.__cp.player.getState().actions
  a.setLyricsState(true)
  a.setQueueState(false)
})
await sleep(1200)
await shot('lyrics-panel')
if (CROPS) crop(queueShot, 'queue-panel', await boxOf('aside', 16))
await win.evaluate(() => window.__cp.player.getState().actions.closeDrawer())
await sleep(800)

for (const page of ['appearance', 'about']) {
  await win.evaluate((p) => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage(p)
    st.setOpenDialog(true)
  }, page)
  await sleep(1500)
  await shot(`settings-${page}`)
}
await win.evaluate(() =>
  window.__cp.app.getState().settings.setOpenDialog(false),
)
await sleep(800)

await win.evaluate(() =>
  window.__cp.player.getState().fullscreen.setIsFullscreen(true),
)
await sleep(2000)
await shot('fullscreen')
await win.evaluate(() =>
  window.__cp.player.getState().fullscreen.setIsFullscreen(false),
)
await sleep(1500)

// A menu: right-click on a song in the album.
await go(win, `/library/albums/${coverAlbum.id}`, 3000)
await win
  .locator('[data-test-id="table-row"]')
  .first()
  .click({ button: 'right' })
await sleep(900)
const menuShot = await shot('menu', { keepMouse: true })
if (CROPS) crop(menuShot, 'menu', await boxOf('[role="menu"]', 18))
await win.keyboard.press('Escape')
await sleep(600)

// A tooltip: the player bar's queue button.
const q = await win.locator('[data-testid="player-queue-button"]').boundingBox()
await win.mouse.move(q.x + q.width / 2, q.y + q.height / 2)
await sleep(1200)
const tipShot = await shot('tooltip', { keepMouse: true })
if (CROPS) {
  crop(
    tipShot,
    'tooltip',
    await boxOf('[role="tooltip"], [data-radix-popper-content-wrapper]', 18),
  )
  crop(home, 'player-bar', await boxOf('footer', 16))
  const vw = await win.evaluate(() => window.innerWidth)
  crop(albumShot, 'top-pieces', { x: 0, y: 0, width: vw, height: 96 })
}
await s.close()
process.exit(0)
