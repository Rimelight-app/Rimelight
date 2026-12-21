// 0.7.4 (LY-01): main-thread cost of browsing synced lyrics with the wheel.
// Serves a synced lyrics file of LINES lines (default 40, 400, 2000) for the
// playing song, opens Lyrics in the right-hand panel, then sends 120 wheel
// events (one per frame) and reads Chromium's ScriptDuration and
// LayoutDuration over them. Also checks the column returns to the current
// line after the 2.5 s pause, and no page errors.
// Usage (from tools/dev-rig):
//   RIMELIGHT_APP=<app> perf/xrun.sh node perf/lyrics-wheel.mjs
// Prints one JSON line per size. CPU-only evidence (Xvfb): attribution, not
// hardware frame timing.
import path from 'node:path'
import { api, launch, RIG, sleep } from './lib.mjs'

const sizes = (process.env.LINES || '40,400,2000').split(',').map(Number)
const song = (
  await api('search3', { query: 'Perf Song', songCount: 10 })
).searchResult3.song.find((x) => x.artist === 'Perf Rig')
const out = []
for (const n of sizes) {
  const s = await launch({
    userData: path.join(RIG, `userdata-lyrics-wheel-${n}`),
    fresh: true,
    size: [1440, 900],
  })
  const { win, cdp } = s
  try {
    await win.route(/getLyricsBySongId/, (route) => {
      const line = Array.from({ length: n }, (_, i) => ({
        start: i * 1500,
        value: `Line ${i + 1} — a synced lyric line long enough to wrap now and then`,
      }))
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          'subsonic-response': {
            status: 'ok',
            version: '1.16.1',
            openSubsonic: true,
            lyricsList: { structuredLyrics: [{ synced: true, lang: 'eng', line }] },
          },
        }),
      })
    })
    await win.evaluate((x) => {
      window.__cp.app.getState().update.setOpenDialog(false)
      const a = window.__cp.player.getState().actions
      a.setSongList([x], 0)
      a.setPlayingState(false)
    }, song)
    await sleep(800)
    await win.evaluate(() => document.querySelector('[data-testid=player-lyrics-button]').click())
    await win.waitForFunction(
      (want) => document.querySelectorAll('aside p.origin-left').length >= want,
      n,
      { timeout: 15000 },
    )
    await sleep(800)
    await cdp.send('Performance.enable')
    const metric = async () => {
      const { metrics } = await cdp.send('Performance.getMetrics')
      const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]))
      return { script: m.ScriptDuration, layout: m.LayoutDuration, style: m.RecalcStyleDuration }
    }
    const a = await metric()
    await win.evaluate(async () => {
      const box = document.querySelector('aside p.origin-left').closest('.relative.h-full')
      for (let i = 0; i < 120; i++) {
        box.dispatchEvent(new WheelEvent('wheel', { deltaY: i % 40 < 20 ? 24 : -24, bubbles: true }))
        await new Promise((r) => requestAnimationFrame(r))
      }
    })
    const b = await metric()
    // Returns to the current line after the pause.
    await sleep(3200)
    const back = await win.evaluate(() => {
      const col = document.querySelector('aside p.origin-left').parentElement
      return col.style.transition.includes('320ms') || col.style.transition.includes('0ms')
    })
    const r = {
      lines: n,
      scriptMs: +((b.script - a.script) * 1000).toFixed(1),
      layoutMs: +((b.layout - a.layout) * 1000).toFixed(1),
      styleMs: +((b.style - a.style) * 1000).toFixed(1),
      returned: back,
      errors: s.errors.length,
    }
    out.push(r)
    console.log(JSON.stringify(r))
  } finally {
    await s.close()
  }
}
