// Run against make_big_library.py with a built desktop and the test server.
// Check real wheel input, virtual rows and the live/settled lens boundary.
import assert from 'node:assert/strict'
import path from 'node:path'
import { api, findAlbum, go, launch, RIG, sleep } from './perf/lib.mjs'

const album = await findAlbum('Big Album')
const songs = (await api('getAlbum', { id: album.id })).album.song
const session = await launch({
  userData: path.join(RIG, 'userdata-album-panel'),
  size: [1280, 800],
  fresh: true,
})
const { win } = session
const viewport = '#main-scroll-area [data-radix-scroll-area-viewport]'
const wait = (fn, arg) => win.waitForFunction(fn, arg, { timeout: 8000 })
const click = (id) => win.getByTestId(id).click({ timeout: 5000 })
try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    window.__cp.player.getState().actions.setSongList(list, 0)
    window.__cp.theme.getState().setTheme('liquid-glass')
  }, songs)
  await go(win, '/library/albums/' + album.id, 1800)
  for (const panel of ['closed', 'queue', 'lyrics']) {
    if (panel !== 'closed') {
      await click(
        panel === 'queue' ? 'player-queue-button' : 'side-panel-lyrics',
      )
      await wait(() => {
        const sample = document.querySelector(
          'aside[data-settled] .lg-sample > .lg-sample-view',
        )
        return (
          sample?.offsetWidth &&
          getComputedStyle(sample).filter.includes('lg-lens')
        )
      })
    }
    await win.mouse.move(400, 450)
    await win.mouse.wheel(0, 1350)
    await wait((sel) => document.querySelector(sel).scrollTop > 1000, viewport)
    await sleep(350)
    const rows = await win.locator('[data-test-id="table-row"]').count()
    assert.ok(rows > 0 && rows < songs.length)
    await win.mouse.wheel(0, -1500)
    await wait((sel) => document.querySelector(sel).scrollTop === 0, viewport)
    console.log('PASS album wheel down and up', panel)
    if (panel === 'queue') {
      const queue = 'aside [data-radix-scroll-area-viewport]'
      await win.mouse.move(1080, 460)
      await win.mouse.wheel(0, 900)
      await wait((sel) => document.querySelector(sel).scrollTop > 500, queue)
      assert.equal(
        await win
          .locator(viewport)
          .first()
          .evaluate((el) => el.scrollTop),
        0,
      )
      console.log('PASS queue scroll independent of album')
    }
  }
  await win.evaluate(() =>
    window.__cp.effects.getState().setReduceEffects(true),
  )
  await wait(() => !document.querySelector('[data-lens]'))
  await win.evaluate(() =>
    window.__cp.effects.getState().setReduceEffects(false),
  )
  await wait(() => document.querySelector('aside[data-settled][data-lens]'))
  await click('player-lyrics-button')
  await wait(() =>
    document.querySelector('aside[aria-hidden=true]:not([data-lens])'),
  )
  const short = await findAlbum('Fault Test')
  await go(win, '/library/albums/' + short.id, 1500)
  assert.equal(await win.locator('[data-test-id="table-row"]').count(), 5)
  console.log('PASS short album tracks')
  const colors = (
    await api('search3', { query: 'Perf Song', songCount: 10 })
  ).searchResult3.song.filter((song) => song.artist === 'Perf Rig')
  const background = () =>
    win.evaluate(() =>
      // On the elements that show it, since 0.8.0 (liquid/backdrop.tsx).
      getComputedStyle(
        document.querySelector('.lg-sample-view'),
      ).getPropertyValue('--lg-bg-cover'),
    )
  for (const [i, backdrop] of ['off', 'dim'].entries()) {
    await win.evaluate(
      ({ backdrop, colors, i }) => {
        window.__cp.settings.getState().set({ backdrop })
        window.__cp.player.getState().actions.setSongList(colors, i)
      },
      { backdrop, colors, i },
    )
    await sleep(1600)
    assert.equal(await background(), '')
    await win.evaluate(
      (mode) => window.__cp.settings.getState().set({ backdrop: mode }),
      i ? 'vivid' : 'normal',
    )
    await wait(() =>
      getComputedStyle(document.querySelector('.lg-sample-view'))
        .getPropertyValue('--lg-bg-cover')
        .includes('data:image'),
    )
    await wait(() => !document.documentElement.hasAttribute('data-lg-fading'))
    console.log('PASS cover restoration from', backdrop)
  }
  assert.deepEqual(session.errors, [])
  console.log('PASS reduced effects, lens restoration and cleanup')
} finally {
  await session.close()
}
