// 0.7.4 follow-up: the right-hand panel's open and close, attributed from a
// Chromium trace instead of rAF timestamps. Each action (one open or one
// close) is traced on its own, from just before the click to 700 ms after.
//
// Per action it reports, from the renderer main thread (trace-frames.mjs):
//   script / style / layout / paint self time (ms), layouts and the layout
//   objects they touched, style recalcs and elements, the worst frame's work;
// from the whole trace:
//   raster   RasterTask time on the raster threads (ms)
//   gpu      GPU-process main-thread time, where the trace shows it (ms)
//   frames   Chromium's own frame reporter (PipelineReporter): presented,
//            dropped and partial frames, when the build records them;
// and from a React DevTools-style hook: commits and the components that
// rendered, so a re-render during the slide shows by name.
//
// Usage (from tools/dev-rig):
//   THEME=glass|liquid-glass PAGE=albums|home|album|artist|playlist N=6
//   RIMELIGHT_APP=<app> perf/xrun.sh node perf/panel-trace.mjs
// JSON=1 prints one JSON line per action; a summary line per direction is
// always printed. Under Xvfb (software compositing) the GPU numbers describe
// SwiftShader/CPU work, not Iris Xe.
import { api, findAlbum, findPlaylist, launch, RIG, sleep } from './lib.mjs'
import { framesFromTrace } from './trace-frames.mjs'

const THEME = process.env.THEME || 'liquid-glass'
const PAGE = process.env.PAGE || 'albums'
const N = Number(process.env.N || 6)
const CATS = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'blink',
  'cc',
  'viz',
  'gpu',
  'benchmark',
  'graphics.pipeline',
].join(',')

const HOOK = () => {
  if (window.__rc) return
  const S = (window.__rc = { commits: 0, byName: {} })
  const nameOf = (f) => {
    const t = f.type
    if (!t) return '?'
    const inner = t.render || t.type || t
    return t.displayName || inner.displayName || inner.name || t.name || 'anonymous'
  }
  const COMPONENT = new Set([0, 1, 11, 14, 15])
  const walk = (root) => {
    const stack = [root]
    while (stack.length) {
      const f = stack.pop()
      const alt = f.alternate
      if (COMPONENT.has(f.tag) && alt && f.flags & 1) {
        const n = nameOf(f)
        S.byName[n] = (S.byName[n] || 0) + 1
        // Where an update started: the nearest component above did no work.
        let p = f.return
        while (p && !COMPONENT.has(p.tag)) p = p.return
        if (!p || !(p.flags & 1) || !p.alternate) {
          let chain = n
          let q = p
          for (let k = 0; k < 3 && q; k++) {
            chain = `${nameOf(q)}>${chain}`
            q = q.return
            while (q && !COMPONENT.has(q.tag)) q = q.return
          }
          S.roots = S.roots || {}
          S.roots[chain] = (S.roots[chain] || 0) + 1
        }
      }
      if (!alt || f.child !== alt.child) {
        let c = f.child
        while (c) {
          stack.push(c)
          c = c.sibling
        }
      }
    }
  }
  const renderers = new Map()
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers,
    supportsFiber: true,
    inject(r) {
      renderers.set(renderers.size + 1, r)
      return renderers.size
    },
    onCommitFiberRoot(_id, root) {
      S.commits++
      try {
        walk(root.current)
      } catch {}
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onScheduleFiberRoot() {},
    checkDCE() {},
  }
}

