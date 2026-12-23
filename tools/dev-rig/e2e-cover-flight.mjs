// The cover travels between the player bar and the fullscreen player (0.7.5).
// Holds the real animations at chosen times and measures what is drawn, in
// Glass and Liquid Glass:
//   - both ends within 1 CSS px of the real covers (SCALE=1.25, 1.5 too), at
//     three window sizes, with Lyrics, Queue and no panel;
//   - the path at 0/75/150/225/300 ms against Android 1.7.2's curve;
//   - turning round at 25/50/80 % both ways, open–close–open, Escape;
//   - a song change, a resize and reduced motion on the way;
//   - what doesn't travel (no artwork, a live cover, reduced motion), and
//     why: an eligible cover that stays is a failure;
//   - CYCLES=n: open and close again and again, nothing left behind.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-cover-flight.mjs
//   SHOTS=<dir> saves the held frames. THEMES=glass,liquid-glass
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { api, launch, RIG, setWindowSize, sleep } from './perf/lib.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const rules = await import(pathToFileURL(path.join(here, '../../src/app/components/fullscreen/cover-flight-rules.ts')).href)
const SCALE = Number(process.env.SCALE || 1)
const CYCLES = Number(process.env.CYCLES || 6)
const SHOTS = process.env.SHOTS
const THEMES = (process.env.THEMES || 'glass,liquid-glass').split(',')
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
assert.ok(songs.length >= 3)
const s = await launch({
  size: [1280, 800],
  userData: path.join(RIG, `userdata-cover-flight-${SCALE}`),
  fresh: true,
  args: SCALE === 1 ? [] : [`--force-device-scale-factor=${SCALE}`],
})
const { win, app, cdp } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const T = { timeout: 8000 }
try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(false)
  }, songs)
  // Page helpers: hold every animation of the trip at a time, and measure.
  await win.evaluate(() => {
    const sheet = () => document.querySelector('.cp-fullscreen-drawer')
    const bar = () => document.querySelector('.cp-player-bar [data-cover-hover]')?.parentElement
    const full = () => document.querySelector('[data-testid=fullscreen-cover]')
    const layer = () => document.querySelector('[data-testid=cover-flight]')
    const box = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, side: r.width }
    }
    // The motion's own fallback (it ends a trip the browser never reports)
    // would end a held one: not while holding.
    const real = window.setTimeout
    window.setTimeout = (fn, ms, ...rest) => (window.__fly?.holding && ms >= 500 && ms <= 801 ? 0 : real(fn, ms, ...rest))
    window.__fly = {
      holding: false,
      box,
      layer,
      trip: () => [...(sheet()?.getAnimations() ?? []), ...(layer()?.getAnimations({ subtree: true }) ?? [])].filter((a) => !(a instanceof CSSTransition)),
      hold(ms) {
        for (const a of this.trip()) {
          a.pause()
          a.currentTime = ms
        }
      },
      play() {
        this.holding = false
        for (const a of this.trip()) a.play()
      },
      read() {
        const l = layer()
        const big = l?.children[0]
        const small = l?.children[1]
        const st = sheet() && getComputedStyle(sheet())
        const clip = big && [...big.children].find((c) => c.querySelector('img'))
        return {
          picture: box(big),
          small: small && Number(getComputedStyle(small).opacity) > 0.01 ? box(small) : null,
          radius: big ? Number.parseFloat(getComputedStyle(clip).borderTopLeftRadius) * (big.getBoundingClientRect().width / big.offsetWidth) : null,
          shadow: big ? Number(getComputedStyle(big.children[0]).opacity) : null,
          bar: box(bar()),
          full: box(full()),
          barRadius: Math.min(Number.parseFloat(getComputedStyle(bar()).borderTopLeftRadius), bar().offsetWidth / 2),
          hidden: [bar(), full()].map((e) => (e ? getComputedStyle(e).opacity === '0' : null)),
          sheetY: sheet() ? sheet().getBoundingClientRect().top : null,
          sheetH: sheet()?.offsetHeight ?? null,
          sheetOpacity: st ? Number(st.opacity) : null,
          images: l ? [...l.querySelectorAll('img')].every((i) => i.complete && i.naturalWidth > 0) : null,
        }
      },
      log: () => window.__cp.coverFlight.map((e) => ({ ...e })),
    }
  })
  const read = () => win.evaluate(() => window.__fly.read())
  const log = () => win.evaluate(() => window.__fly.log())
  const press = () => win.evaluate(() => document.querySelector('[data-testid=track-fullscreen-button]').click())
  const flying = () =>
    win.waitForFunction(() => window.__fly.layer() && window.__fly.trip().length > 4, null, { ...T, polling: 'raf' }).catch((e) => {
      check('the cover travels', false, 'no cover took off')
      throw e
    })
  const opened = () => win.waitForFunction(() => document.querySelector('.cp-fullscreen-drawer')?.getBoundingClientRect().top === 0 && !window.__fly.layer() && !window.__fly.trip().length && window.__cp.player.getState().fullscreen.isFullscreen, null, T)
  const closed = () => win.waitForFunction(() => !document.querySelector('.cp-fullscreen-drawer') && !window.__fly.layer(), null, T)
  const clean = async (name) => {
    const r = await win.evaluate(() => ({
      away: document.querySelectorAll('[data-cover-away]').length,
      layers: document.querySelectorAll('[data-testid=cover-flight]').length,
      page: getComputedStyle(document.querySelector('.cp-player-bar')).visibility,
      barLens: document.querySelector('.cp-player-bar').hasAttribute('data-lens'),
      liquid: document.documentElement.classList.contains('liquid-glass'),
    }))
    check(`${name}: covers back, page back`, !r.away && !r.layers && r.page === 'visible' && (!r.liquid || r.barLens), JSON.stringify(r))
  }
  const near = (a, b, px = 1) => a && b && Math.abs(a.x - b.x) <= px && Math.abs(a.y - b.y) <= px && Math.abs(a.side - b.side) <= px
  const fmt = (b) => (b ? `${b.x.toFixed(1)},${b.y.toFixed(1)} ${b.side.toFixed(1)}` : 'none')
  // Held right after it starts: opening from the bar, closing from the player.
  const start = async (what) => {
    await win.evaluate(() => {
      window.__fly.holding = true
    })
    await what()
    await flying()
    await win.evaluate(() => window.__fly.hold(0))
    await sleep(60)
  }
  const shot = async (name) => SHOTS && win.screenshot({ path: path.join(SHOTS, `${name}.png`) })

  for (const theme of THEMES) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await setWindowSize(app, [1280, 800])
    await sleep(900)
    // Once, so the big cover is in the cache like on any later opening.
    await press()
    await opened()
    await sleep(500)
    await win.keyboard.press('Escape')
    await closed()

    for (const panel of ['lyrics', 'queue', 'none']) {
      // The panel choice is made in the player and kept only while open: the
      // default is Lyrics, so Queue and none are checked on the way back.
      const rest = await read()
      await start(press)
      const at0 = await read()
      if (panel === 'lyrics') {
        check(`${theme}: starts exactly on the bar's cover`, near(at0.picture, rest.bar) && Math.abs(at0.radius - rest.barRadius) < 0.6, `${fmt(at0.picture)} r${at0.radius.toFixed(1)} / ${fmt(rest.bar)} r${rest.barRadius}`)
        check(`${theme}: pictures decoded, real covers not drawn twice`, at0.images && at0.hidden[0] && at0.hidden[1])
        await win.evaluate(() => window.__fly.hold(300))
        await sleep(60)
        const end = await read()
        const bar = { ...rest.bar, radius: rest.barRadius }
        const full = { ...end.full, radius: 24 }
        check(`${theme}: ends exactly on the fullscreen cover`, near(end.picture, end.full) && Math.abs(end.radius - 24) < 0.6 && end.shadow > 0.99, `${fmt(end.picture)} / ${fmt(end.full)} shadow ${end.shadow}`)
        const rows = []
        let worst = 0
        for (const ms of [0, 75, 150, 225, 300]) {
          await win.evaluate((m) => window.__fly.hold(m), ms)
          await sleep(50)
          const now = await read()
          const p = rules.progressAt(ms, 0, 1)
          const want = rules.poseAt(bar, full, p)
          const d = Math.max(Math.abs(now.picture.x - want.x), Math.abs(now.picture.y - want.y), Math.abs(now.picture.side - want.side), Math.abs(now.sheetY - (1 - p) * now.sheetH), Math.abs(now.radius - want.radius))
          worst = Math.max(worst, d)
          rows.push(`${ms} ms p ${p.toFixed(3)} off ${d.toFixed(2)}`)
          await shot(`${theme}-open-${String(ms).padStart(3, '0')}`)
        }
        check(`${theme}: picture and sheet follow Android's curve together`, worst <= 1, rows.join('; '))
      }
      await win.evaluate(() => window.__fly.play())
      await opened()
      if (panel !== 'lyrics') {
        await win.evaluate((p) => {
          const b = [...document.querySelectorAll('.cp-fullscreen-drawer .glass-chip button')]
          b[p === 'queue' ? 1 : 0].click()
        }, panel)
        await sleep(300)
      }
      const open = await read()
      await start(() => win.keyboard.press('Escape'))
      const c0 = await read()
      check(`${theme}, ${panel}: leaves from the real fullscreen cover`, near(c0.picture, open.full), `${fmt(c0.picture)} / ${fmt(open.full)}`)
      if (panel === 'none') for (const ms of [0, 75, 150, 225]) {
        await win.evaluate((m) => window.__fly.hold(m), ms)
        await sleep(50)
        await shot(`${theme}-close-${String(ms).padStart(3, '0')}`)
      }
      await win.evaluate(() => window.__fly.hold(299.9))
      await sleep(60)
      const c1 = await read()
      const drawn = c1.small ?? c1.picture
      check(`${theme}, ${panel}: back exactly on the bar's cover`, near(drawn, rest.bar), `${fmt(drawn)} / ${fmt(rest.bar)}`)
      await win.evaluate(() => window.__fly.play())
      await closed()
      await clean(`${theme}, ${panel}`)
    }

    // ---- turning round
    for (const part of [0.25, 0.5, 0.8]) {
      await start(press)
      await win.evaluate((m) => window.__fly.hold(m), 300 * part)
      await sleep(50)
      const before = await read()
      const turned = await win.evaluate(() => {
        window.__fly.holding = true
        window.__cp.player.getState().fullscreen.setIsFullscreen(false)
        return new Promise((r) => requestAnimationFrame(() => {
          window.__fly.hold(0)
          r({ now: window.__fly.read(), ms: Math.max(...window.__fly.trip().map((a) => Number(a.effect.getTiming().duration))) })
        }))
      })
      const p = rules.progressAt(300 * part, 0, 1)
      check(`${theme}: closed at ${part * 100} % of opening turns round in place`, near(turned.now.picture, before.picture, 1.5) && Math.abs(turned.now.sheetY - before.sheetY) < 2 && Math.abs(turned.ms - 300 * p) < 2, `${fmt(before.picture)} → ${fmt(turned.now.picture)}, ${turned.ms.toFixed(0)} ms left`)
      await win.evaluate(() => window.__fly.play())
      await closed()
      await clean(`${theme}, turned at ${part * 100} %`)

      await press()
      await opened()
      await start(() => win.keyboard.press('Escape'))
      await win.evaluate((m) => window.__fly.hold(m), 300 * part)
      await sleep(50)
      const b2 = await read()
      const t2 = await win.evaluate(() => {
        window.__fly.holding = true
        window.__cp.player.getState().fullscreen.setIsFullscreen(true)
        return new Promise((r) => requestAnimationFrame(() => {
          window.__fly.hold(0)
          r(window.__fly.read())
        }))
      })
      check(`${theme}: opened again at ${part * 100} % of closing turns round in place`, near(t2.picture, b2.picture, 1.5), `${fmt(b2.picture)} → ${fmt(t2.picture)}`)
      await win.evaluate(() => window.__fly.play())
      await opened()
      await win.keyboard.press('Escape')
      await closed()
    }
    // Open, close, open in a row, and Escape at once: the last one wins.
    await win.evaluate(async () => {
      const { setIsFullscreen } = window.__cp.player.getState().fullscreen
      for (const [v, ms] of [[true, 70], [false, 60], [true, 40], [false, 90], [true, 0]]) {
        setIsFullscreen(v)
        await new Promise((r) => setTimeout(r, ms))
      }
    })
    await opened()
    check(`${theme}: open–close–open ends open`, true)
    await win.evaluate(() => {
      const { setIsFullscreen } = window.__cp.player.getState().fullscreen
      setIsFullscreen(false)
    })
    await closed()
    await win.evaluate(() => {
      const { setIsFullscreen } = window.__cp.player.getState().fullscreen
      setIsFullscreen(true)
      setIsFullscreen(false)
    })
    await closed()
    await win.evaluate(() => {
      window.__cp.player.getState().fullscreen.setIsFullscreen(true)
      requestAnimationFrame(() => window.__cp.player.getState().fullscreen.setIsFullscreen(false))
    })
    await closed()
    await clean(`${theme}, closed at once`)

    // ---- things that change on the way
    for (const [what, change] of [
      ['song changed', () => win.evaluate(() => window.__cp.player.getState().actions.playNextSong())],
      ['resized', () => setWindowSize(app, [1180, 780])],
    ]) {
      await start(press)
      await win.evaluate(() => window.__fly.hold(120))
      await change()
      await win.waitForFunction(() => !window.__fly.layer(), null, T)
      const r = await read()
      check(`${theme}, ${what}: ordinary covers at once, sheet goes on`, !r.hidden[0] && !r.hidden[1] && (await log()).at(-1).reason === what, JSON.stringify((await log()).at(-1)))
      await win.evaluate(() => window.__fly.play())
      await opened()
      await win.keyboard.press('Escape')
      await closed()
      await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
      await setWindowSize(app, [1280, 800])
      await sleep(400)
    }
    await start(press)
    await win.evaluate(() => {
      window.__fly.hold(120)
      window.__fly.holding = false
    })
    await win.emulateMedia({ reducedMotion: 'reduce' })
    await opened()
    check(`${theme}, reduced motion on the way: there at once`, (await read()).sheetY === 0)
    await win.keyboard.press('Escape')
    await closed()
    await press()
    await opened()
    check(`${theme}, reduced motion: nothing travels, reason kept`, (await log()).at(-1).reason === 'reduced-motion', JSON.stringify((await log()).at(-1)))
    await win.keyboard.press('Escape')
    await closed()
    await win.emulateMedia({ reducedMotion: 'no-preference' })

    // ---- window sizes
    for (const [w, h] of [[980, 640], [1560, 720], [900, 960]]) {
      await setWindowSize(app, [w, h])
      await sleep(700)
      const rest = await read()
      await start(press)
      const a = await read()
      await win.evaluate(() => window.__fly.hold(300))
      await sleep(50)
      const b = await read()
      check(`${theme} at ${w}×${h}: both ends`, near(a.picture, rest.bar) && near(b.picture, b.full), `${fmt(b.picture)} / ${fmt(b.full)}`)
      await win.evaluate(() => window.__fly.play())
      await opened()
      await win.keyboard.press('Escape')
      await closed()
    }
    await setWindowSize(app, [1280, 800])
    await sleep(500)

    // ---- what stays, and says why
    const noArt = songs.map((x) => ({ ...x, coverArt: undefined }))
    await win.evaluate((l) => {
      const a = window.__cp.player.getState().actions
      a.setSongList(l, 1)
      a.setPlayingState(false)
    }, [...noArt].reverse())
    await sleep(500)
    await press()
    await opened()
    check(`${theme}, no artwork: the player opens, nothing travels`, (await log()).at(-1).reason === 'missing-art', JSON.stringify((await log()).at(-1)))
    await win.keyboard.press('Escape')
    await closed()
    await win.evaluate((l) => {
      const a = window.__cp.player.getState().actions
      a.setSongList(l, 0)
      a.setPlayingState(false)
    }, songs)
    await sleep(900)
    await win.evaluate(() => {
      const v = document.createElement('video')
      v.id = 'fake-live'
      document.querySelector('.cp-player-bar [data-cover-hover]').parentElement.append(v)
    })
    await press()
    await opened()
    check(`${theme}, live cover: nothing travels`, (await log()).at(-1).reason === 'live-art')
    await win.keyboard.press('Escape')
    await closed()
    await win.evaluate(() => document.querySelector('#fake-live').remove())

    // ---- again and again
    const count = async () => {
      await cdp.send('HeapProfiler.collectGarbage')
      const { metrics } = await cdp.send('Performance.getMetrics')
      const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]))
      return { nodes: m.Nodes, listeners: m.JSEventListeners, heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1) }
    }
    await cdp.send('Performance.enable')
    const seenBefore = (await log()).length
    let flew = 0
    const cycle = async () => {
      await press()
      await opened()
      flew += (await log()).filter((e) => e.to === 1 && e.result === 'landed').length > 0 ? 1 : 0
      await win.keyboard.press('Escape')
      await closed()
    }
    for (let i = 0; i < 3; i++) await cycle()
    const a = await count()
    for (let i = 0; i < CYCLES; i++) await cycle()
    await sleep(1500)
    const b = await count()
    const tail = (await log()).slice(-4)
    check(`${theme}: ${CYCLES} more openings, every one with the cover`, tail.every((e) => e.result === 'flew' || e.result === 'landed') && flew === CYCLES + 3, `log had ${seenBefore}`)
    check(`${theme}: nothing left behind`, b.nodes - a.nodes < 120 && b.listeners - a.listeners < 20, `${JSON.stringify(a)} → ${JSON.stringify(b)}`)
    await clean(`${theme}, after the cycles`)
  }
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 400))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
