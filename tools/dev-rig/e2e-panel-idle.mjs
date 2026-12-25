// 0.8.0 (F6): while the right-hand panel slides the window has nothing to do.
//
// Every animation is one the compositor can run alone. A single one that it
// can't (a colour, an icon that is an SVG, inline text) wakes the window for
// every picture, and that recalculates all the others on the page, too: about
// 2 ms each time, on every refresh of the screen.
//
//   list      a real press on the button; what runs then, by kind
//   restyled  how often the page is restyled from 60 ms after the start until
//             50 ms before the end. (Chromium itself wakes the page for every
//             picture in the last 40 ms of any animation.)
//
// Where things are meanwhile: e2e-panel-glide.mjs.
// Usage: SIZE=1720x1000 node e2e-panel-idle.mjs [ONLY=albums,home] [THEMES=glass]
import path from 'node:path'
import { api, findPlaylist, go, launch, RIG, sleep } from './perf/lib.mjs'

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failed++
}
const s = await launch({ userData: path.join(RIG, 'userdata-idle'), fresh: true, size: [1440, 900] })
const { win } = s
const list = await findPlaylist('Playlist 300')
const songs = (await api('getPlaylist', { id: list.id })).playlist.entry
const some = (await api('getAlbumList2', { type: 'alphabeticalByName', size: 3, offset: 400 })).albumList2.album[0]

await win.evaluate((l) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  // Home's large cards would go on by themselves meanwhile.
  window.__cp.app.getState().pages.setHomeAutoScrollEnabled(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(l, 0)
  a.setPlayingState(false)
  const area = () => document.querySelector('#main-scroll-area')
  const panel = () => document.querySelector('[data-testid=side-panel-queue]').closest('aside')
  window.__idle = {
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    frame: () => new Promise((r) => requestAnimationFrame(r)),
    click: (id) => document.querySelector(`[data-testid=player-${id}-button]`).click(),
    slides: () => [...area().getAnimations({ subtree: true }), ...panel().getAnimations()].filter(
      (x) => !x.timeline?.source && x.playState !== 'finished' && x.effect.getTiming().duration <= 300,
    ),
  }
}, songs)

/**
 * What runs while it slides, the button pressed by a real pointer (its own
 * answer to the press runs at the same time): everything the compositor can't
 * run alone. Then, only the slide itself: how often the page was restyled on
 * the way, in the quietest of three (a cover that arrives in the queue wakes
 * the page, too).
 */
async function idle(tab) {
  await win.locator(`[data-testid=player-${tab}-button]`).hover()
  await win.mouse.down()
  await sleep(70)
  await win.mouse.up()
  const busy = await win.evaluate(async () => {
    const g = window.__idle
    for (let i = 0; i < 60 && !g.slides().length; i++) await g.frame()
    const can = new Set(['transform', 'translate', 'scale', 'rotate', 'opacity'])
    const out = new Set()
    for (let i = 0; i < 6; i++) {
      for (const a of document.getAnimations()) {
        const el = a.effect?.target
        if (!el || a.playState !== 'running' || a.timeline?.source) continue
        // A property that isn't drawn anywhere (the queue's covers fading in
        // out of view) needs no picture either.
        const props = a.effect.getKeyframes().flatMap((k) => Object.keys(k)).filter((k) => !/^(offset|computedOffset|easing|composite)$/.test(k))
        const bad = props.find((p) => !can.has(p))
        const own = !a.effect.pseudoElement
        const why = bad ?? (own && el instanceof SVGElement ? 'an SVG' : own && getComputedStyle(el).display === 'inline' ? 'inline' : '')
        if (why) out.add(`${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).slice(0, 40)}: ${why}`)
      }
      await g.frame()
    }
    return [...out]
  })
  await win.mouse.move(5, 895)
  await sleep(700)
  let styles = Number.POSITIVE_INFINITY
  for (let i = 0; i < 3; i++) {
    // There and back again, so this slide goes the way the first one did.
    await win.evaluate((t) => window.__idle.click(t), tab)
    await sleep(800)
    styles = Math.min(styles, await restyled(tab))
  }
  return { styles, busy }
}

async function restyled(tab) {
  const events = []
  const on = (e) => events.push(...e.value)
  s.cdp.on('Tracing.dataCollected', on)
  await s.cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' })
  await sleep(200)
  const lasts = await win.evaluate(async (t) => {
    const g = window.__idle
    g.click(t)
    // No waiting for frames in here: that would wake the page by itself.
    await new Promise((done) => {
      const look = () => (g.slides().length ? done() : setTimeout(look, 4))
      look()
    })
    console.timeStamp('slide')
    const ms = Math.min(...g.slides().map((a) => a.effect.getComputedTiming().duration))
    await g.wait(700)
    return ms
  }, tab)
  const done = new Promise((r) => s.cdp.once('Tracing.tracingComplete', r))
  await s.cdp.send('Tracing.end')
  await done
  s.cdp.off('Tracing.dataCollected', on)
  const t0 = events.find((e) => e.name === 'TimeStamp' && /slide/.test(JSON.stringify(e.args)))
  return events.filter((e) => e.name === 'UpdateLayoutTree' && e.pid === t0.pid && e.tid === t0.tid && e.ts > t0.ts + 60_000 && e.ts < t0.ts + (lasts - 50) * 1000).length
}

const PAGES = {
  albums: '/library/albums',
  home: '/',
  artist: `/library/artists/${some.artistId}`,
  album: `/library/albums/${some.id}`,
  playlist: `/library/playlists/${list.id}`,
  songs: '/library/songs',
  favorites: '/library/favorites',
  statistics: '/stats',
}
const ONLY = process.env.ONLY?.split(',')
const THEMES = process.env.THEMES?.split(',') ?? ['glass', 'liquid-glass']

try {
  for (const theme of THEMES) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(900)
    // Everything once: the panel's code and its covers.
    for (const tab of ['queue', 'queue', 'lyrics', 'lyrics']) {
      await win.evaluate((t) => window.__idle.click(t), tab)
      await sleep(900)
    }
    for (const [name, hash] of Object.entries(PAGES)) {
      if (ONLY && !ONLY.some((o) => name.startsWith(o))) continue
      await go(win, '/library/genres', 500)
      await go(win, hash, name === 'statistics' ? 6000 : 2600)
      const tab = name === 'home' || name === 'songs' ? 'lyrics' : 'queue'
      for (const dir of ['in', 'out']) {
        const w = await idle(tab)
        check(`${theme}, ${name}, ${tab} ${dir}: the window has nothing to do`, !w.busy.length && w.styles <= 1, `restyled ${w.styles} times${w.busy.length ? `; not for the compositor: ${w.busy.slice(0, 4).join(' | ')}` : ''}`)
      }
    }
  }
  check('no page errors', s.errors.length === 0, s.errors.join('; '))
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
