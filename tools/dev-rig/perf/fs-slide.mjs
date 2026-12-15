// 0.7.0: how smoothly the fullscreen player slides in and out. For each run
// it records, every frame, where the sheet's top edge is, from the click until
// it has settled, and prints (medians over RUNS):
//   - first: how far the sheet had already come in the first frame that shows
//     it (0 % = still at the bottom, 100 % = in place); a big number means
//     the start of the slide was skipped
//   - frames: frames in which the sheet was seen moving
//   - mean / max: time between those frames (16.7 ms = 60 fps)
//   - bigStep: the largest jump between two frames, in % of the window height
// Usage (from tools/dev-rig): SIZE=1440x900 perf/xrun.sh node perf/fs-slide.mjs
//   THEME=glass|liquid-glass   RUNS=6   RIMELIGHT_GPU=on (Liquid Glass lens)
import { findAlbum, launch, sleep } from './lib.mjs'

const RUNS = Number(process.env.RUNS || 6)
const s = await launch({
  userData: `${process.env.RIG || '/tmp/rimelight-rig'}/userdata-fs-slide`,
})
const { win } = s
if (process.env.THEME)
  await win.evaluate(
    (t) => window.__cp.theme.getState().setTheme(t),
    process.env.THEME,
  )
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
await sleep(2500)

async function record(trigger, wantOpen) {
  await win.evaluate(() => {
    if (window.__fs) window.__fs.on = false
    const a = { on: true, rows: [] }
    window.__fs = a
    const tick = (t) => {
      if (!a.on) return
      const el = document.querySelector('[role="dialog"].cp-fullscreen-drawer')
      a.rows.push([t, el ? el.getBoundingClientRect().top : null])
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await trigger()
  await sleep(1500)
  const { rows, h } = await win.evaluate(() => {
    window.__fs.on = false
    return { rows: window.__fs.rows, h: window.innerHeight }
  })
  // Progress 0..1 (open: from the bottom up; close: from in place down).
  const prog = rows.map(([t, top]) => [
    t,
    top === null ? (wantOpen ? 0 : 1) : wantOpen ? 1 - top / h : top / h,
  ])
  const firstMove = prog.findIndex(([, p]) => p > 0.002)
  const done = prog.findIndex(([, p], i) => i > firstMove && p > 0.998)
  if (firstMove < 0) return null
  const moving = prog.slice(firstMove, done < 0 ? undefined : done + 1)
  const iv = moving.slice(1).map(([t], i) => t - moving[i][0])
  const steps = moving.slice(1).map(([, p], i) => p - moving[i][1])
  return {
    first: Math.round(moving[0][1] * 100),
    frames: moving.length,
    mean: iv.reduce((a, b) => a + b, 0) / Math.max(1, iv.length),
    max: Math.max(0, ...iv),
    bigStep: Math.round(Math.max(0, ...steps) * 100),
  }
}

const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const fsOpen = () =>
  win.evaluate(() => window.__cp.player.getState().fullscreen.isFullscreen)
for (const dir of ['open', 'close']) {
  const runs = []
  for (let i = 0; i < RUNS; i++) {
    if ((await fsOpen()) !== (dir === 'close')) {
      await win.evaluate(
        (o) => window.__cp.player.getState().fullscreen.setIsFullscreen(o),
        dir === 'close',
      )
      await sleep(1500)
    }
    const r = await record(
      dir === 'open'
        ? () => win.locator('[data-testid=track-fullscreen-button]').click()
        : () =>
            win.locator('[role=dialog] .electron-drag button').first().click(),
      dir === 'open',
    )
    if (r) runs.push(r)
    await sleep(600)
  }
  const out = {}
  for (const k of ['first', 'frames', 'mean', 'max', 'bigStep'])
    out[k] = Math.round(med(runs.map((r) => r[k])) * 10) / 10
  out.worstMax = Math.round(Math.max(...runs.map((r) => r.max)))
  console.log(
    `${(process.env.THEME || 'glass').padEnd(13)} ${dir.padEnd(5)}  first ${String(out.first).padStart(3)} %  frames ${String(out.frames).padStart(3)}  mean ${String(out.mean).padStart(5)} ms  max ${String(out.max).padStart(5)} ms (worst ${out.worstMax})  biggest step ${out.bigStep} %  (${runs.length} runs)`,
  )
}
await s.close()
