// Use the same driver against both builds via RIMELIGHT_APP. Requires
// make_big_library.py. The optional target is the verified display rate.
import assert from 'node:assert/strict'
import path from 'node:path'
import { api, findAlbum, go, launch, RIG, sleep } from './lib.mjs'

const hz = Number(process.env.TARGET_HZ || 60)
assert.ok(Number.isFinite(hz) && hz > 0)
const songs = (
  await api('search3', { query: 'Perf Song', songCount: 10 })
).searchResult3.song.filter((s) => s.artist === 'Perf Rig')
assert.ok(songs.length)
const album = await findAlbum('Big Album')
const session = await launch({
  size: [1280, 800],
  userData: path.join(RIG, 'userdata-album-bench'),
  fresh: true,
})
try {
  const { win } = session
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    window.__cp.player.getState().actions.setSongList(list, 0)
    window.__cp.theme.getState().setTheme('liquid-glass')
  }, songs)
  await go(win, '/library/albums/' + album.id, 2400)
  for (const panel of ['closed', 'queue', 'lyrics']) {
    if (panel !== 'closed')
      await win.getByTestId('player-' + panel + '-button').click()
    await sleep(1400)
    const result = await win.evaluate(async (hz) => {
      const el = document.querySelector(
        '#main-scroll-area [data-radix-scroll-area-viewport]',
      )
      const iv = []
      let start
      let last
      let top = 0
      await new Promise((resolve) =>
        requestAnimationFrame(function tick(t) {
          start ??= t
          if (last != null) iv.push(t - last)
          last = t
          el.scrollTop = 1800 - Math.abs(1800 - (t - start) * 1.44)
          top = Math.max(top, el.scrollTop)
          if (t - start < 2500) requestAnimationFrame(tick)
          else resolve()
        }),
      )
      const late = iv.filter((x) => x > 1500 / hz).length
      iv.sort((a, b) => a - b)
      const percentile = (p) => iv[Math.ceil(iv.length * p) - 1]
      return {
        top,
        n: iv.length,
        p50: percentile(0.5),
        p95: percentile(0.95),
        p99: percentile(0.99),
        late,
        latePercent: (100 * late) / iv.length,
      }
    }, hz)
    assert.ok(result.top > 1400, 'album did not scroll through the test region')
    console.log(JSON.stringify({ panel, hz, ...result }))
  }
  assert.deepEqual(session.errors, [])
} finally {
  await session.close()
}
