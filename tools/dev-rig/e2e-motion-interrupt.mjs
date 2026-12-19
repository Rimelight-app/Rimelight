// Run with make_big_library.py, using only the private rig profile.
// Delay server responses to exercise feedback and reordered queues.
import assert from 'node:assert/strict'
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const songs = (
  await api('search3', { query: 'Perf Song', songCount: 10 })
).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
assert.ok(songs.length >= 4)
const s = await launch({
  size: [1280, 800],
  userData: path.join(RIG, 'userdata-interrupt'),
  fresh: true,
})
const { win } = s
const wait = (fn, arg) => win.waitForFunction(fn, arg, { timeout: 10000 })
const load = (index) =>
  win.evaluate(
    ({ songs, index }) => {
      window.__cp.player.getState().actions.setSongList(songs, index)
    },
    { songs, index },
  )
try {
  await win.evaluate(() =>
    window.__cp.app.getState().update.setOpenDialog(false),
  )
  await load(0)
  await sleep(900)
  const heart = win.getByTestId('player-like-button')
  const stars = win.locator(
    '.cp-player-bar [data-testid="star-rating"] [role=radio]',
  )
  await win.evaluate(() => {
    window.pops = 0
    document.addEventListener('animationstart', (e) => {
      if (e.animationName === 'cp-pop') window.pops++
    })
  })
  let ok = false
  let release
  const held = new Promise((resolve) => {
    release = resolve
  })
  let block = false
  await win.route(/\/rest\/(unstar|star|setRating)\?/, async (route) => {
    if (block) await held
    await route.fulfill({
      json: { 'subsonic-response': { status: ok ? 'ok' : 'failed' } },
    })
  })
  await heart.click()
  await stars.nth(3).click()
  await sleep(500)
  assert.equal(await win.evaluate(() => window.pops), 0)
  ok = true
  await stars.nth(3).click()
  await wait(() => window.pops > 0)
  await sleep(500)
  await win.evaluate(() => {
    window.pops = 0
  })
  block = true
  const request = win.waitForRequest(/\/rest\/star\?/, { timeout: 5000 })
  await heart.click()
  await request
  await win.evaluate(
    (list) => window.__cp.player.getState().actions.setSongList(list, 0),
    songs.slice(1),
  )
  release()
  await sleep(600)
  assert.equal(await win.evaluate(() => window.pops), 0)
  assert.deepEqual(
    await win.evaluate(() =>
      window.__cp.player.getState().songlist.currentList.map((item) => item.id),
    ),
    songs.slice(1).map((item) => item.id),
  )
  await heart.click()
  await wait(() => window.pops > 0)
  console.log(
    'PASS failed saves stay quiet, successful clicks animate, delayed favorite keeps new queue',
  )
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(700)
    const links = win.locator('nav a')
    for (const i of [1, 2, 4, 0]) {
      await links.nth(i).focus()
      await win.keyboard.press('Enter')
      await wait(
        (index) =>
          document
            .querySelectorAll('nav a')
            [index]?.matches('[aria-current=page]'),
        i,
      )
      await sleep(70)
    }
    await win.evaluate(() => history.back())
    await wait(() => location.hash.includes('/stats'))
    await win.evaluate(() => history.forward())
    await wait(() =>
      document.querySelector('nav a')?.matches('[aria-current=page]'),
    )
    await win.emulateMedia({ reducedMotion: 'reduce' })
    await wait(
      () => !document.querySelector('nav .cp-selection').getAnimations().length,
    )
    assert.ok(
      await win.evaluate(
        () =>
          Math.abs(
            document.querySelector('nav .cp-selection').getBoundingClientRect()
              .top -
              document.querySelector('nav a').getBoundingClientRect().top,
          ) < 1,
      ),
    )
    await win.emulateMedia({ reducedMotion: 'no-preference' })
    console.log('PASS', theme, 'keyboard, history and interrupted navigation')
    await load(0)
    await win.evaluate(() =>
      window.__cp.player.getState().fullscreen.setIsFullscreen(true),
    )
    await wait(
      () =>
        document.querySelector('[data-testid=fullscreen-cover] img')
          ?.naturalWidth > 0,
    )
    await sleep(700)
    for (const i of [1, 2, 3, 1]) {
      await load(i)
      await sleep(60)
      assert.ok(
        await win.evaluate(() =>
          [
            ...document.querySelectorAll('[data-testid=fullscreen-cover] img'),
          ].some((img) => img.naturalWidth > 0),
        ),
      )
    }
    await wait((title) => {
      const images = document.querySelectorAll(
        '[data-testid=fullscreen-cover] img',
      )
      return (
        images.length === 1 &&
        images[0].alt.includes(title) &&
        images[0].naturalWidth > 0
      )
    }, songs[1].title)
    await win.emulateMedia({ reducedMotion: 'reduce' })
    await sleep(250)
    await win.evaluate(() => {
      window.draws = 0
      const draw = CanvasRenderingContext2D.prototype.drawImage
      CanvasRenderingContext2D.prototype.drawImage = function (...args) {
        if (this.canvas.width === 192) window.draws++
        return draw.apply(this, args)
      }
    })
    await sleep(500)
    assert.equal(await win.evaluate(() => window.draws), 0)
    await win.emulateMedia({ reducedMotion: 'no-preference' })
    await wait(() => window.draws > 0)
    await win.keyboard.press('Escape')
    await wait(() => !document.querySelector('.cp-fullscreen-drawer'))
    console.log(
      'PASS',
      theme,
      'rapid covers, live motion preference and Escape',
    )
  }
  assert.deepEqual(s.errors, [])
} finally {
  await s.close()
}
