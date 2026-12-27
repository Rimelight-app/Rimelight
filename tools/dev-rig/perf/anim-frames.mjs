// Frame timings of the app's animations (0.6.8). Each animation is run RUNS
// times; for each run the renderer records every requestAnimationFrame time
// from just before the trigger until 700 ms after it, and CDP's
// Performance.getMetrics gives the layout / style / script time it cost.
// Printed per animation (medians over the runs): frames, mean and 95th
// percentile frame interval, worst frame, frames over 25 ms ("long"), layout
// and style ms per run; for the right-hand panel also how many different
// widths the page behind it went through (1 or 2 = jumped, many = resized
// with the panel).
// Usage (from tools/dev-rig):
//   SIZE=1440x900 perf/xrun.sh node perf/anim-frames.mjs [label]
//   RIMELIGHT_APP=<other build dir> (e.g. a worktree of v0.6.7)
//   PROFILE=cpu4 (renderer JavaScript 4x slower), REDUCE=1 (Reduce effects on)
//   ONLY=panel,settings,... (a subset), RUNS=8, THEME=liquid-glass
import { findAlbum, launch, sleep, writeResult } from './lib.mjs'
import { clickFullscreen } from '../lib/open-fullscreen.mjs'

const label = process.argv[2] || 'run'
const RUNS = Number(process.env.RUNS || 8)
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null
const REDUCE = process.env.REDUCE === '1'

const s = await launch({
  userData: `${process.env.RIG || '/tmp/rimelight-rig'}/userdata-anim`,
})
const { win, cdp } = s
await cdp.send('Performance.enable')
await sleep(2000)

await win.evaluate(
  (on) => window.__cp.effects.getState().setReduceEffects(on),
  REDUCE,
)
// THEME=liquid-glass (0.7.0): measure another theme (default: as saved, Glass).
if (process.env.THEME)
  await win.evaluate(
    (t) => window.__cp.theme.getState().setTheme(t),
    process.env.THEME,
  )
// A queue to show and a song to show lyrics for.
const album = await findAlbum('Cold Harbour')
await win.evaluate(
  (h) => (window.location.hash = h),
  `/library/albums/${album.id}`,
)
await sleep(2500)
await win
  .getByRole('button', { name: /^(Play all|Pause)$/ })
  .first()
  .click()
await sleep(1500)
await win.evaluate(() =>
  window.__cp.player.getState().actions.setPlayingState(false),
)
await sleep(2500)

const metric = async () => {
  const { metrics } = await cdp.send('Performance.getMetrics')
  const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]))
  return {
    layout: m.LayoutDuration * 1000,
    style: m.RecalcStyleDuration * 1000,
    script: m.ScriptDuration * 1000,
  }
}

