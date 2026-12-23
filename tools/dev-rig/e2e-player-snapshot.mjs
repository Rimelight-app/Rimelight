// Confirm progress-only changes skip serialization without losing seeks or
// durable settings. Since 0.8.0 a change is written right after the task that
// made it (several changes are one write), so it is read 30 ms later; the page
// going away writes at once. Run with the isolated Navidrome fixture and a built app.
import assert from 'node:assert/strict'
import path from 'node:path'
import { launch, RIG } from './perf/lib.mjs'

const s = await launch({
  size: [1280, 800],
  userData: path.join(RIG, 'userdata-snapshot'),
  fresh: true,
})
try {
  const result = await s.win.evaluate(async () => {
    const { actions } = window.__cp.player.getState()
    const persisted = () =>
      JSON.parse(localStorage.getItem('player_store')).state
    const written = () => new Promise((r) => setTimeout(r, 30))
    actions.setProgress(0)
    actions.setVolume(35)
    await written()
    const stringify = JSON.stringify
    let writes = 0
    JSON.stringify = function (value, ...args) {
      if (value?.state?.playerProgress) writes++
      return stringify(value, ...args)
    }
    try {
      // The first second also records that Now Playing has been sent.
      actions.setProgress(1)
      await written()
      const startup = writes
      for (let i = 2; i <= 301; i++) actions.setProgress(i)
      await written()
      const ticks = writes - startup
      actions.setVolume(42)
      await written()
      const volume = persisted().playerState.volume
      actions.setProgress(440)
      await written()
      const seek = persisted().playerProgress.progress
      const total = writes
      // The window goes away in the same moment: nothing is lost.
      actions.setVolume(17)
      actions.setProgress(450)
      window.dispatchEvent(new Event('pagehide'))
      const last = [persisted().playerState.volume, persisted().playerProgress.progress]
      return { startup, ticks, volume, seek, writes: total, last }
    } finally {
      JSON.stringify = stringify
    }
  })
  assert.equal(result.ticks, 0)
  assert.equal(result.volume, 42)
  assert.equal(result.seek, 440)
  assert.equal(result.writes - result.startup, 2)
  assert.deepEqual(result.last, [17, 450])
  console.log('PASS', result)
} finally {
  await s.close()
}
