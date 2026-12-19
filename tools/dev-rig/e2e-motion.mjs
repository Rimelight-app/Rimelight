// Run with the generated Perf Colours albums and the existing desktop rig.
// Verifies final geometry and interruption behavior independently of frame rate.
import assert from 'node:assert/strict'
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const songs = (await api('search3', { query: 'Perf Song', songCount: 10 }))
  .searchResult3.song.filter((s) => s.artist === 'Perf Rig')
assert.ok(songs.length >= 2)
const session = await launch({
  userData: path.join(RIG, 'userdata-motion'),
  size: [1280, 800],
  fresh: true,
})
const { win } = session
const errors = []
win.on('pageerror', (e) => errors.push(e.message))
const click = (id) => win.getByTestId(id).click({ timeout: 5000 })
async function aligned(scope, selector) {
  await win.waitForFunction(([parent, selected]) => {
    const marker = document.querySelector(parent + ' .cp-selection')
    const item = document.querySelector(parent + ' ' + selected)
    if (!item || !marker || marker.getAnimations().length) return false
    const a = marker.getBoundingClientRect()
    const b = item.getBoundingClientRect()
    return a.width > 0 && ['top','left','width','height'].every(k => Math.abs(a[k] - b[k]) < 1.1)
  }, [scope, selector], {timeout: 5000})
}
try {
  await win.evaluate(list => window.__cp.player.getState().actions.setSongList(list, 0), songs)
  for (const theme of ['glass','liquid-glass']) {
    await win.evaluate(list => window.__cp.player.getState().actions.setSongList(list, 0), songs)
    await win.evaluate(t => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(500)
    for (const motion of ['no-preference', 'reduce']) {
      await win.emulateMedia({reducedMotion: motion})
      for (const hash of ['/library/albums','/','/library/albums']) {
        await win.evaluate(h => {location.hash = h}, hash)
        await sleep(90)
      }
      await aligned('nav','a[aria-current="page"]')
      if (motion === 'reduce') {
        const duration = await win.locator('nav .cp-selection').evaluate(el => getComputedStyle(el).transitionDuration)
        assert.ok(parseFloat(duration) < 0.001, duration)
      }
      await click('player-queue-button')
      await aligned('aside','button[aria-pressed="true"]')
      await click('side-panel-lyrics')
      await aligned('aside','button[aria-pressed="true"]')
      await click('player-lyrics-button')
      await win.waitForSelector('aside[aria-hidden=true]:not([data-lens])', {state:'attached',timeout:3000})
      console.log('PASS', theme, motion, 'rail, pill, close and lens cleanup')
    }
    await win.emulateMedia({ reducedMotion: 'no-preference' })
    await win.evaluate(() => window.__cp.player.getState().fullscreen.setIsFullscreen(true))
    for (const i of [0,1]) {
      if (i) await win.evaluate(list => window.__cp.player.getState().actions.setSongList(list, 1),songs)
      await win.waitForFunction(title => {
        const images = document.querySelectorAll('[data-testid="fullscreen-cover"] img')
        return images.length === 1 && images[0].alt.includes(title) && images[0].naturalWidth > 0 &&
          getComputedStyle(images[0]).opacity === '1' && !images[0].getAnimations().length
      },songs[i].title,{timeout:6000})
    }
    console.log('PASS',theme,'fullscreen cover replacement')
    await win.evaluate(() => window.__cp.player.getState().fullscreen.setIsFullscreen(false))
    await sleep(900)
  }
  assert.deepEqual(errors, [])
  console.log('PASS no page errors')
} finally {
  await session.close()
}
