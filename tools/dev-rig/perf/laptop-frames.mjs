// What a real screen shows (0.8.0): scrolling, the right-hand panel and
// fullscreen in two builds, in both themes, on a computer with a graphics
// chip, plus four traces of the new build by the app's own recorder (cleaned
// of addresses). perf/laptop-test.sh is the way in.
//
// Per action, from Chromium's frame reports: pictures shown per second, the
// refreshes that got no new picture, the longest pause between two pictures,
// scroll frames that waited for the main thread, frames with parts missing,
// and the longest task of the window's main thread.
//
// Environment: BASE, NEW (built checkouts), RIG, OUT (folder), SIZE,
//   ROUNDS (default 2), TRACES=0 (without the recorder's traces)
import fs from 'node:fs'
import path from 'node:path'
import { findAlbum, findPlaylist, api, launch, median, RIG, setWindowSize, sleep } from './lib.mjs'
import { rendererMain } from './trace-frames.mjs'

const { BASE, NEW, OUT = '.' } = process.env
const SIZE = (process.env.SIZE || '1600x900').split('x').map(Number)
const ROUNDS = Number(process.env.ROUNDS || 2)
if (!BASE || !NEW) throw new Error('BASE= and NEW= built app folders')
fs.mkdirSync(OUT, { recursive: true })
const r1 = (x) => Math.round(x * 10) / 10
const VP = '#main-scroll-area #scroll-viewport'
const CATS = 'cc,benchmark,toplevel,devtools.timeline'

/** Traces act() and says what reached the screen from then on. */
async function measured(s, act, tail, still = 250) {
  const events = []
  const on = (e) => events.push(...e.value)
  s.cdp.on('Tracing.dataCollected', on)
  await s.cdp.send('Tracing.start', { categories: CATS, transferMode: 'ReportEvents' })
  await sleep(200)
  await s.win.evaluate(() => console.timeStamp('laptop-start'))
  await act()
  await sleep(tail)
  await s.win.evaluate(() => console.timeStamp('laptop-end'))
  await sleep(100)
  const done = new Promise((r) => s.cdp.once('Tracing.tracingComplete', r))
  await s.cdp.send('Tracing.end')
  await done
  s.cdp.off('Tracing.dataCollected', on)

  const main = rendererMain(events)
  const stamp = (n) => events.find((e) => e.name === 'TimeStamp' && JSON.stringify(e.args).includes(n))?.ts
  const from = stamp('laptop-start') ?? 0
  const to = stamp('laptop-end') ?? Number.POSITIVE_INFINITY
  const inside = (e) => e.ts >= from && e.ts <= to
  const longest = Math.max(
    0,
    ...events.filter((e) => e.pid === main.pid && e.tid === main.tid && e.ph === 'X' && /RunTask$/.test(e.name) && inside(e)).map((e) => e.dur / 1000),
  )
  // The window's own frames: begin and end of one report share an id.
  const begun = new Map()
  const frames = []
  for (const e of events) {
    if (e.name !== 'PipelineReporter' || e.pid !== main.pid) continue
    const key = `${e.id2?.local ?? e.id ?? ''}`
    if (e.ph === 'b') begun.set(key, e)
    else if (e.ph === 'e') {
      const b = begun.get(key)
      begun.delete(key)
      if (b) frames.push({ start: b.ts, ts: e.ts, ...(b.args?.frame_reporter ?? b.args?.chrome_frame_reporter), ...(e.args?.frame_reporter ?? e.args?.chrome_frame_reporter) })
    }
  }
  const mine = frames.filter((f) => f.start >= from && f.start <= to)
  const shown = [...new Set(mine.filter((f) => /PRESENTED/.test(f.state)).map((f) => f.ts))].sort((a, b) => a - b)
  const gaps = shown.slice(1).map((t, i) => (t - shown[i]) / 1000)
  // Only while something moves: a longer pause is standing still.
  const moving = gaps.filter((g) => g > 1 && g < still)
  const period = 1000 / s.hz
  const time = moving.reduce((a, b) => a + b, 0)
  const scroll = mine.filter((f) => f.scroll_state && f.scroll_state !== 'SCROLL_NONE')
  return {
    pictures: shown.length,
    perSecond: time ? r1((moving.length / time) * 1000) : null,
    refreshesMissed: moving.reduce((a, g) => a + Math.max(0, Math.round(g / period) - 1), 0),
    longestPause: r1(Math.max(0, ...moving)),
    scrollFrames: scroll.length,
    waitedForMain: scroll.filter((f) => !/COMPOSITOR/.test(f.scroll_state)).length,
    partsMissing: mine.filter((f) => f.has_missing_content).length,
    longestTask: r1(longest),
  }
}

