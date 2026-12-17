// 0.7.1 (follow-up §13): start-up time, signed-in profile with a queue.
//   window  – launch → first window
//   ui      – launch → the player bar is on screen
//   ready   – launch → Albums open and the Queue panel answered a click
// "no code cache" = the profile's Code Cache deleted first (the closest to a
// cold start this rig can do: the OS file cache can't be dropped here);
// "warm" = started again right away. 5 runs each, medians.
// Usage (from tools/dev-rig):
//   RIMELIGHT_APP=/tmp/rl-x perf/xrun.sh node perf/startup.mjs
import fs from 'node:fs'
import path from 'node:path'
import { api, launch, RIG, sleep } from './lib.mjs'

const RUNS = Number(process.env.RUNS || 5)
const userData = path.join(RIG, 'userdata-startup')

// Once: sign in and leave a queue.
{
  const s = await launch({ userData, size: [1440, 900], fresh: true })
  await sleep(2000)
  await s.win
    .evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
    .catch(() => {})
  const songs = (
    await api('search3', {
      query: 'Perf Song',
      songCount: 10,
      albumCount: 0,
      artistCount: 0,
    })
  ).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
  await s.win.evaluate((l) => {
    window.__cp.player.getState().actions.setSongList(l, 1)
  }, songs)
  await sleep(2000)
  await s.close()
}

const once = async (dropCache) => {
  if (dropCache)
    fs.rmSync(path.join(userData, 'Code Cache'), {
      recursive: true,
      force: true,
    })
  const t0 = Date.now()
  const s = await launch({ userData, size: [1440, 900], login: false })
  const window = Date.now() - t0
  await s.win.waitForSelector('[data-testid="player-queue-button"]', {
    timeout: 30_000,
  })
  const ui = Date.now() - t0
  await s.win.evaluate(() => (window.location.hash = '/library/albums'))
  await s.win.waitForSelector('[data-testid="card-title"]', { timeout: 30_000 })
  await s.win.locator('[data-testid="player-queue-button"]').click()
  // The panel answered: the store has it open and a frame was drawn after.
  await s.win.waitForFunction(
    () => window.__cp.player.getState().playerState.queueState,
  )
  await s.win.evaluate(
    () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  )
  const ready = Date.now() - t0
  await s.close()
  await sleep(1000)
  return { window, ui, ready }
}
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const out = {}
for (const [name, drop] of [
  ['no code cache', true],
  ['warm', false],
]) {
  const runs = []
  for (let i = 0; i < RUNS; i++) runs.push(await once(drop))
  out[name] = {
    window: median(runs.map((r) => r.window)),
    ui: median(runs.map((r) => r.ui)),
    ready: median(runs.map((r) => r.ready)),
  }
  console.log(name.padEnd(14), JSON.stringify(out[name]))
}
if (process.argv[2])
  fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 2))
process.exit(0)
