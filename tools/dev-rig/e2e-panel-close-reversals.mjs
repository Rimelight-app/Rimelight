// 0.7.4 (SB-02): reversing the right-hand panel while it closes.
// Interrupts the actual closing transform transition at 25/50/80 % of its
// timeline (seeking currentTime, so slower machines hit the same frame), then
// reopens and counts animation frames until the panel is moving back in
// (data-shown set). The panel's content and lens still exist during the exit,
// so the reopen needs no preparation: the slide must reverse in the frame of
// the click (0 frames). 0.7.3 waited two frames, as for a cold open.
// A frame counts when its rAF callbacks run and the panel isn't reversing yet.
// Also: an opposite-tab reopen during the exit, a close during preparation,
// and 8 alternating clicks 50–100 ms apart, each ending in the last intent.
// Both themes. Usage (from tools/dev-rig):
//   RIMELIGHT_APP=<app dir> perf/xrun.sh node e2e-panel-close-reversals.mjs
// REPORT_ONLY=1 prints the frame counts without failing on them (baseline).
import assert from 'node:assert/strict'
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
const songs = (
  await api('search3', { query: 'Perf Song', songCount: 10 })
).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
assert.ok(songs.length)
const session = await launch({
  size: [1280, 800],
  userData: path.join(RIG, 'userdata-close-reversals'),
  fresh: true,
})
const { win } = session
let failed = 0
const results = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failed++
}
try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    window.__cp.player.getState().actions.setSongList(list, 0)
  }, songs)
  const settled = async (expected, tab = 'queue') =>
    win.waitForFunction(
      ([want, tabId]) => {
        const panel = document.querySelector('aside[aria-hidden]')
        if (!panel || panel.getAnimations().length) return false
        return want
          ? panel.hasAttribute('data-shown') &&
              !panel.inert &&
              panel.getBoundingClientRect().right <= innerWidth &&
              Boolean(
                panel.querySelector(
                  `[data-testid=side-panel-${tabId}][aria-pressed=true]`,
                ),
              )
          : panel.inert &&
              !panel.hasAttribute('data-shown') &&
              !panel.hasAttribute('data-lens') &&
              !panel.querySelector('[aria-pressed=true]')
      },
      [expected, tab],
      { timeout: 6000 },
    )
  const storeState = () =>
    win.evaluate(() => {
      const s = window.__cp.player.getState().playerState
      return {
        drawer: s.mainDrawerState,
        queue: s.queueState,
        lyrics: s.lyricsState,
      }
    })

  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(600)
    await win.evaluate(() =>
      document.querySelector('[data-testid=player-queue-button]').click(),
    )
    await settled(true)

    for (const fraction of [0.25, 0.5, 0.8]) {
      // Close, seek the closing slide to the fraction, reopen with the same
      // button, then count frames until the panel is sliding back in.
      const frames = await win.evaluate(async (f) => {
        const raf = () => new Promise((r) => requestAnimationFrame(r))
        const button = document.querySelector(
          '[data-testid=player-queue-button]',
        )
        const panel = document.querySelector('aside[aria-hidden]')
        button.click()
        let slide
        for (let i = 0; i < 60 && !slide; i++) {
          await raf()
          slide = panel
            .getAnimations()
            .find((a) => a.transitionProperty === 'transform')
        }
        if (!slide) throw new Error('Missing closing transition')
        slide.currentTime = Number(slide.effect.getTiming().duration) * f
        button.click()
        // Frames whose rendering starts before the reversal: checked at the
        // start of each frame (React commits the click in a microtask).
        for (let n = 0; n < 30; n++) {
          await raf()
          if (panel.hasAttribute('data-shown')) return n
        }
        return 99
      }, fraction)
      await settled(true)
      results.push({ theme, case: `close→reopen at ${fraction}`, frames })
      if (reportOnly) console.log(`INFO  ${theme} reopen at ${fraction}: ${frames} frames`)
      else
        check(
          `${theme} reopen during close at ${fraction}`,
          frames === 0,
          `${frames} frames to reverse`,
        )
    }

    // Opposite tab during the exit: the shell keeps going, lyrics mount.
    await win.evaluate(async () => {
      const raf = () => new Promise((r) => requestAnimationFrame(r))
      document.querySelector('[data-testid=player-queue-button]').click()
      await raf()
      await raf()
      document.querySelector('[data-testid=player-lyrics-button]').click()
    })
    await settled(true, 'lyrics')
    let st = await storeState()
    check(
      `${theme} opposite tab during close ends on lyrics`,
      st.drawer && st.lyrics && !st.queue,
    )

    // Close, then open and close again before preparation finishes.
    await win.evaluate(() =>
      document.querySelector('[data-testid=player-lyrics-button]').click(),
    )
    await settled(false)
    await win.evaluate(() => {
      const b = document.querySelector('[data-testid=player-queue-button]')
      b.click()
      b.click()
    })
    await sleep(400)
    await settled(false)
    st = await storeState()
    check(`${theme} close during preparation stays closed`, !st.drawer)

    // 8 alternating clicks 50–100 ms apart: ends in the last intent (open).
    for (let i = 0; i < 8; i++) {
      await win.evaluate(() =>
        document.querySelector('[data-testid=player-queue-button]').click(),
      )
      await sleep(50 + ((i * 17) % 51))
    }
    await settled(false)
    st = await storeState()
    check(`${theme} 8 alternating clicks end closed`, !st.drawer)
    await win.evaluate(() =>
      document.querySelector('[data-testid=player-queue-button]').click(),
    )
    await settled(true)
    await win.evaluate(() =>
      document.querySelector('[data-testid=player-queue-button]').click(),
    )
    await settled(false)
  }
  check('no page errors', session.errors.length === 0, session.errors.join('; '))
  console.log(JSON.stringify({ results }))
} finally {
  await session.close()
}
process.exit(failed ? 1 : 0)
