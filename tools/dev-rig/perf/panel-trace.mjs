// The right-hand panel's open, close, reversal and tab change, one Chromium
// trace per action. Rewritten in 0.7.5: the panel and its content are checked
// before anything is measured, each step is marked in the trace, the window
// is matched to its own frame stream, and what the trace doesn't have is
// null. The numbers: panel-trace-analysis.mjs. Driving: panel-actions.mjs.
//
// Usage (from tools/dev-rig, app built with RIMELIGHT_PERF_NAMES=1):
//   THEME=glass|liquid-glass PAGE=albums|home|album|artist|playlist
//   TAB=queue|lyrics N=6 SIZE=1920x1080 RIMELIGHT_APP=<app>
//   perf/xrun.sh node perf/panel-trace.mjs
//   KIND=warm|cold     cold: only the first open and close of a new process
//   INPUT=script|pointer|keyboard   how the button is pressed
//   PLAY=1             music (and lyrics) running
//   SCROLL=1           scrolled deep into the page first; the first visible
//                      card and its offset are compared afterwards
//   TRACE=0            no tracing: callbacks and page marks only (overhead)
//   OUT=<file.json>    the result document
//   RAW=<dir>          keeps the traces (private: they hold server addresses)
//   BREAK=reversal|input|trace  makes a step fail on purpose (tests)
//   PROBE=…            diagnostic page styles, see PROBES below
// Exits 1 when a step failed or a result is incomplete; what was measured
// is still written. Under Xvfb the presentation times are `simulated`.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {
  api,
  findAlbum,
  findPlaylist,
  launch,
  RIG,
  repo,
  sleep,
} from './lib.mjs'
import {
  assertPanel,
  panelState,
  prepareInput,
  press,
  REACT_HOOK,
  RECORDER,
  TABS,
} from './panel-actions.mjs'
import {
  analyseAction,
  intervalStats,
  problemsOf,
  SCHEMA,
  VERSION,
} from './panel-trace-analysis.mjs'

const env = process.env
const THEME = env.THEME || 'liquid-glass'
const PAGE = env.PAGE || 'albums'
const TAB = env.TAB || 'queue'
const KIND = env.KIND || 'warm'
const INPUT = env.INPUT || 'script'
const N = Number(env.N || 6)
const PLAY = env.PLAY === '1'
const TRACE = env.TRACE !== '0'
const SIZE = (env.SIZE || '1920x1080').split('x').map(Number)
if (!TABS[TAB]) throw new Error(`TAB must be queue or lyrics, not ${TAB}`)
const other = TAB === 'queue' ? 'lyrics' : 'queue'
const QUIET = 400
const TAIL = 900
const CATS = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'blink.user_timing',
  'blink',
  'cc',
  'viz',
  'gpu',
  'benchmark',
  'graphics.pipeline',
].join(',')

// Diagnostic only, never a shipping setting.
const PROBES = {
  // The page keeps its closed inset while the panel slides over it.
  fixedinset:
    ':is(main,[data-slot=page-inset]).pr-\\[calc\\(var\\(--side-panel-width\\)\\+24px\\)\\]{padding-right:.75rem!important}:root.liquid-glass .lg-page{padding-right:12px!important}',
  // The inset changes, the panel isn't drawn.
  nopanel: 'aside[aria-hidden]{visibility:hidden!important}',
  noimg: '#main-scroll-area img{visibility:hidden!important}',
  noshadow: '#main-scroll-area .group.aspect-square{box-shadow:none!important}',
  noheaderblur:
    '#main-scroll-area [class*=backdrop-blur]{backdrop-filter:none!important}',
  nocards:
    '#main-scroll-area [data-testid=card-image-link]{visibility:hidden!important}',
  // One Liquid Glass lens off at a time.
  nopanellens:
    'aside[aria-hidden].lg-glass{backdrop-filter:none!important}aside[aria-hidden] .lg-sample>div{filter:none!important}',
  noheaderlens: 'header .lg-glass{backdrop-filter:none!important}',
  noplayerlens: '.cp-player-bar.lg-glass{backdrop-filter:none!important}',
}
if (env.PROBE && !PROBES[env.PROBE]) throw new Error(`no probe ${env.PROBE}`)