const s = await launch({
  userData: `${RIG}/userdata-panel-trace-${THEME}-${PAGE}`,
  size: (process.env.SIZE || '1920x1080').split('x').map(Number),
  fresh: true,
})
const { win, cdp } = s
await win.context().addInitScript(HOOK)
await win.reload()
await sleep(2500)
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter(
  (x) => x.artist === 'Perf Rig',
)
await win.evaluate((list) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  const a = window.__cp.player.getState().actions
  a.setSongList(list, 0)
  a.setPlayingState(false)
}, songs)
await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), THEME)
const big = await findAlbum('Big Album')
const hash = {
  albums: '/library/albums',
  home: '/',
  album: `/library/albums/${big.id}`,
  artist: `/library/artists/${big.artistId}`,
  playlist: `/library/playlists/${(await findPlaylist('Big Playlist 10000')).id}`,
}[PAGE]
await win.evaluate((h) => (window.location.hash = h), hash)
await sleep(4500)
// PROBE (diagnostic only, never a shipping setting):
//   fixedinset  the page keeps its closed inset while the panel slides over it
//   nopanel     the page inset changes, the panel itself is not drawn
//   noresize    the grid ignores width changes during the action (--gw frozen)
const PROBES = {
  fixedinset:
    'main.pr-\\[calc\\(var\\(--side-panel-width\\)\\+24px\\)\\]{padding-right:.75rem!important}:root.liquid-glass .lg-page{padding-right:12px!important}',
  nopanel: 'aside[aria-hidden]{visibility:hidden!important}',
  noimg: '#main-scroll-area img{visibility:hidden!important}',
  noshadow: '#main-scroll-area .group.aspect-square{box-shadow:none!important}',
  nogradient: '#main-scroll-area .group.aspect-square .bg-gradient-to-t{background-image:none!important}',
  noheaderblur: '#main-scroll-area [class*=backdrop-blur]{backdrop-filter:none!important}',
  nocards: '#main-scroll-area [data-testid=card-image-link]{visibility:hidden!important}',
}
if (process.env.PROBE)
  await win.evaluate((css) => {
    const st = document.createElement('style')
    st.textContent = css
    document.head.appendChild(st)
  }, PROBES[process.env.PROBE])
if (process.env.PLAY === '1')
  await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(true))

async function traced(fn) {
  const events = []
  const onData = (e) => events.push(...e.value)
  cdp.on('Tracing.dataCollected', onData)
  await cdp.send('Tracing.start', { categories: CATS, transferMode: 'ReportEvents' })
  const before = await win.evaluate(() => ({ commits: window.__rc.commits, byName: { ...window.__rc.byName }, roots: { ...(window.__rc.roots || {}) } }))
  await sleep(100)
  await fn()
  await sleep(700)
  const after = await win.evaluate(() => ({ commits: window.__rc.commits, byName: { ...window.__rc.byName }, roots: { ...(window.__rc.roots || {}) } }))
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
  await cdp.send('Tracing.end')
  await done
  cdp.off('Tracing.dataCollected', onData)
  const main = framesFromTrace(events)
  // Raster and GPU work, all processes.
  const sum = (pred) =>
    events.filter((e) => e.ph === 'X' && pred(e)).reduce((a, e) => a + (e.dur || 0), 0) / 1000
  const threadNames = new Map()
  for (const e of events)
    if (e.ph === 'M' && e.name === 'thread_name') threadNames.set(`${e.pid}:${e.tid}`, e.args?.name)
  const onThread = (e, re) => re.test(threadNames.get(`${e.pid}:${e.tid}`) || '')
  const raster = sum((e) => e.name === 'RasterTask')
  const gpuMain = sum((e) => onThread(e, /^CrGpuMain$/) && /^(GpuChannel::ExecuteDeferredRequest|CommandBufferStub::OnAsyncFlush|SkiaOutputSurfaceImplOnGpu::.*|DisplayScheduler::DrawAndSwap|Graphics\.Pipeline\.DrawAndSwap)/.test(e.name))
  const vizDraw = sum((e) => onThread(e, /VizCompositor/) && /^(Display::DrawAndSwap|DirectRenderer::DrawFrame)$/.test(e.name))
  // Chromium's own frame reporter (cc PipelineReporter): one async slice
  // per frame from BeginImplFrame to presentation, with its fate. On a
  // real display the end is the presentation time the platform reported.
  // Only frames that carried animation count (has_*_animation), so idle
  // time after the slide doesn't read as a long frame.
  const states = {}
  const begins = new Map()
  const byHost = new Map()
  for (const e of events) {
    if (e.name !== 'PipelineReporter') continue
    if (e.ph === 'b') begins.set(`${e.pid}:${e.id ?? e.id2?.local}`, e)
    else if (e.ph === 'e') {
      const b = begins.get(`${e.pid}:${e.id ?? e.id2?.local}`)
      const fr = b?.args?.frame_reporter ?? b?.args?.chrome_frame_reporter
      if (!fr) continue
      const st = fr.state ?? 'unknown'
      states[st] = (states[st] || 0) + 1
      const animating = fr.has_compositor_animation || fr.has_main_animation || fr.has_smooth_input_main
      const host = `${b.pid}:${fr.layer_tree_host_id}`
      if (!byHost.has(host)) byHost.set(host, [])
      byHost.get(host).push({ end: e.ts, state: st, animating })
    }
  }
  // The renderer's layer tree: the host with the most frames.
  const frames = [...byHost.values()].sort((a, b) => b.length - a.length)[0] ?? []
  frames.sort((a, b) => a.end - b.end)
  const shown = frames.filter((f) => f.state.startsWith('STATE_PRESENTED') && f.animating)
  // Intervals within one run of animation only: a frame the compositor
  // reports as not wanting an update (or a frame without animation) ends
  // the run, so the quiet time between the slide and a later, separate
  // animation (e.g. the Liquid Glass hand-over) is not read as one frame.
  const frameIntervals = []
  let prev = null
  for (const f of frames) {
    if (!f.animating || f.state === 'STATE_NO_UPDATE_DESIRED') {
      prev = null
      continue
    }
    if (!f.state.startsWith('STATE_PRESENTED')) continue
    if (prev) frameIntervals.push(+((f.end - prev.end) / 1000).toFixed(2))
    prev = f
  }
  const dropped = frames.filter((f) => f.animating && f.state === 'STATE_DROPPED').length
  const rerendered = {}
  for (const [k, v] of Object.entries(after.byName)) {
    const d = v - (before.byName[k] || 0)
    if (d > 0) rerendered[k] = d
  }
  const top = Object.entries(rerendered)
    .sort((a, b) => b[1] - a[1])
    .slice(0, Number(process.env.TOP || 8))
  // Heaviest frames, as ms after the click (marked in the trace).
  const clickTs = events.find((e) => e.name === 'EventDispatch' && e.args?.data?.type === 'click')?.ts ?? main.perFrame[0]?.ts ?? 0
  const heavy = [...main.perFrame]
    .sort((a, b) => b.work - a.work)
    .slice(0, 3)
    .map((f) => ({ at: Math.round((f.ts - clickTs) / 1000), work: f.work, top: f.top }))
  const roots = Object.entries(after.roots)
    .map(([k, v]) => [k, v - (before.roots[k] || 0)])
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
  return {
    roots,
    heavy,
    script: main.script.total,
    style: main.style.total,
    layout: main.layout.total,
    paint: main.paint.total,
    worstFrameWork: main.work.worst,
    layouts: main.counters.layouts,
    layoutObjects: main.counters.layoutObjects,
    styleRecalcs: main.counters.styleRecalcs,
    styleElements: main.counters.styleElements,
    raster: +raster.toFixed(1),
    gpuMain: +gpuMain.toFixed(1),
    vizDraw: +vizDraw.toFixed(1),
    frameStates: states,
    frameIntervals,
    dropped,
    presented: shown.length,
    commits: after.commits - before.commits,
    rerendered: top,
  }
}

