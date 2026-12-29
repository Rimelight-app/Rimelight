// Every row of the 0.8.0 targets table, for one or two builds in one run.
//
// Usage (from tools/dev-rig; build with RIMELIGHT_PERF_NAMES=1):
//   SIZE=1440x900 perf/xrun.sh node perf/targets.mjs --app <new> [--base <0.7.5>]
//     [--before <build>] [--only skip-10000,albums-scroll] [--n 5]
//     [--out targets.json] [--check]
// Needs the big library (make_big_library.py).
//
// With --base both builds are measured in turn (A B, B A, …) in the same run,
// so a busy computer slows both. Every number is the median of n runs, with
// the lowest and highest next to it. --check compares with LIMITS below:
// things that can be counted have fixed limits; times are compared with the
// base build of the same run (docs/performance.md, "Limits"). --before adds a
// third build to the same run: what one step alone changed.
//
// "block" is the longest single task of the window's main thread, "work" all
// its tasks together, both from Chromium's trace, from the action on.
import fs from 'node:fs'
import path from 'node:path'
import { api, cpuByType, findAlbum, findPlaylist, launch, libraryReady, median, repo, RIG, sleep } from './lib.mjs'
import { browse, memory, plain } from './plain.mjs'
import { rendererMain } from './trace-frames.mjs'
import { openFullscreen } from '../lib/open-fullscreen.mjs'

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`)
  return i < 0 ? d : process.argv[i + 1]
}
const NEW = path.resolve(arg('app', process.env.RIMELIGHT_APP || repo))
const BASE = arg('base') ? path.resolve(arg('base')) : null
const BEFORE = arg('before') ? path.resolve(arg('before')) : null
/** Measured in turn, forwards and backwards. */
const BUILDS = [['base', BASE], ['before', BEFORE], ['new', NEW]].filter(([, app]) => app)
const ONLY = arg('only')?.split(',')
const N = Number(arg('n', 5))
const OUT = arg('out')
const CHECK = process.argv.includes('--check')

/**
 * What the check on GitHub allows (limits.json; why these numbers:
 * docs/performance.md, "Limits"). `most`: a fixed limit, for what can be
 * counted. `ofBase`: at most this part of 0.7.5's median in the same run, for
 * times, memory and CPU. With both, both count. A row without a limit is only
 * reported.
 */
export const LIMITS = JSON.parse(fs.readFileSync(new URL('./limits.json', import.meta.url), 'utf8'))

const CATS = 'devtools.timeline,disabled-by-default-devtools.timeline,toplevel'
async function traced(s, act, ms) {
  const events = []
  const on = (e) => events.push(...e.value)
  s.cdp.on('Tracing.dataCollected', on)
  await s.cdp.send('Tracing.start', { categories: CATS, transferMode: 'ReportEvents' })
  await sleep(150)
  await s.win.evaluate(() => performance.mark('targets-start'))
  await s.win.evaluate(() => console.timeStamp('targets-start'))
  await act()
  await sleep(ms)
  const done = new Promise((r) => s.cdp.once('Tracing.tracingComplete', r))
  await s.cdp.send('Tracing.end')
  await done
  s.cdp.off('Tracing.dataCollected', on)
  return summedUp(events)
}
/**
 * The same in an app without a test tool (plain.mjs). The main process records
 * it, and nothing else of the developer tools is switched on for the window.
 */
async function tracedAlone(s, act, ms) {
  await s.main(`const d = page.debugger
    if (!d.isAttached()) d.attach()
    globalThis.traced = { events: [] }
    d.removeAllListeners('message')
    d.on('message', (e, method, params) => {
      if (method === 'Tracing.dataCollected') globalThis.traced.events.push(...params.value)
      if (method === 'Tracing.tracingComplete') globalThis.traced.done()
    })
    await d.sendCommand('Tracing.start', { categories: ${JSON.stringify(CATS)}, transferMode: 'ReportEvents' })`)
  await sleep(150)
  await s.page("console.timeStamp('targets-start')")
  await s.page(act)
  await sleep(ms)
  const file = path.join(RIG, 'targets-trace.json')
  await s.main(`const end = new Promise((r) => { globalThis.traced.done = r })
    await page.debugger.sendCommand('Tracing.end')
    await end
    page.debugger.detach()
    process.getBuiltinModule('fs').writeFileSync(${JSON.stringify(file)}, JSON.stringify(globalThis.traced.events))
    globalThis.traced = null`)
  const events = JSON.parse(fs.readFileSync(file, 'utf8'))
  fs.rmSync(file)
  return summedUp(events)
}
function summedUp(events) {
  const main = rendererMain(events)
  const mine = events.filter((e) => e.pid === main.pid && e.tid === main.tid)
  const from = mine.find((e) => e.name === 'TimeStamp' && /targets-start/.test(JSON.stringify(e.args)))?.ts ?? 0
  const x = mine.filter((e) => e.ph === 'X' && e.ts >= from)
  const tasks = x.filter((e) => /RunTask$/.test(e.name))
  // RunTask and ThreadControllerImpl::RunTask are the same time twice.
  const name = tasks.some((e) => e.name === 'RunTask') ? 'RunTask' : tasks[0]?.name
  const top = tasks.filter((e) => e.name === name).map((e) => e.dur / 1000)
  const sum = (n) => x.filter((e) => e.name === n).reduce((a, e) => a + e.dur / 1000, 0)
  return {
    block: Math.max(0, ...top),
    work: top.reduce((a, b) => a + b, 0),
    style: sum('UpdateLayoutTree'),
    styled: x.filter((e) => e.name === 'UpdateLayoutTree').reduce((a, e) => a + (e.args?.elementCount ?? 0), 0),
    layouts: x.filter((e) => e.name === 'Layout').length,
    frames: x.filter((e) => e.name === 'FireAnimationFrame').length,
  }
}
const go = async (s, hash, ms = 2500) => {
  await s.win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(ms)
}
const theme = async (s, t) => {
  await s.win.evaluate((x) => window.__cp.theme.getState().setTheme(x), t)
  await sleep(700)
}
const queue = async (s, songs, at = 0) => {
  await s.win.evaluate(
    ([list, i]) => {
      const a = window.__cp.player.getState().actions
      a.setSongList(list, i)
      a.setPlayingState(false)
    },
    [songs, at],
  )
  await sleep(2500)
}
const act = (s, name) => s.win.evaluate((n) => window.__cp.player.getState().actions[n](), name)
const wheel = async (s, x, y, px, step = 120, pause = 16) => {
  await s.win.mouse.move(x, y)
  for (let i = 0; i < px / step; i++) {
    await s.win.mouse.wheel(0, step)
    await sleep(pause)
  }
}
/** The browser's work for a long wheel scroll of a page, from its top. */
const scrollPage = async (s, hash) => {
  await go(s, '/library/genres', 900)
  await go(s, hash, 2500)
  await s.win.evaluate(() => {
    document.querySelector('#main-scroll-area #scroll-viewport').scrollTop = 0
  })
  await sleep(900)
  return (await traced(s, () => wheel(s, 760, 520, 6000), 900)).work
}
const requests = async (s, fn) => {
  // Half a minute after the first read the names of the covers are looked at.
  await s.win.waitForFunction(() => (window.__cp.library?.store.getState().state?.coversLeft ?? 0) < 2, null, { timeout: 60_000 })
  const seen = []
  const on = (e) => {
    const m = e.request.url.match(/\/rest\/(\w+)/)
    if (m && m[1] !== 'getCoverArt') seen.push(m[1])
  }
  await s.cdp.send('Network.enable')
  s.cdp.on('Network.requestWillBeSent', on)
  await fn()
  s.cdp.off('Network.requestWillBeSent', on)
  return seen
}
/** Chromium's graphics path, on the processor. */
const GRAPHICS = '--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist'
let data
/** What the rows need from the server, once. */
async function prepare() {
  const p10k = await findPlaylist('Big Playlist 10000')
  const p300 = await findPlaylist('Playlist 300')
  const list = async (id) => (await api('getPlaylist', { id })).playlist.entry
  const fault = await findAlbum('Fault Test')
  data = { p10k, p300, s10k: await list(p10k.id), s300: await list(p300.id), fault: (await api('getAlbum', { id: fault.id })).album.song }
}

/** id → { unit, goal, start(app) → session extras, run(s) → number }. */
const ROWS = {
  'skip-10000': {
    what: 'Longest block at a song change, 10 000 songs in the queue',
    unit: 'ms',
    before: (s) => queue(s, data.s10k, 10),
    run: async (s) => (await traced(s, () => act(s, 'playNextSong'), 1500)).block,
  },
  'songs-requests': {
    what: 'Requests to open Songs the first time',
    unit: '',
    once: true,
    fresh: true,
    run: async (s) => {
      await libraryReady(s.win)
      return (await requests(s, () => go(s, '/library/songs', 6000))).filter((x) => !/getOpenSubsonic|ping|getPlayQueue|savePlayQueue|reportPlayback|scrobble/.test(x)).length
    },
  },
  'stats-requests': {
    what: 'Requests to open Statistics',
    unit: '',
    once: true,
    fresh: true,
    run: async (s) => {
      await libraryReady(s.win)
      return (await requests(s, () => go(s, '/stats', 15000))).filter((x) => !/getOpenSubsonic|ping|getPlayQueue|savePlayQueue|reportPlayback|scrobble/.test(x)).length
    },
  },
  'albums-scroll': {
    what: 'Browser work for a long wheel scroll in Albums (6 000 px), Liquid Glass',
    unit: 'ms',
    theme: 'liquid-glass',
    before: (s) => queue(s, data.fault),
    run: (s) => scrollPage(s, '/library/albums'),
  },
  'albums-scroll-glass': {
    what: 'The same in Glass',
    unit: 'ms',
    before: (s) => queue(s, data.fault),
    run: (s) => scrollPage(s, '/library/albums'),
  },
  'songs-scroll': {
    what: 'The same in Songs, Liquid Glass',
    unit: 'ms',
    theme: 'liquid-glass',
    before: (s) => queue(s, data.fault),
    run: (s) => scrollPage(s, '/library/songs'),
  },
  'playlist-scroll': {
    what: 'The same in a playlist of 300 songs, Liquid Glass',
    unit: 'ms',
    theme: 'liquid-glass',
    before: (s) => queue(s, data.fault),
    run: (s) => scrollPage(s, `/library/playlists/${data.p300.id}`),
  },
  'queue-scroll': {
    what: 'Browser work for scrolling a queue of 300 songs (3 000 px)',
    unit: 'ms',
    theme: 'liquid-glass',
    before: async (s) => {
      await queue(s, data.s300)
      await go(s, '/library/albums')
      await act(s, 'toggleQueueAction')
      await sleep(1500)
    },
    run: async (s) => {
      const box = await s.win.locator('aside').first().boundingBox()
      await s.win.evaluate(() => {
        for (const v of document.querySelectorAll('aside [data-radix-scroll-area-viewport], aside #scroll-viewport, aside [data-scroller]')) v.scrollTop = 0
      })
      await sleep(900)
      return (await traced(s, () => wheel(s, box.x + box.width / 2, box.y + box.height / 2, 3000), 900)).work
    },
  },
  'fullscreen-style': {
    what: 'Style work when fullscreen opens from Albums',
    unit: 'ms',
    theme: 'liquid-glass',
    before: async (s) => {
      await queue(s, data.fault)
      await go(s, '/library/albums')
    },
    run: async (s) => {
      const r = await traced(s, () => openFullscreen(s.win), 1500)
      await s.win.keyboard.press('Escape')
      await sleep(1500)
      return r.style
    },
  },
  'playlist-10000': {
    what: 'Longest block when a playlist of 10 000 songs opens',
    unit: 'ms',
    // Nothing attached to the window: the test tool's copy of the 5 MB answer
    // costs about 45 ms by itself, as much as the app (docs/performance.md).
    alone: true,
    before: async (s) => {
      await s.page(`const a = window.__cp.player.getState().actions; a.setSongList(${JSON.stringify(data.fault)}, 0); a.setPlayingState(false)`)
      await sleep(2500)
    },
    run: async (s) => {
      await s.page("window.location.hash = '/library/genres'")
      await sleep(1200)
      return (await tracedAlone(s, `window.location.hash = '/library/playlists/${data.p10k.id}'`, 3500)).block
    },
  },
  'skip-300': {
    what: 'Longest block at a song change, 300 songs in the queue',
    unit: 'ms',
    before: async (s) => {
      await queue(s, data.s300, 5)
      await go(s, '/library/albums')
    },
    run: async (s) => (await traced(s, () => act(s, 'playNextSong'), 1500)).block,
  },
  'settings-first': {
    what: 'Longest block when Settings opens the first time',
    unit: 'ms',
    once: true,
    before: async (s) => {
      await queue(s, data.fault)
      await go(s, '/library/albums')
      await sleep(3000)
    },
    run: async (s) => (await traced(s, () => s.win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(true)), 1500)).block,
  },
  'settings-again': {
    what: 'Longest block when Settings opens again',
    unit: 'ms',
    before: async (s) => {
      await queue(s, data.fault)
      await go(s, '/library/albums')
      await s.win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(true))
      await sleep(1500)
      await s.win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
      await sleep(1000)
    },
    run: async (s) => {
      const r = await traced(s, () => s.win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(true)), 1200)
      await s.win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
      await sleep(900)
      return r.block
    },
  },
  'panel-layouts': {
    what: 'Times the page is laid out while the Queue panel slides in',
    unit: '',
    before: async (s) => {
      await queue(s, data.fault)
      await go(s, '/library/albums')
      await act(s, 'toggleQueueAction')
      await sleep(1200)
      await act(s, 'closeDrawer')
      await sleep(1000)
    },
    run: async (s) => {
      // Only layouts of the page itself: its scroll height or a card's box
      // changes between frames. Counted in the page, once per frame.
      const n = await s.win.evaluate(
        () =>
          new Promise((res) => {
            const card = () => document.querySelector('#main-scroll-area [data-testid=card-image]') ?? document.querySelector('#main-scroll-area img')
            let last = card()?.offsetWidth ?? 0
            let changes = 0
            const t0 = performance.now()
            window.__cp.player.getState().actions.toggleQueueAction()
            const tick = () => {
              const w = card()?.offsetWidth ?? last
              if (w !== last) changes++
              last = w
              if (performance.now() - t0 < 900) requestAnimationFrame(tick)
              else res(changes)
            }
            requestAnimationFrame(tick)
          }),
      )
      await act(s, 'closeDrawer')
      await sleep(900)
      return n
    },
  },
  memory: {
    what: 'Memory while browsing, Liquid Glass',
    unit: 'MB',
    once: true,
    runs: 3,
    // Nothing attached: the test tool keeps up to 100 MB of answers in the
    // window. And Chromium's graphics path (on the processor), as on a real
    // computer: without it unpacked covers are never given back.
    alone: true,
    theme: 'liquid-glass',
    args: GRAPHICS,
    run: async (s) => {
      const { seen } = await browse(s, data.albumIds, data.artistIds)
      return seen[seen.length >> 1].all
    },
  },
  'memory-start': {
    what: 'Memory after the start',
    unit: 'MB',
    once: true,
    alone: true,
    theme: 'liquid-glass',
    args: GRAPHICS,
    run: async (s) => {
      await sleep(8000)
      return (await memory(s)).all
    },
  },
  'cpu-glass': {
    what: 'CPU while playing, Glass (all processes, % of one core)',
    unit: '%',
    once: true,
    before: async (s) => {
      await go(s, '/library/albums')
      await s.win.evaluate((list) => {
        const a = window.__cp.player.getState().actions
        a.setSongList(list, 0)
        a.setPlayingState(true)
      }, data.long)
      await s.win.mouse.move(2, 450)
      await sleep(8000)
    },
    run: async (s) => Object.values((await cpuByType(s.app, 20_000)).procPercentOfCore).reduce((a, b) => a + b, 0),
  },
  'cpu-liquid': {
    what: 'The same in Liquid Glass',
    unit: '%',
    once: true,
    theme: 'liquid-glass',
    before: (s) => ROWS['cpu-glass'].before(s),
    run: (s) => ROWS['cpu-glass'].run(s),
  },
  'home-rest': {
    what: 'CPU on Home while nothing plays, Glass (all processes, % of one core)',
    unit: '%',
    once: true,
    // Its carousel turns every ten seconds: three turns.
    before: async (s) => {
      await s.win.evaluate(() => window.__cp.app.getState().pages.setHomeAutoScrollEnabled(true))
      await go(s, '/library/albums')
      await go(s, '/')
      await s.win.mouse.move(2, 450)
      await sleep(8000)
    },
    run: async (s) => Object.values((await cpuByType(s.app, 30_000)).procPercentOfCore).reduce((a, b) => a + b, 0),
  },
  'home-rest-liquid': {
    what: 'The same in Liquid Glass',
    unit: '%',
    once: true,
    theme: 'liquid-glass',
    before: (s) => ROWS['home-rest'].before(s),
    run: (s) => ROWS['home-rest'].run(s),
  },
}

const values = {}
const put = (which, id, v) => {
  values[id] ??= {}
  values[id][which] ??= []
  values[id][which].push(v)
}
/** Signs in and lets the library be read, then starts again with no test tool. */
async function startAlone(app, userData, row) {
  const s = await launch({ appDir: app, userData, size: [1440, 900] })
  await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  await libraryReady(s.win)
  await s.win.evaluate((t) => window.__cp.theme.getState().setTheme(t), row.theme ?? 'glass')
  await sleep(1500)
  await s.close()
  const alone = await plain(app, userData, row.args)
  await alone.main('const w = BrowserWindow.fromWebContents(page); if (!w.isVisible()) w.show(); w.setSize(1440, 900)')
  await alone.page('window.__cp.app.getState().update.setOpenDialog(false)')
  // The start is over: covers, the check of the library.
  await sleep(6000)
  return alone
}
/** One start of one build, with everything that can share it. */
async function session(which, app, ids) {
  const electron = path.join(app, 'node_modules/electron/dist/electron')
  if (fs.existsSync(electron)) process.env.ELECTRON_BIN = electron
  for (const id of ids) {
    const row = ROWS[id]
    const userData = path.join(RIG, `userdata-targets-${which}${row.fresh ? '-fresh' : ''}`)
    const s = row.alone
      ? await startAlone(app, userData, row)
      : await launch({ appDir: app, userData, fresh: Boolean(row.fresh), size: [1440, 900] })
    try {
      if (!row.alone) {
        await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
        if (!row.fresh) await libraryReady(s.win)
        await theme(s, row.theme ?? 'glass')
      }
      if (row.before) await row.before(s)
      const times = row.once ? 1 : N
      for (let i = 0; i < times; i++) put(which, id, await row.run(s))
    } catch (e) {
      console.log(`!! ${which} ${id}: ${String(e.message ?? e).split('\n')[0]}`)
    } finally {
      await s.close()
    }
  }
}

await prepare()
{
  const albums = (await api('getAlbumList2', { type: 'alphabeticalByName', size: 60, offset: 300 })).albumList2.album
  data.albumIds = albums.slice(0, 40).map((a) => a.id)
  data.artistIds = [...new Set(albums.map((a) => a.artistId))].slice(0, 20)
  const three = await findAlbum('Three Hours')
  data.long = (await api('getAlbum', { id: three.id })).album.song
}
const ids = Object.keys(ROWS).filter((id) => !ONLY || ONLY.includes(id))
async function measure(id) {
  // Rows that start the app for each number are repeated here; the others
  // take their n numbers in one start, twice, in turned order.
  const rounds = ROWS[id].once ? Math.max(1, Math.min(N, ROWS[id].runs ?? 3)) : BUILDS.length > 1 ? 2 : 1
  // What is counted has a fixed limit: the last version isn't needed for it.
  const builds = CHECK && LIMITS[id] && LIMITS[id].ofBase === undefined ? BUILDS.filter(([which]) => which === 'new') : BUILDS
  for (let r = 0; r < rounds; r++) {
    const order = r % 2 ? [...builds].reverse() : builds
    for (const [which, app] of order) await session(which, app, [id])
  }
  const show = (w) => {
    const v = values[id]?.[w]
    if (!v?.length) return '–'
    const r = (x) => Math.round(x * 10) / 10
    return `${r(median(v))} (${r(Math.min(...v))}–${r(Math.max(...v))}, n=${v.length})`
  }
  console.log(`${id.padEnd(20)} ${BASE ? `0.7.5: ${show('base').padEnd(30)}` : ''}${BEFORE ? ` before: ${show('before').padEnd(30)}` : ''} new: ${show('new')} ${ROWS[id].unit}`)
}
for (const id of ids) await measure(id)

const report = ids.map((id) => ({ id, what: ROWS[id].what, unit: ROWS[id].unit, base: values[id]?.base ?? null, before: values[id]?.before ?? null, now: values[id]?.new ?? null, limit: LIMITS[id] ?? null }))
if (OUT) fs.writeFileSync(OUT, JSON.stringify(report, null, 1))
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `### Targets\n\n| What | 0.7.5 | Now | Limit |\n|---|---|---|---|\n${report.map((r) => `| ${r.what} | ${r.base ? Math.round(median(r.base) * 10) / 10 : '–'} | ${r.now ? Math.round(median(r.now) * 10) / 10 : '–'} ${r.unit} | ${r.limit ? (r.limit.most ?? `${Math.round(r.limit.ofBase * 100)} % of 0.7.5`) : '–'} |`).join('\n')}\n`,
  )