const rows = []
const problems = []
const doc = {
  schema: SCHEMA,
  version: VERSION,
  config: { theme: THEME, page: PAGE, tab: TAB, kind: KIND, input: INPUT, n: N, play: PLAY, trace: TRACE, requestedSize: SIZE, probe: env.PROBE ?? null },
  meta: null,
  rows,
  problems,
}
const save = () => {
  if (!env.OUT) return
  fs.mkdirSync(path.dirname(path.resolve(env.OUT)), { recursive: true })
  fs.writeFileSync(env.OUT, JSON.stringify(doc))
}
const git = (dir, ...args) => {
  try {
    return execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return null
  }
}

let s
try {
  s = await launch({
    userData: `${RIG}/userdata-panel-trace-${THEME}-${PAGE}-${TAB}-${KIND}`,
    size: SIZE,
    fresh: true,
  })
  const { app, win, cdp } = s
  await win.context().addInitScript(REACT_HOOK)
  await win.context().addInitScript(RECORDER)
  await win.reload()
  await win.waitForFunction(() => window.__cp && window.__panel, null, { timeout: 20000 })
  await sleep(2500)
  const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
  if (!songs.length) throw new Error('fixture: no Perf Rig songs')
  const big = await findAlbum('Big Album')
  const hash = {
    albums: '/library/albums',
    home: '/',
    album: `/library/albums/${big?.id}`,
    artist: `/library/artists/${big?.artistId}`,
    playlist: `/library/playlists/${(await findPlaylist('Big Playlist 10000'))?.id}`,
  }[PAGE]
  if (!hash || hash.includes('undefined')) throw new Error(`fixture: no page ${PAGE}`)
  await win.evaluate(
    ([list, theme, h]) => {
      window.__cp.app.getState().update.setOpenDialog(false)
      const a = window.__cp.player.getState().actions
      a.setSongList(list, 0)
      a.setPlayingState(false)
      window.__cp.theme.getState().setTheme(theme)
      window.location.hash = h
    },
    [songs, THEME, hash],
  )
  await sleep(4500)
  if (env.PROBE) {
    await win.evaluate((css) => {
      const st = document.createElement('style')
      st.id = 'probe'
      st.textContent = css
      document.head.appendChild(st)
    }, PROBES[env.PROBE])
  }
  if (env.SCROLL === '1')
    await win.evaluate(async () => {
      const el = document.querySelector('#main-scroll-area #scroll-viewport')
      for (let i = 0; i < 40; i++) {
        el.scrollTop += 400
        await new Promise((r) => setTimeout(r, 60))
      }
      await new Promise((r) => setTimeout(r, 1200))
    })
  if (PLAY) await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(true))
  await sleep(500)

  // ---- what this machine and window really are
  const main = await app.evaluate(async ({ app: a, BrowserWindow, screen, webContents }) => {
    const bw = webContents.getAllWebContents().map((c) => BrowserWindow.fromWebContents(c)).find(Boolean)
    const d = screen.getDisplayMatching(bw.getBounds())
    const info = await a.getGPUInfo('basic').catch(() => null)
    return {
      electron: process.versions.electron,
      chromium: process.versions.chrome,
      node: process.versions.node,
      window: bw.getBounds(),
      content: bw.getContentBounds(),
      display: { size: d.size, workArea: d.workArea, hz: d.displayFrequency || null, scaleFactor: d.scaleFactor, count: screen.getAllDisplays().length },
      gpu: a.getGPUFeatureStatus(),
      gpuDevice: info?.gpuDevice?.find((g) => g.active) ?? info?.gpuDevice?.[0] ?? null,
      ozone: a.commandLine.getSwitchValue('ozone-platform') || a.commandLine.getSwitchValue('ozone-platform-hint') || null,
    }
  })
  const view = await win.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio }))
  const appDir = env.RIMELIGHT_APP || repo
  const software = !/^enabled/.test(main.gpu.gpu_compositing ?? '')
  const scan = (await api('getScanStatus')).scanStatus
  doc.meta = {
    date: new Date().toISOString(),
    build: {
      dir: path.basename(appDir),
      version: JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')).version,
      commit: git(appDir, 'rev-parse', 'HEAD'),
      dirty: Boolean(git(appDir, 'status', '--porcelain', '--untracked-files=no')),
    },
    harness: git(repo, 'rev-parse', 'HEAD'),
    fixture: { songs: scan?.count ?? null, folders: scan?.folderCount ?? null, lastScan: scan?.lastScan ?? null },
    session: { type: env.XDG_SESSION_TYPE ?? null, desktop: env.XDG_CURRENT_DESKTOP ?? null, wayland: Boolean(env.WAYLAND_DISPLAY) },
    ...main,
    viewport: view,
    softwareCompositing: software,
    presentation: software ? 'simulated' : 'reported by the platform',
  }

  // ---- one action
  let serial = 0
  const anchor = () =>
    win.evaluate(() => {
      const box = document.querySelector('#main-scroll-area #scroll-viewport')
      if (!box) return null
      const top = box.getBoundingClientRect().top
      const links = [...box.querySelectorAll('a[href]')].filter((a) => a.querySelector('img'))
      const first = links.map((a) => ({ href: a.getAttribute('href'), y: a.getBoundingClientRect().top - top })).filter((a) => a.y >= 0).sort((a, b) => a.y - b.y)[0]
      return { scrollTop: box.scrollTop, first: first ?? null }
    })
  async function action({ use, name, id, opens, watch, tabChange = false, before }) {
    const token = `a${++serial}`
    await prepareInput(win, INPUT, id)
    const at = env.SCROLL === '1' ? await anchor() : undefined
    const count = await win.evaluate(() => ({ commits: window.__rc.commits, by: { ...window.__rc.byName } }))
    const events = []
    const onData = (e) => events.push(...e.value)
    if (TRACE) {
      cdp.on('Tracing.dataCollected', onData)
      await cdp.send('Tracing.start', { categories: CATS, transferMode: 'ReportEvents' })
    }
    if (before) {
      await sleep(QUIET)
      let turned = false
      try {
        turned = await before()
      } finally {
        if (!turned && TRACE) {
          cdp.off('Tracing.dataCollected', onData)
          const ended = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
          await cdp.send('Tracing.end')
          await ended
        }
      }
      if (!turned) return false
      // Armed and pressed in one go: the slide doesn't wait for the driver.
      await win.evaluate(
        ([t, w, b]) => {
          window.__panel.arm(t, w)
          if (b) document.querySelector(`[data-testid=${b}]`).click()
        },
        [token, watch, INPUT === 'script' ? id : null],
      )
      if (INPUT !== 'script') await press(win, INPUT, id)
    } else {
      await win.evaluate(([t, w]) => window.__panel.arm(t, w), [token, watch])
      await sleep(QUIET)
      if (env.BREAK !== 'input') await press(win, INPUT, id)
    }
    await sleep(TAIL)
    const page = await win.evaluate(() => window.__panel.done())
    if (TRACE) {
      const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
      await cdp.send('Tracing.end')
      await done
      cdp.off('Tracing.dataCollected', onData)
      if (env.BREAK === 'trace') events.length = 0
      if (env.RAW) {
        fs.mkdirSync(env.RAW, { recursive: true })
        fs.writeFileSync(path.join(env.RAW, `${THEME}-${PAGE}-${TAB}-${token}-${name}.json`), JSON.stringify({ traceEvents: events }), { mode: 0o600 })
      }
    }
    const after = await win.evaluate(() => ({ commits: window.__rc.commits, by: { ...window.__rc.byName } }))
    const state = await panelState(win)
    const row = {
      use,
      action: name,
      opens,
      tabChange,
      input: INPUT,
      pageMarks: page.marks,
      callbacks: intervalStats(page.callbackIntervals),
      commits: after.commits - count.commits,
      rendered: Object.entries(after.by).map(([k, v]) => [k, v - (count.by[k] || 0)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 8),
      settledAs: opens ? state.open && state.tab === watch : !state.open,
    }
    if (at) {
      const now = await anchor()
      row.anchor = {
        same: Boolean(at.first && now?.first && at.first.href === now.first.href),
        scrollMoved: now ? now.scrollTop - at.scrollTop : null,
        dy: at.first && now?.first ? +(now.first.y - at.first.y).toFixed(1) : null,
      }
    }
    try {
      if (TRACE) Object.assign(row, analyseAction(events, { token, quietMs: QUIET }))
      else row.marks = page.marks
      row.problems = problemsOf(row)
      if (opens) assertPanel(state, watch, { playing: PLAY })
    } catch (e) {
      row.problems = [...(row.problems ?? []), String(e.message ?? e)]
    }
    for (const p of row.problems) problems.push(`${use} ${name}: ${p}`)
    rows.push(row)
    save()
    await sleep(250)
    return true
  }
  const btn = TABS[TAB]
  const open = (use) => action({ use, name: 'open', id: btn, opens: true, watch: TAB })
  const close = (use) => action({ use, name: 'close', id: btn, opens: false, watch: TAB })
  // The first use in this process: nothing of the panel mounted yet.
  await open('first')
  await close('first')
  if (KIND !== 'cold') {
    for (let i = 0; i < N; i++) {
      await open('repeat')
      await close('repeat')
    }
    // Reversals: the opposite press half-way through a real slide, in the
    // same trace. Nothing is held still for it: holding an animation outlives
    // a build's own timers and measures something nobody does. Tests use
    // e2e-panel-close-reversals.mjs for exact positions.
    const half = async (dir) => {
      const ok = await win.evaluate(
        async ({ b, skip }) => {
          if (!skip) document.querySelector(`[data-testid=${b}]`).click()
          const p = document.querySelector('[data-testid=side-panel-queue]').closest('aside')
          const t0 = performance.now()
          let seen = false
          while (performance.now() - t0 < 1500) {
            await new Promise((r) => requestAnimationFrame(r))
            const a = p.getAnimations().find((x) => x instanceof CSSTransition && x.transitionProperty === 'transform')
            if (a) {
              seen = true
              if (Number(a.currentTime) >= Number(a.effect.getTiming().duration) * 0.25) return 'half'
            } else if (seen) return 'over'
          }
          return seen ? 'over' : 'never'
        },
        { b: btn, skip: env.BREAK === 'reversal' },
      )
      if (ok === 'half') return true
      if (ok === 'never') throw new Error(`reversal ${dir}: the slide to reverse never started`)
      // This machine drew no frame between a quarter of the slide and its
      // end: there was nothing to turn round. Back, and try again.
      await win.evaluate((b) => document.querySelector(`[data-testid=${b}]`).click(), btn)
      await sleep(800)
      return false
    }
    const reversal = async (o, dir) => {
      for (let i = 0; i < 8; i++) if (await action({ use: 'repeat', id: btn, watch: TAB, ...o, before: () => half(dir) })) return
      problems.push(`reversal ${dir}: every slide was over before a frame could show it half-way`)
    }
    for (let i = 0; i < Math.max(2, Math.ceil(N / 2)); i++) {
      await open('setup')
      rows.pop()
      try {
        await reversal({ name: 'reverse-close', opens: true }, 'while closing')
        await close('setup')
        rows.pop()
        await reversal({ name: 'reverse-open', opens: false }, 'while opening')
      } catch (e) {
        problems.push(String(e.message ?? e))
        break
      }
    }
    // Queue ↔ Lyrics while open: no slide, the content changes in place.
    if (!(await panelState(win)).open) {
      await open('setup')
      rows.pop()
    }
    for (let i = 0; i < Math.max(2, Math.ceil(N / 2)); i++) {
      await action({ use: 'repeat', name: `tab-${other}`, id: TABS[other], opens: true, watch: other, tabChange: true })
      await action({ use: 'repeat', name: `tab-${TAB}`, id: btn, opens: true, watch: TAB, tabChange: true })
    }
    await close('setup')
    rows.pop()
    // First after leaving and returning: images cached, page mounted anew.
    await win.evaluate(() => (window.location.hash = '/library/genres'))
    await sleep(1500)
    await win.evaluate((h) => (window.location.hash = h), hash)
    await sleep(3000)
    await open('navigated')
    await close('navigated')
  }
  if (s.errors.length) problems.push(...s.errors.map((e) => `page error: ${e}`))
} catch (e) {
  problems.push(`run: ${String(e.stack ?? e).slice(0, 600)}`)
} finally {
  save()
  await s?.close()
}

const groups = {}
for (const r of rows) (groups[`${r.use}/${r.action}`] ??= []).push(r)
for (const [k, list] of Object.entries(groups)) {
  const iv = intervalStats(list.flatMap((r) => r.phases?.slide?.frames?.intervals ?? []))
  const sum = (f) => list.every((r) => r.phases?.slide?.frames) ? list.reduce((a, r) => a + r.phases.slide.frames[f], 0) : null
  const mid = (xs) => intervalStats(xs.filter(Number.isFinite)).p50
  console.log(`${THEME} ${PAGE} ${TAB} ${k} n=${list.length} firstMotion ${mid(list.map((r) => r.firstMotion))} slide P50/P95/max ${iv.p50}/${iv.p95}/${iv.max} partial/dropped/total ${sum('partial')}/${sum('dropped')}/${sum('total')} raster ${mid(list.map((r) => r.phases?.slide?.processes?.raster))} commits ${mid(list.map((r) => r.commits))}`)
}
if (env.JSON === '1') for (const r of rows) console.log(JSON.stringify(r))
for (const p of problems) console.log(`PROBLEM ${p}`)
process.exit(problems.length ? 1 : 0)
