// 0.7.1 (follow-up §8): the Lyrics/Queue panel always ends in the state of
// the last click, however its motion is interrupted – fast toggles, tab
// switches, a song change, a window resize or fullscreen while it slides.
// Both themes. After each case: the store, the panel's data-shown, its place
// on screen (in the window when open, out of it or invisible when closed)
// and the tab agree; no page errors.
// Usage (from tools/dev-rig):
//   RIMELIGHT_APP=/tmp/rl-x perf/xrun.sh node e2e-panel-interrupt.mjs
import assert from 'node:assert/strict'
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

let failed = 0
let passed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}: ${e.message.split('\n')[0]}`)
  }
}

const songs = (
  await api('search3', {
    query: 'Perf Song',
    songCount: 10,
    albumCount: 0,
    artistCount: 0,
  })
).searchResult3.song.filter((x) => x.artist === 'Perf Rig')

for (const theme of ['glass', 'liquid-glass']) {
  const s = await launch({
    userData: path.join(RIG, `userdata-panel-${theme}`),
    size: [1600, 900],
    fresh: true,
  })
  const { win } = s
  const errors = []
  win.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
  await sleep(2500)
  await win.evaluate(
    ({ list, theme }) => {
      window.__cp.theme.getState().setTheme(theme)
      const a = window.__cp.player.getState().actions
      a.setSongList(list, 0)
      a.setPlayingState(true)
    },
    { list: songs, theme },
  )
  await sleep(2000)
  const E = theme === 'glass' ? 'Glass' : 'LG'
  const click = (id) => win.locator(`[data-testid="${id}"]`).click()

  /** Where things are once the motion has settled. */
  const settled = async () => {
    await sleep(700)
    return win.evaluate(() => {
      const p = window.__cp.player.getState().playerState
      const aside = document.querySelector(
        'aside[data-shown], aside[aria-hidden]',
      )
      const r = aside?.getBoundingClientRect()
      const cs = aside ? getComputedStyle(aside) : null
      return {
        queue: p.queueState,
        lyrics: p.lyricsState,
        shown: aside?.dataset.shown === 'true',
        inside: r ? r.right <= innerWidth + 0.5 && r.left < innerWidth : false,
        visible: cs
          ? cs.visibility !== 'hidden' && Number(cs.opacity) > 0.99
          : false,
        gone: cs
          ? cs.visibility === 'hidden' ||
            Number(cs.opacity) < 0.01 ||
            (r && r.left >= innerWidth)
          : true,
        animating: aside ? aside.getAnimations().length : 0,
      }
    })
  }
  const expectOpen = (v, tab) => {
    assert.ok(v[tab], `${tab} not selected: ${JSON.stringify(v)}`)
    assert.ok(
      v.shown && v.inside && v.visible,
      `not open: ${JSON.stringify(v)}`,
    )
    assert.equal(v.animating, 0, 'still moving')
  }
  const expectClosed = (v) => {
    assert.ok(!v.queue && !v.lyrics, `store open: ${JSON.stringify(v)}`)
    assert.ok(!v.shown && v.gone, `not closed: ${JSON.stringify(v)}`)
  }

  await t(`${E}: 11 fast toggles end open, 12 end closed`, async () => {
    for (let i = 0; i < 11; i++) {
      await click('player-queue-button')
      await sleep(20 + ((i * 37) % 110))
    }
    expectOpen(await settled(), 'queue')
    await click('player-queue-button')
    expectClosed(await settled())
  })
  await t(`${E}: switching tab while it slides in`, async () => {
    await click('player-queue-button')
    await sleep(60)
    await click('side-panel-lyrics')
    expectOpen(await settled(), 'lyrics')
    await click('player-lyrics-button')
    expectClosed(await settled())
  })
  await t(`${E}: closing and opening again mid-slide`, async () => {
    await click('player-queue-button')
    await sleep(120)
    await click('player-queue-button')
    await sleep(90)
    await click('player-queue-button')
    expectOpen(await settled(), 'queue')
  })
  await t(`${E}: a song change while it slides out and in`, async () => {
    await click('player-queue-button')
    await sleep(50)
    await click('player-button-next')
    expectClosed(await settled())
    await click('player-queue-button')
    await sleep(50)
    await click('player-button-next')
    expectOpen(await settled(), 'queue')
  })
  await t(`${E}: the window resized while it slides`, async () => {
    await click('player-queue-button')
    await sleep(40)
    await s.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(1200, 800),
    )
    expectClosed(await settled())
    await click('player-queue-button')
    await sleep(40)
    await s.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setSize(1600, 900),
    )
    expectOpen(await settled(), 'queue')
  })
  await t(`${E}: fullscreen opened and closed while it slides`, async () => {
    await click('player-queue-button')
    await sleep(60)
    await win.evaluate(() =>
      window.__cp.player.getState().fullscreen.setIsFullscreen(true),
    )
    await sleep(800)
    await win.evaluate(() =>
      window.__cp.player.getState().fullscreen.setIsFullscreen(false),
    )
    // Whatever fullscreen did to it, panel and store agree.
    const v = await settled()
    if (v.queue) expectOpen(v, 'queue')
    else expectClosed(v)
    if (v.queue) {
      await click('player-queue-button')
      expectClosed(await settled())
    }
    await click('player-lyrics-button')
    expectOpen(await settled(), 'lyrics')
  })
  await t(`${E}: no page errors`, async () => {
    assert.deepEqual(errors, [])
  })
  await s.close()
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
