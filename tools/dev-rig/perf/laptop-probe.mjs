// Which part of a page makes the right-hand panel's slide drop pictures on a
// real graphics chip (0.8.0). About ten minutes. perf/laptop-test.sh probe is
// the way in; it measures the memory next (memory.mjs).
//
// 1. The Queue sliding in and out six times on three pages, for each build
//    and then for the new one with one part of the look switched off at a time.
//    Only the test's window is changed, by a style sheet; the app isn't.
// 2. A trace of the album page's slide by the app's own recorder.
//
// Environment: BUILDS="name=folder name=folder" (the last one is the new one),
//   OUT, RIG, SIZE, PARTS=0 (only the builds as they are)
import fs from 'node:fs'
import path from 'node:path'
import { go, measured, open, queueButton, SIZE, toTop } from './laptop-lib.mjs'
import { findAlbum, sleep } from './lib.mjs'

const BUILDS = (process.env.BUILDS ?? '').split(/\s+/).filter(Boolean).map((b) => b.split('='))
if (!BUILDS.length) throw new Error('BUILDS="0.7.5=<folder> new=<folder>"')
const OUT = process.env.OUT ?? '.'
fs.mkdirSync(OUT, { recursive: true })
const album = await findAlbum('Big Album')
const PAGES = { 'an album': `/library/albums/${album.id}`, Albums: '/library/albums', Songs: '/library/songs' }

/** One part switched off at a time. Two do nothing to the page, for the noise. */
const PARTS = {
  'as it is': '',
  'no bent glass at all': '[data-lens] { backdrop-filter: none !important }',
  'no bent glass on the panel': 'aside[data-lens] { backdrop-filter: none !important }',
  'no bent glass elsewhere': '[data-lens]:not(aside) { backdrop-filter: none !important }',
  'plain blur instead of bent glass': '[data-lens] { backdrop-filter: blur(6px) !important }',
  'bending maps a quarter as large': 'MAPS',
  'no pinned table head': '.lg-table-band, .lg-table-bg { display: none !important }',
  'no shadows on the page': '#main-scroll-area * { box-shadow: none !important }',
  'no covers on the page': '#main-scroll-area img { visibility: hidden !important }',
  'no table': '#main-scroll-area [role=table] { visibility: hidden !important }',
  'no window background': '.lg-backdrop, .cp-backdrop { display: none !important }',
  'as it is, again': '',
}
/** In the page: every bending map drawn again at half its width and height. */
const smallerMaps = async (on) => {
  window.__maps ??= new Map()
  for (const img of document.querySelectorAll('#lg-lenses feImage')) {
    const href = img.getAttribute('href')
    if (!href) continue
    if (!on) {
      if (window.__maps.has(img)) img.setAttribute('href', window.__maps.get(img))
      continue
    }
    const im = new Image()
    im.src = href
    await im.decode()
    const c = document.createElement('canvas')
    c.width = Math.max(1, im.naturalWidth >> 1)
    c.height = Math.max(1, im.naturalHeight >> 1)
    const x = c.getContext('2d')
    x.imageSmoothingQuality = 'high'
    x.drawImage(im, 0, 0, c.width, c.height)
    window.__maps.set(img, href)
    img.setAttribute('href', c.toDataURL('image/png'))
  }
  if (!on) window.__maps.clear()
}
const slides = (s, n = 6) => async () => {
  for (let i = 0; i < n; i++) {
    await queueButton(s)
    await sleep(900)
  }
}

const report = { when: new Date().toISOString(), size: SIZE, computers: {}, runs: [] }
const lines = []
const say = (l) => {
  console.log(l)
  lines.push(l)
  fs.writeFileSync(path.join(OUT, 'probe.json'), JSON.stringify(report, null, 1))
  fs.writeFileSync(path.join(OUT, 'probe.md'), `${lines.join('\n')}\n`)
}
let bad = 0
const one = async (s, build, theme, page, part) => {
  try {
    const got = await measured(s, slides(s), 200, 300)
    report.runs.push({ build, theme, page, part, ...got })
    say(`| ${build} | ${theme} | ${page} | ${part} | ${got.perSecond} | ${got.refreshesMissed} | ${got.longestPause} | ${got.longestTask} | ${got.pictures ? ((got.busy.drawing ?? 0) / got.pictures).toFixed(1) : '–'} |`)
  } catch (e) {
    bad++
    say(`FAILED ${build} ${theme} ${page} ${part}: ${String(e).slice(0, 200)}`)
  }
}

say('| Build | Theme | Page | Part | pictures per second | refreshes missed | longest pause, ms | longest task, ms | drawing, ms per picture |')
say('|---|---|---|---|---|---|---|---|---|')
for (const [name, dir] of BUILDS) {
  for (const theme of ['liquid-glass', 'glass']) {
    const s = await open(dir, `probe-${name}`, theme)
    report.computers[`${name} ${theme}`] = s.info
    if (s.info.windowFps < s.hz * 0.8) {
      bad++
      console.log(`WARNING  the window was drawn only ${s.info.windowFps} times a second (screen: ${s.hz} Hz). Is it covered, or on another workspace?`)
    }
    for (const [page, hash] of Object.entries(PAGES)) {
      await go(s, hash)
      await toTop(s)
      await slides(s, 4)()
      for (let i = 0; i < 2; i++) await one(s, name, theme, page, 'as it is')
      const last = name === BUILDS.at(-1)[0] && theme === 'liquid-glass'
      if (!last || page === 'Albums' || process.env.PARTS === '0') continue
      for (const [part, css] of Object.entries(PARTS)) {
        await s.win.evaluate((c) => {
          window.__part ??= document.head.appendChild(document.createElement('style'))
          window.__part.textContent = c === 'MAPS' ? '' : c
        }, css)
        // With the panel in the page, so that its own map is there, too.
        if (css === 'MAPS') {
          await queueButton(s)
          await sleep(500)
          await s.win.evaluate(smallerMaps, true)
          await queueButton(s)
        }
        await sleep(500)
        await one(s, name, theme, page, part)
        if (css === 'MAPS') await s.win.evaluate(smallerMaps, false)
      }
      await s.win.evaluate(() => {
        window.__part.textContent = ''
      })
      if (page === 'an album') {
        try {
          const saved = s.win.evaluate(() => window.api.perf.recordTrace())
          await sleep(600)
          await slides(s, 9)()
          const file = await saved
          const to = path.join(OUT, `probe-album-queue-${theme}${path.extname(file)}`)
          fs.copyFileSync(file, to)
          fs.rmSync(file)
          console.log(`trace  ${to}`)
        } catch (e) {
          bad++
          say(`FAILED trace: ${String(e).slice(0, 200)}`)
        }
      }
    }
    await s.close()
  }
}

say('')
say(`${bad} problems`)
process.exit(bad ? 1 : 0)