const rows = []
// TAB=lyrics opens the Lyrics panel instead of the Queue.
const button = process.env.TAB === 'lyrics' ? 'player-lyrics-button' : 'player-queue-button'
const click = () => win.evaluate((id) => document.querySelector(`[data-testid=${id}]`).click(), button)
for (let i = 0; i < N; i++) {
  rows.push({ direction: 'open', use: i ? 'repeat' : 'first', ...(await traced(click)) })
  await sleep(300)
  rows.push({ direction: 'close', use: i ? 'repeat' : 'first', ...(await traced(click)) })
  await sleep(300)
}
const med = (xs) => {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b)
  return s.length ? s[Math.floor(s.length / 2)] : null
}
if (process.env.JSON === '1') for (const r of rows) console.log(JSON.stringify(r))
for (const d of ['open', 'close']) {
  const L = rows.filter((r) => r.direction === d && r.use === 'repeat')
  const keys = ['script', 'style', 'layout', 'paint', 'worstFrameWork', 'layouts', 'layoutObjects', 'styleElements', 'raster', 'gpuMain', 'vizDraw', 'commits', 'dropped', 'presented']
  const m = Object.fromEntries(keys.map((k) => [k, med(L.map((r) => r[k]))]))
  const iv = L.flatMap((r) => r.frameIntervals).sort((a, b) => a - b)
  const pq = (p) => (iv.length ? iv[Math.min(iv.length - 1, Math.ceil(p * iv.length) - 1)] : null)
  Object.assign(m, { frameP50: pq(0.5), frameP95: pq(0.95), frameP99: pq(0.99), frameWorst: iv.at(-1) ?? null })
  const states = {}
  for (const r of L) for (const [k, v] of Object.entries(r.frameStates)) states[k] = (states[k] || 0) + v
  console.log(`SUMMARY ${JSON.stringify({ theme: THEME, page: PAGE, direction: d, n: L.length, ...m, frameStates: states, rerendered: L[0]?.rerendered })}`)
}
await s.close()
process.exit(0)
