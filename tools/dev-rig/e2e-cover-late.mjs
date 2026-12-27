// Opening the fullscreen player when its big cover isn't there yet (0.7.5):
// the picture is slow, the server is gone, or the song has no cover. The
// player opens at once either way, a cover is on screen in every frame of the
// motion and after it, and the sharper picture replaces it without a fade.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-cover-late.mjs
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'
import { FULLSCREEN } from './lib/open-fullscreen.mjs'

const albums = (await api('getAlbumList2', { type: 'newest', size: 60 })).albumList2.album
// First the albums with a sharp cover (600 px in the big library; the others
// have 240 px there, where "sharper" can't be seen).
const sharp = (await api('search3', { query: 'Perf Colours', albumCount: 8, songCount: 0, artistCount: 0 })).searchResult3.album ?? []
albums.unshift(...sharp)
const songs = []
for (const a of albums) {
  const song = (await api('getAlbum', { id: a.id })).album.song?.[0]
  if (song?.coverArt && !songs.some((x) => x.coverArt === song.coverArt)) songs.push(song)
  if (songs.length >= 8) break
}
const s = await launch({ size: [1280, 800], userData: path.join(RIG, 'userdata-cover-late'), fresh: true })
const { win } = s
const reportOnly = process.env.REPORT_ONLY === '1'
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : reportOnly ? 'NOTE' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
let mode = 'normal'
await win.route(/\/rest\/getCoverArt/, async (route) => {
  const u = new URL(route.request().url())
  const size = Number(u.searchParams.get('size') ?? 9999)

  if (mode === 'slow' && size >= 800) await sleep(1800)
  if (mode === 'gone') return route.abort().catch(() => {})
  if (mode === 'none') return route.fulfill({ status: 404, body: '', headers: { 'access-control-allow-origin': '*' } }).catch(() => {})
  await route.continue().catch(() => {})
})
/** From the press on, for `ms`: what the listener sees of the cover. */
const watch = (ms) =>
  win.evaluate(async ([ms, button]) => {
    const out = []
    const t0 = performance.now()
    document.querySelector(button).click()
    while (performance.now() - t0 < ms) {
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))
      const ready = (i) => i.complete && i.naturalWidth > 0
      const fly = document.querySelector('[data-testid=cover-flight]')
      const box = document.querySelector('[data-testid=fullscreen-cover]')
      const sheet = document.querySelector('.cp-fullscreen-drawer')
      const still = box ? [...box.querySelectorAll('img')].filter((i) => ready(i) && Number(getComputedStyle(i).opacity) > 0.99) : []
      out.push({
        t: Math.round(performance.now() - t0),
        top: sheet ? Math.round(sheet.getBoundingClientRect().top) : null,
        flying: Boolean(fly && [...fly.querySelectorAll('img')].some(ready)),
        placed: still.length > 0 && getComputedStyle(box).opacity !== '0',
        width: still.length ? Math.max(...still.map((i) => i.naturalWidth)) : 0,
        broken: box ? [...box.querySelectorAll('img')].some((i) => i.complete && !i.naturalWidth) : false,
      })
    }
    return out
  }, [ms, FULLSCREEN])
const last = () => win.evaluate(() => window.__cp.coverFlight?.at(-1) ?? {})
const close = async () => {
  await win.keyboard.press('Escape')
  await sleep(900)
}
let used = 0
const play = async () => {
  await win.evaluate(({ list, i }) => {
    const a = window.__cp.player.getState().actions
    a.setSongList(list, i)
    a.setPlayingState(false)
  }, { list: songs, i: used++ })
  await sleep(1500)
}
try {
  await win.evaluate(() => {
    window.__cp.app.getState().update.setOpenDialog(false)
    window.location.hash = '/library/artists'
  })
  await sleep(1500)
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(600)
    // The big picture takes 1.8 s.
    mode = 'slow'
    await play()
    let f = await watch(3200)
    let start = f.findIndex((x) => x.top !== null && x.top < 780)
    let gap = f.slice(start).filter((x) => !x.flying && !x.placed)
    let end = f.at(-1)
    const small = f.filter((x) => x.placed && x.width && x.width < 700)
    check(`${theme}: slow picture: the player opens at once`, f[start].t < 500 && (await last()).result === 'landed', `moving after ${f[start].t} ms; ${JSON.stringify(await last())}`)
    check(`${theme}: slow picture: a cover in every frame`, gap.length === 0, `${gap.length} of ${f.length - start} without`)
    check(`${theme}: slow picture: the bar's picture first, then the sharp one, no fade`, small.length > 0 && end.width >= 300 && end.width > small[0].width, `${small[0]?.width} → ${end.width} px at ${f.find((x) => x.width === end.width)?.t} ms`)
    await close()
    // The server is gone after the bar has its picture.
    mode = 'normal'
    await play()
    mode = 'gone'
    f = await watch(2200)
    start = f.findIndex((x) => x.top !== null && x.top < 780)
    gap = f.slice(start).filter((x) => !x.flying && !x.placed)
    check(`${theme}: no server: it opens, the cover travels and stays`, (await last()).result === 'landed' && gap.length === 0 && !f.some((x) => x.broken), `${gap.length} frames without, ${JSON.stringify(await last())}`)
    await close()
    // No picture at all.
    mode = 'none'
    await play()
    f = await watch(1500)
    start = f.findIndex((x) => x.top !== null && x.top < 780)
    end = f.at(-1)
    check(`${theme}: no cover: it opens at once, nothing travels, nothing is broken`, f[start].t < 500 && end.top === 0 && (await last()).result === 'stayed' && !f.some((x) => x.broken), JSON.stringify(await last()))
    await close()
  }
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