/** Within its limit? A row that couldn't be measured isn't. */
function judge(id) {
  const limit = LIMITS[id]
  const now = values[id]?.new ?? []
  const base = values[id]?.base ?? []
  const r = (x) => Math.round(x * 10) / 10
  let ok = now.length > 0
  const allowed = []
  if (limit.most !== undefined) {
    ok &&= median(now) <= limit.most
    allowed.push(`${limit.most}`)
  }
  if (limit.ofBase !== undefined) {
    const part = median(base) * limit.ofBase
    ok &&= base.length > 0 && median(now) <= part
    allowed.push(`${r(part)} (${Math.round(limit.ofBase * 100)} % of 0.7.5's ${r(median(base))})`)
  }
  return { ok, text: `${r(median(now))} ${ROWS[id].unit}, allowed ${allowed.join(' and ')}` }
}
let failed = 0
if (CHECK)
  for (const id of ids.filter((x) => LIMITS[x])) {
    let result = judge(id)
    if (!result.ok) {
      // GitHub's machines are shared: a busy minute is measured again, once
      // and from nothing, and it is said.
      console.log(`....  ${ROWS[id].what}: ${result.text}; measured again`)
      delete values[id]
      await measure(id)
      result = judge(id)
      result.text += ', on the second try'
    }
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${ROWS[id].what}: ${result.text}`)
    if (!result.ok) failed++
  }
process.exit(failed ? 1 : 0)