/** Records frames (and the width of `widthSel`, if given) for `ms` after `trigger`. */
async function measure(trigger, { ms = 700, widthSel = null } = {}) {
  await win.evaluate((sel) => {
    // Each measurement has its own record; a loop left from an earlier one
    // stops (it holds its own record, now switched off).
    if (window.__anim) window.__anim.on = false
    const a = { frames: [], widths: [], on: true }
    window.__anim = a
    const tick = (t) => {
      if (!a.on) return
      a.frames.push(t)
      if (sel) {
        const el = document.querySelector(sel)
        a.widths.push(el ? Math.round(el.getBoundingClientRect().width) : -1)
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }, widthSel)
  await sleep(120)
  const m0 = await metric()
  await trigger()
  await sleep(ms)
  const m1 = await metric()
  const rec = await win.evaluate(() => {
    window.__anim.on = false
    return window.__anim
  })
  // Frames from the trigger on (drop the 120 ms lead-in).
  const f = rec.frames
  const start = f.findIndex((t) => t - f[0] >= 110)
  const frames = f.slice(Math.max(1, start))
  const iv = frames.slice(1).map((t, i) => t - frames[i])
  const widths = rec.widths.slice(Math.max(1, start))
  return {
    frames: frames.length,
    mean: iv.reduce((a, b) => a + b, 0) / Math.max(1, iv.length),
    p95: [...iv].sort((a, b) => a - b)[Math.floor(iv.length * 0.95)] ?? 0,
    max: Math.max(0, ...iv),
    long: iv.filter((x) => x > 25).length,
    layout: m1.layout - m0.layout,
    style: m1.style - m0.style,
    script: m1.script - m0.script,
    widthSteps: widthSel ? new Set(widths.filter((w) => w > 0)).size : null,
  }
}

const med = (xs) => {
  const a = [...xs].sort((x, y) => x - y)
  return a.length ? a[Math.floor(a.length / 2)] : 0
}
const results = {}
function summarize(name, runs) {
  const r = {}
  for (const k of Object.keys(runs[0])) {
    if (runs[0][k] === null) continue
    r[k] = Math.round(med(runs.map((x) => x[k])) * 10) / 10
  }
  r.worst = Math.round(Math.max(...runs.map((x) => x.max)) * 10) / 10
  r.longTotal = runs.reduce((a, x) => a + x.long, 0)
  results[name] = r
  console.log(
    `${name.padEnd(34)} frames ${String(r.frames).padStart(3)}  mean ${String(r.mean).padStart(5)} ms  p95 ${String(r.p95).padStart(5)}  max ${String(r.max).padStart(5)} (worst ${r.worst})  long ${r.longTotal}/${runs.length} runs  layout ${r.layout} ms  style ${r.style} ms  script ${r.script} ms${r.widthSteps !== undefined ? `  widths ${r.widthSteps}` : ''}`,
  )
}
async function series(name, fn) {
  if (ONLY && !ONLY.some((o) => name.startsWith(o))) return
  const runs = []
  for (let i = 0; i < RUNS; i++) runs.push(await fn(i))
  summarize(name, runs)
}

const click = (sel) => () => win.locator(sel).first().click()
const panelState = () =>
  win.evaluate(() => {
    const p = window.__cp.player.getState().playerState
    return p.mainDrawerState && (p.lyricsState || p.queueState)
  })

// ---- right-hand panel (Lyrics, Queue) over different pages ----
const PAGES = [
  ['album', `/library/albums/${album.id}`, 'main [data-test-id="table-row"]'],
  ['albums grid', '/library/albums', 'main a[href*="/library/albums/"]'],
  ['home', '/', 'main a[href*="/library/albums/"]'],
  ['artists grid', '/library/artists', 'main a[href*="/library/artists/"]'],
  ['songs', '/library/songs', 'main [data-test-id="table-row"]'],
]
const PANEL_PAGES = process.env.PAGES
  ? process.env.PAGES.split(',')
  : PAGES.map((p) => p[0])
for (const [pname, hash, widthSel] of PAGES) {
  if (!PANEL_PAGES.includes(pname)) continue
  await win.evaluate((h) => (window.location.hash = h), hash)
  await sleep(2500)
  for (const which of pname === 'album' ? ['lyrics', 'queue'] : ['queue']) {
    const btn = `[data-testid=player-${which}-button]`
    const ensure = async (want) => {
      if ((await panelState()) !== want) {
        await win.locator(btn).click()
        await sleep(800)
      }
    }
    await series(`panel-${which}-open (${pname})`, async () => {
      await ensure(false)
      return measure(click(btn), { widthSel })
    })
    await series(`panel-${which}-close (${pname})`, async () => {
      await ensure(true)
      return measure(click(btn), { widthSel })
    })
    await ensure(false)
  }
}

// ---- Lyrics ↔ Queue in the open panel (fade added in 0.6.8) ----
if (
  !ONLY ||
  ONLY.some((o) => 'panel-switch'.startsWith(o) || o === 'panel-switch')
) {
  await win.evaluate(
    (h) => (window.location.hash = h),
    `/library/albums/${album.id}`,
  )
  await sleep(2000)
  if (!(await panelState())) {
    await win.locator('[data-testid=player-queue-button]').click()
    await sleep(800)
  }
  await series('panel-switch', async (i) =>
    measure(click(`[data-testid=side-panel-${i % 2 ? 'queue' : 'lyrics'}]`), {
      ms: 500,
    }),
  )
  await win
    .locator('[data-testid=player-queue-button]')
    .click()
    .catch(() => {})
  await sleep(800)
  if (await panelState()) {
    await win.locator('[data-testid=player-queue-button]').click()
    await sleep(800)
  }
}

// ---- page change (Albums → album → Albums) ----
await series('page-change', async (i) =>
  measure(async () => {
    await win.evaluate(
      ([h]) => (window.location.hash = h),
      [i % 2 === 0 ? `/library/albums/${album.id}` : '/library/albums'],
    )
  }),
)

// ---- Settings ----
const setSettings = (open) =>
  win.evaluate((o) => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage('appearance')
    st.setOpenDialog(o)
  }, open)
await series('settings-open', async () => {
  await setSettings(false)
  await sleep(500)
  return measure(() => setSettings(true))
})
await series('settings-close', async () => {
  await setSettings(true)
  await sleep(600)
  return measure(() => setSettings(false))
})
await series('settings-page-switch', async (i) => {
  await setSettings(true)
  await sleep(500)
  return measure(
    () =>
      win.evaluate(
        (p) => window.__cp.app.getState().settings.setCurrentPage(p),
        i % 2 ? 'appearance' : 'about',
      ),
    { ms: 500 },
  )
})
await setSettings(false)
await sleep(500)

// ---- Fullscreen player ----
const fsOpen = () =>
  win.evaluate(() => window.__cp.player.getState().fullscreen.isFullscreen)
await series('fullscreen-open', async () => {
  if (await fsOpen()) {
    await win.locator('[role=dialog] .electron-drag button').first().click()
    await sleep(1000)
  }
  return measure(() => clickFullscreen(win), { ms: 900 })
})
await series('fullscreen-close', async () => {
  if (!(await fsOpen())) {
    await clickFullscreen(win)
    await sleep(1300)
  }
  return measure(click('[role=dialog] .electron-drag button'), { ms: 900 })
})
if (await fsOpen()) {
  await win.locator('[role=dialog] .electron-drag button').first().click()
  await sleep(1000)
}

// ---- Song menu (right-click a track row) ----
await win.evaluate(
  (h) => (window.location.hash = h),
  `/library/albums/${album.id}`,
)
await sleep(2000)
await series('context-menu-open', async () => {
  await win.keyboard.press('Escape')
  await sleep(300)
  return measure(
    () =>
      win
        .locator('main [data-test-id="table-row"]')
        .nth(2)
        .click({ button: 'right' }),
    { ms: 500 },
  )
})
await win.keyboard.press('Escape')
await sleep(300)

// ---- Song change (cover cross-fade behind everything) ----
await series('song-change', async () =>
  measure(
    () =>
      win.evaluate(() => window.__cp.player.getState().actions.playNextSong()),
    { ms: 1200 },
  ),
)

writeResult(`anim-frames-${label}`, {
  label,
  profile: process.env.PROFILE || 'normal',
  reduce: REDUCE,
  results,
})
await s.close()