const go = async (s, hash, ms = 2500) => {
  await s.win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const toTop = async (s) => {
  await s.win.evaluate((v) => {
    const el = document.querySelector(v)
    if (el) el.scrollTop = 0
  }, VP)
  await sleep(900)
}
/** A wheel scroll by the browser itself, `speed` px per second. */
const scroll = async (s, distance, speed) => {
  const box = await s.win.evaluate((v) => {
    const r = document.querySelector(v).getBoundingClientRect()
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
  }, VP)
  await s.cdp.send('Input.synthesizeScrollGesture', { ...box, yDistance: -distance, speed, preventFling: true })
}
const queueButton = (s) => s.win.evaluate(() => document.querySelector('[data-testid="player-queue-button"]').click())

async function open(dir, name, theme) {
  process.env.ELECTRON_BIN = path.join(dir, 'node_modules/electron/dist/electron')
  const s = await launch({ appDir: dir, userData: path.join(RIG, `userdata-laptop-${name}`), size: SIZE })
  // A scaled screen can be smaller than SIZE.
  const room = await s.win.evaluate(() => [screen.availWidth, screen.availHeight])
  if (room[0] < SIZE[0] || room[1] < SIZE[1]) await setWindowSize(s.app, [Math.min(SIZE[0], room[0]), Math.min(SIZE[1], room[1])])
  await s.win.evaluate((t) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    window.__cp.theme.getState().setTheme(t)
  }, theme)
  const songs = (await api('getPlaylist', { id: (await findPlaylist('Playlist 300')).id })).playlist.entry
  await s.win.evaluate((list) => {
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(false)
  }, songs)
  await sleep(2500)
  s.info = await s.win.evaluate(() => window.api.perf.systemInfo())
  s.hz = s.info.displayHz || 60
  // Is the window really drawn? A covered one gets no frames.
  s.info.windowFps = await s.win.evaluate(
    () =>
      new Promise((done) => {
        let n = 0
        const t0 = performance.now()
        const step = (t) => {
          if (t - t0 >= 1000) return done(n)
          n++
          requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      }),
  )
  s.info.window = await s.win.evaluate(() => [innerWidth, innerHeight, devicePixelRatio])
  return s
}

const album = await findAlbum('Fault Test')
/** name → what is done, and how long to go on looking. */
const ACTIONS = {
  'Albums, slow scroll': async (s) => {
    await go(s, '/library/albums')
    await toTop(s)
    return measured(s, () => scroll(s, 5000, 1200), 300)
  },
  'Albums, fast scroll': async (s) => {
    await toTop(s)
    return measured(s, () => scroll(s, 14000, 5000), 300)
  },
  'Songs, fast scroll': async (s) => {
    await go(s, '/library/songs')
    await toTop(s)
    return measured(s, () => scroll(s, 14000, 5000), 300)
  },
  'Queue opens and closes on Albums': async (s) => {
    await go(s, '/library/albums')
    await toTop(s)
    return measured(
      s,
      async () => {
        for (let i = 0; i < 6; i++) {
          await queueButton(s)
          await sleep(700)
        }
      },
      200,
      130,
    )
  },
  'Queue opens and closes on an album': async (s) => {
    await go(s, `/library/albums/${album.id}`)
    return measured(
      s,
      async () => {
        for (let i = 0; i < 6; i++) {
          await queueButton(s)
          await sleep(700)
        }
      },
      200,
      130,
    )
  },
}

const report = { when: new Date().toISOString(), size: SIZE, rounds: ROUNDS, computers: {}, runs: [] }
const save = () => fs.writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify(report, null, 1))
let bad = 0
for (let round = 0; round < ROUNDS; round++)
  for (const theme of ['glass', 'liquid-glass'])
    for (const [name, dir] of round % 2 ? [['new', NEW], ['base', BASE]] : [['base', BASE], ['new', NEW]]) {
      const s = await open(dir, name, theme)
      report.computers[`${name} ${theme}`] = s.info
      if (s.info.windowFps < s.hz * 0.8) {
        console.log(`WARNING  the window was drawn only ${s.info.windowFps} times a second (screen: ${s.hz} Hz). Is it covered, or on another workspace?`)
        bad++
      }
      for (const [action, run] of Object.entries(ACTIONS)) {
        try {
          const got = await run(s)
          report.runs.push({ round, build: name, theme, action, ...got })
          console.log(`${name.padEnd(4)} ${theme.padEnd(12)} ${action.padEnd(36)} ${got.perSecond} pictures/s, ${got.refreshesMissed} refreshes missed, longest pause ${got.longestPause} ms, longest task ${got.longestTask} ms`)
        } catch (e) {
          bad++
          report.runs.push({ round, build: name, theme, action, error: String(e).slice(0, 300) })
          console.log(`FAILED  ${name} ${theme} ${action}: ${String(e).slice(0, 200)}`)
        }
        save()
      }
      // The app's own recorder (10 s), new build only, once per theme.
      if (name === 'new' && round === 0 && process.env.TRACES !== '0') {
        const record = async (label, act) => {
          const saved = s.win.evaluate(() => window.api.perf.recordTrace())
          await sleep(600)
          await act()
          const file = await saved
          const to = path.join(OUT, `${label}-${theme}${path.extname(file)}`)
          fs.copyFileSync(file, to)
          fs.rmSync(file)
          console.log(`trace  ${to}`)
        }
        try {
          await go(s, '/library/albums')
          await toTop(s)
          await record('albums-scroll', async () => {
            await scroll(s, 4000, 1200)
            await scroll(s, 12000, 4000)
          })
          await toTop(s)
          await record('albums-queue-panel', async () => {
            for (let i = 0; i < 6; i++) {
              await queueButton(s)
              await sleep(900)
            }
          })
        } catch (e) {
          bad++
          console.log(`FAILED  trace: ${String(e).slice(0, 200)}`)
        }
      }
      await s.close()
    }

const lines = ['| Theme | Action | | 0.7.5 | 0.8.0 F |', '|---|---|---|---|---|']
for (const theme of ['glass', 'liquid-glass'])
  for (const action of Object.keys(ACTIONS))
    for (const [k, label] of [['perSecond', 'pictures per second'], ['refreshesMissed', 'refreshes missed'], ['longestPause', 'longest pause, ms'], ['waitedForMain', 'scroll frames that waited'], ['partsMissing', 'frames with parts missing'], ['longestTask', 'longest task, ms']]) {
      const of = (b) => {
        const v = report.runs.filter((r) => r.build === b && r.theme === theme && r.action === action && r[k] != null).map((r) => r[k])
        return v.length ? `${median(v)}${v.length > 1 ? ` (${Math.min(...v)}–${Math.max(...v)})` : ''}` : '–'
      }
      lines.push(`| ${theme} | ${action} | ${label} | ${of('base')} | ${of('new')} |`)
    }
fs.writeFileSync(path.join(OUT, 'frames.md'), `${lines.join('\n')}\n`)
save()
console.log(`\n${lines.join('\n')}\n\n${bad} problems`)
process.exit(bad ? 1 : 0)
