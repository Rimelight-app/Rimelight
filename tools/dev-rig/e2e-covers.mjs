// 0.8.0 (F3): which covers are asked for, and how large.
//
//   sizes   every page, the panel, the fullscreen player and the search ask
//           only for the sizes of src/utils/cover-size.ts (nine before)
//   unseen  a page's carousels don't load the cards that aren't in view
//   flying  a scroll so fast that no cover can be made out loads almost none
//           (1 000 before for 60 000 px of Albums), and where it ends every
//           cover is there
//   again   a page that is opened a second time has its covers at once
//
// Usage: node e2e-covers.mjs   REPORT_ONLY=1 for a baseline of an older build
import path from 'node:path'
import { api, findAlbum, findPlaylist, go, launch, RIG, sleep } from './perf/lib.mjs'
import { clickFullscreen } from './lib/open-fullscreen.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
let failed = 0
const check = (name, ok, detail = '') => {
  const tag = ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'
  console.log(`${tag}  ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
const SIZES = ['100', '150', '300', '400', '800']

const s = await launch({ userData: path.join(RIG, 'userdata-covers'), fresh: true, size: [1440, 900] })
const { win, cdp } = s
const asked = []
const askedIds = []
await cdp.send('Network.enable')
cdp.on('Network.requestWillBeSent', (e) => {
  if (!e.request.url.includes('/getCoverArt')) return
  asked.push(new URL(e.request.url).searchParams.get('size'))
  askedIds.push(new URL(e.request.url).searchParams.get('id'))
})
/** Covers in view: how many there are, how many can be seen by now. */
const covers = () =>
  win.evaluate(() => {
    const view = document.querySelector('#main-scroll-area').getBoundingClientRect()
    const all = [...document.querySelectorAll('#main-scroll-area [data-testid=card-image]')].filter((i) => {
      const r = i.getBoundingClientRect()
      return r.bottom > view.top && r.top < view.bottom && r.right > view.left && r.left < view.right
    })
    return { all: all.length, there: all.filter((i) => i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity === '1').length }
  })

try {
  const album = await findAlbum('Fault Test')
  const list = await findPlaylist('Playlist 300')
  const songs = (await api('getPlaylist', { id: list.id })).playlist.entry
  await win.evaluate((l) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setSongList(l, 0)
    a.setPlayingState(false)
  }, songs)

  for (const page of [
    '/', '/library/albums', `/library/albums/${album.id}`, `/library/artists/${album.artistId}`,
    '/library/artists', '/library/songs', '/library/favorites', '/library/playlists',
    `/library/playlists/${list.id}`, '/library/genres', '/search', '/stats', '/now-playing',
  ])
    await go(win, page, 1500)
  await win.locator('[data-testid=player-queue-button]').first().click()
  await sleep(1200)
  await clickFullscreen(win)
  await sleep(2000)
  await win.keyboard.press('Escape')
  await sleep(800)
  await win.locator('[data-testid=player-queue-button]').first().click()
  await sleep(800)
  const other = [...new Set(asked)].filter((x) => !SIZES.includes(x))
  check('covers come in five sizes only', asked.length > 50 && !other.length, `${asked.length} covers, sizes ${[...new Set(asked)].sort().join(' ')}`)

  // An album with a carousel under it, wider than the window.
  await go(win, '/library/genres', 800)
  askedIds.length = 0
  await go(win, '/', 2500)
  // One that is still in memory shows without asking for it; so does the cover
  // of an album that also stands in a row in view (new and often played).
  const cards = await win.evaluate((asked) => {
    const id = (i) => new URL(i.src).searchParams.get('id')
    const away = (i) => {
      const r = i.getBoundingClientRect()
      return r.left > innerWidth + 150 || r.top > innerHeight + 150
    }
    const images = [...document.querySelectorAll('#main-scroll-area img')].filter((i) => i.getAttribute('src'))
    const seen = new Set(images.filter((i) => !away(i)).map(id))
    const all = [...document.querySelectorAll('#main-scroll-area [data-testid=card-image]')]
    const far = all.filter(away)
    const early = far.filter((i) => i.getAttribute('src') && asked.includes(id(i)) && !seen.has(id(i)))
    return {
      all: all.length,
      far: far.length,
      loaded: early.length,
      which: early.slice(0, 3).map((i) => {
        const r = i.getBoundingClientRect()
        return `${id(i)} at ${Math.round(r.left)}, ${Math.round(r.top)}`
      }),
    }
  }, askedIds)
  check('cards that are not in view wait with their covers', cards.far > 5 && cards.loaded === 0, JSON.stringify(cards))

  await go(win, '/library/albums', 2500)
  asked.length = 0
  const before = await win.evaluate(() => document.querySelector('#main-scroll-area #scroll-viewport').scrollTop)
  await win.mouse.move(760, 520)
  const loads = win.evaluate(() => {
    let n = 0
    const on = (e) => { if (e.target.src?.includes('getCoverArt')) n++ }
    document.addEventListener('load', on, true)
    return new Promise((r) => { window.__loads = () => { document.removeEventListener('load', on, true); r(n) } })
  })
  for (let i = 0; i < 60; i++) {
    await win.mouse.wheel(0, 700)
    await sleep(35)
  }
  await sleep(1800)
  const moved = (await win.evaluate(() => { window.__loads(); return document.querySelector('#main-scroll-area #scroll-viewport').scrollTop })) - before
  const passed = Math.round((moved / 235) * 6)
  const n = await loads
  check('a list that rushes past loads few of its covers', moved > 20_000 && n < passed / 3, `${n} loaded, ${passed} passed`)
  const end = await covers()
  check('where it stops every cover is there', end.all >= 18 && end.there === end.all, JSON.stringify(end))

  // The ones that were drawn then: a row more or less may be drawn now.
  const drawn = () => win.evaluate(() => [...document.querySelectorAll('#main-scroll-area [data-testid=card-image]')].map((i) => new URL(i.src).searchParams.get('id')))
  const had = new Set(await drawn())
  await go(win, '/library/genres', 1500)
  askedIds.length = 0
  await win.evaluate(() => { window.location.hash = '/library/albums' })
  await win.waitForSelector('#main-scroll-area [data-testid=card-image]')
  await sleep(500)
  const again = await covers()
  const twice = askedIds.filter((id) => had.has(id)).length
  const same = (await drawn()).filter((id) => had.has(id)).length
  check(
    'opened again, the page has its covers without asking for them',
    same > 30 && twice === 0 && again.there === again.all,
    `${JSON.stringify(again)}, ${twice} of ${same} asked for again`,
  )
  check('no page errors', s.errors.length === 0, s.errors.join('; '))
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
