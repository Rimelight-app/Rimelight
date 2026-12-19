// Interrupt the actual transform transition at known fractions of its
// timeline. Wall-clock sleeps would hit different frames on slower machines.
import assert from 'node:assert/strict'
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const songs = (
  await api('search3', { query: 'Perf Song', songCount: 10 })
).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
assert.ok(songs.length)
const session = await launch({
  size: [1280, 800],
  userData: path.join(RIG, 'userdata-reversals'),
  fresh: true,
})
const { win } = session
try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    window.__cp.player.getState().actions.setSongList(list, 0)
  }, songs)
  const button = win.getByTestId('player-queue-button')
  const settled = async (open) =>
    win.waitForFunction(
      (expected) => {
        const panel = document.querySelector('aside[aria-hidden]')
        if (!panel || panel.getAnimations().length) return false
        return expected
          ? panel.hasAttribute('data-shown') &&
              panel.getBoundingClientRect().right <= innerWidth
          : panel.inert &&
              !panel.hasAttribute('data-lens') &&
              !panel.querySelector(
                '[data-testid=side-panel-queue][aria-pressed=true]',
              )
      },
      open,
      { timeout: 6000 },
    )
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(600)
    const rect = await button.boundingBox()
    assert.ok(rect)
    await win.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
    await win.mouse.down()
    await win.mouse.move(400, 300)
    await win.mouse.up()
    await settled(false)
    for (const fraction of [0.25, 0.5, 0.8]) {
      await win.evaluate(async (f) => {
        const button = document.querySelector(
          '[data-testid=player-queue-button]',
        )
        button.click()
        for (let i = 0; i < 60; i++) {
          await new Promise((resolve) => requestAnimationFrame(resolve))
          const slide = document
            .querySelector('aside[aria-hidden]')
            .getAnimations()
            .find((a) => a.transitionProperty === 'transform')
          if (!slide) continue
          slide.currentTime = Number(slide.effect.getTiming().duration) * f
          button.click()
          return
        }
        throw new Error('Missing opening transition')
      }, fraction)
      await sleep(400)
      await settled(false)
      console.log('PASS', theme, 'reverse at', fraction)
    }
    await button.click()
    await settled(true)
    await win.evaluate(() =>
      window.__cp.effects.getState().setReduceEffects(true),
    )
    await button.click()
    await settled(false)
    await win.evaluate(() =>
      window.__cp.effects.getState().setReduceEffects(false),
    )
    console.log('PASS', theme, 'outside release and effects switch')
  }
  assert.deepEqual(session.errors, [])
} finally {
  await session.close()
}
