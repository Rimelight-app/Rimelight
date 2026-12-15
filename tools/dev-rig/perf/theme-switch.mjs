// 0.7.0 follow-up 4: the theme switch, frame by frame. With a song playing
// and Settings → Appearance open, clicks the Liquid Glass tile, then the Glass
// tile, ROUNDS times. For every switch it records:
//   - the frames the compositor drew (CDP screencast, every frame), saved as
//     JPEGs in <out>/<n>-<to>/ with their times, so they can be looked at
//     one by one (blank, half-styled or jumping frames),
//   - rAF frame times in the renderer over the switch (mean, p95, worst),
//   - whether the song kept playing and Settings stayed on Appearance.
// Usage (from tools/dev-rig):
//   SIZE=1440x900 RIMELIGHT_GPU=on perf/xrun.sh node perf/theme-switch.mjs <out dir>
import fs from 'node:fs'
import path from 'node:path'
import { findAlbum, launch, RIG, sleep } from './lib.mjs'

const out = process.argv[2] || '/tmp/theme-switch'
const ROUNDS = Number(process.env.ROUNDS || 3)
fs.rmSync(out, { recursive: true, force: true })
fs.mkdirSync(out, { recursive: true })

const s = await launch({ userData: `${RIG}/userdata-theme-switch` })
const { win } = s
await win.evaluate(() => window.__cp.theme.getState().setTheme('glass'))
await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
await sleep(800)

// A song playing.
const album = await findAlbum('Fault Test')
await win.evaluate((id) => (window.location.hash = `/library/albums/${id}`), album.id)
await sleep(2500)
await win.getByRole('button', { name: /^(Play all|Pause)$/ }).first().click()
await sleep(1500)

// Settings → Appearance.
await win.evaluate(() => {
  const st = window.__cp.app.getState().settings
  st.setCurrentPage('appearance')
  st.setOpenDialog(true)
})
await sleep(1500)

const cdp = await win.context().newCDPSession(win)
const stats = (iv) => {
  const a = [...iv].sort((x, y) => x - y)
  const mean = iv.reduce((x, y) => x + y, 0) / Math.max(1, iv.length)
  return {
    frames: iv.length,
    mean: Math.round(mean * 10) / 10,
    p95: Math.round(a[Math.floor(a.length * 0.95)] ?? 0),
    worst: Math.round(a[a.length - 1] ?? 0),
  }
}

const results = []
let n = 0
for (let r = 0; r < ROUNDS; r++) {
  for (const to of ['liquid-glass', 'glass']) {
    n++
    const dir = path.join(out, `${n}-${to}`)
    fs.mkdirSync(dir)
    const shots = []
    const onFrame = async (f) => {
      shots.push({ t: f.metadata.timestamp, data: f.data })
      await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
    }
    cdp.on('Page.screencastFrame', onFrame)
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 70, everyNthFrame: 1 })
    await sleep(300)
    const before = await win.evaluate(() => window.__cp.player.getState().playerProgress.progress ?? 0)
    const raf = win.evaluate(
      () =>
        new Promise((res) => {
          const iv = []
          let last = performance.now()
          const t0 = last
          const tick = (t) => {
            iv.push(t - last)
            last = t
            if (t - t0 < 1200) requestAnimationFrame(tick)
            else res(iv.slice(1))
          }
          requestAnimationFrame(tick)
        }),
    )
    const tev = []
    if (process.env.TRACE) {
      cdp.on('Tracing.dataCollected', (e) => tev.push(...e.value))
      await cdp.send('Tracing.start', {
        categories: 'devtools.timeline,disabled-by-default-devtools.timeline,blink,cc,viz',
        transferMode: 'ReportEvents',
      })
    }
    const tClick = Date.now() / 1000
    await win.locator(`[data-testid="theme-tile-${to}"]`).click()
    const iv = await raf
    await sleep(300)
    if (process.env.TRACE) {
      const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
      await cdp.send('Tracing.end')
      await done
      const threads = {}
      for (const e of tev) if (e.ph === 'M' && e.name === 'thread_name') threads[`${e.pid}:${e.tid}`] = e.args.name
      const agg = {}
      for (const e of tev) {
        if (e.ph !== 'X' || !e.dur) continue
        const th = threads[`${e.pid}:${e.tid}`] ?? e.tid
        if (!/CrRendererMain|Viz|Compositor/.test(th)) continue
        const k = `${th} | ${e.name}`
        agg[k] = (agg[k] ?? 0) + e.dur / 1000
      }
      console.log(`--- trace ${to}`)
      for (const [k, v] of Object.entries(agg).sort((x, y) => y[1] - x[1]).slice(0, Number(process.env.TRACE)))
        console.log(String(Math.round(v)).padStart(6), k)
    }
    await cdp.send('Page.stopScreencast')
    cdp.off('Page.screencastFrame', onFrame)
    const state = await win.evaluate(() => ({
      theme: window.__cp.theme.getState().theme,
      settingsOpen: window.__cp.app.getState().settings.openDialog,
      page: window.__cp.app.getState().settings.currentPage,
      playing: window.__cp.player.getState().playerState.isPlaying,
      time: window.__cp.player.getState().playerProgress.progress ?? 0,
    }))
    // Frames from the click on, with their gaps.
    const after = shots.filter((f) => f.t >= tClick - 0.05)
    const gaps = []
    after.forEach((f, i) => {
      fs.writeFileSync(
        path.join(dir, `${String(i).padStart(3, '0')}-${Math.round((f.t - tClick) * 1000)}ms.jpg`),
        Buffer.from(f.data, 'base64'),
      )
      if (i) gaps.push(Math.round((f.t - after[i - 1].t) * 1000))
    })
    const res = {
      switch: `${n} → ${to}`,
      raf: stats(iv),
      drawnFrames: after.length,
      frameGapsMs: gaps.slice(0, 40).join(' '),
      ok: state.theme === to && state.settingsOpen && state.page === 'appearance',
      playing: state.playing,
      songAdvanced: Math.round((state.time - before) * 10) / 10,
    }
    results.push(res)
    console.log(JSON.stringify(res))
    await sleep(800)
  }
}
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 1))
await s.close().catch(() => {})
process.exit(0)
