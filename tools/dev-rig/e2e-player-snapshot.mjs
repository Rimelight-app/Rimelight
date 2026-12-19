// Confirm progress-only changes skip serialization without losing seeks or
// durable settings. Run with the isolated Navidrome fixture and a built app.
import assert from 'node:assert/strict'
import path from 'node:path'
import { launch, RIG } from './perf/lib.mjs'

const s = await launch({
  size: [1280, 800],
  userData: path.join(RIG, 'userdata-snapshot'),
  fresh: true,
})
try {
  const result = await s.win.evaluate(() => {
    const { actions } = window.__cp.player.getState()
    const persisted = () =>
      JSON.parse(localStorage.getItem('player_store')).state
    actions.setProgress(0)
    actions.setVolume(35)
    const stringify = JSON.stringify
    let writes = 0
    JSON.stringify = function (value, ...args) {
      if (value?.state?.playerProgress) writes++
      return stringify(value, ...args)
    }
    try {
      // The first second also records that Now Playing has been sent.
      actions.setProgress(1)
      const startup = writes
      for (let i = 2; i <= 301; i++) actions.setProgress(i)
      const ticks = writes - startup
      actions.setVolume(42)
      const volume = persisted().playerState.volume
      actions.setProgress(440)
      const seek = persisted().playerProgress.progress
      return { startup, ticks, volume, seek, writes }
    } finally {
      JSON.stringify = stringify
    }
  })
  assert.equal(result.ticks, 0)
  assert.equal(result.volume, 42)
  assert.equal(result.seek, 440)
  assert.equal(result.writes - result.startup, 2)
  console.log('PASS', result)
} finally {
  await s.close()
}
