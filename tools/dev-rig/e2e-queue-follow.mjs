// The queue stays where somebody is reading when the song changes (0.8.3), in
// the side panel and in the fullscreen player, with real wheel events:
//   - the playing song in view, and nobody scrolling: the new one goes to the
//     top, as ever;
//   - scrolled away, scrolled just now, a row dragged or its menu open:
//     nothing moves, and "Back to playing" is there while the song is out of
//     sight; a click on it, or Enter, goes back and it follows again;
//   - a song clicked in the queue, another queue, and a closed panel: follow.
// Usage (from tools/dev-rig, small library):
//   perf/xrun.sh node e2e-queue-follow.mjs [shots dir]     THEME
import fs from 'node:fs'
import path from 'node:path'
import { FULLSCREEN } from './lib/open-fullscreen.mjs'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const shots = process.argv[2]
if (shots) fs.mkdirSync(shots, { recursive: true })
const ROW = 64
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const found = (await api('search3', { query: '', songCount: 200 })).searchResult3.song.filter((x) => x.duration > 5)
// Long enough to get lost in; the same songs again are entries of their own.
const songs = [...found, ...found, ...found].slice(0, 90)

const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-queue-follow'), fresh: true })
const { win } = s
await win.evaluate((theme) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  if (theme) window.__cp.theme.getState().setTheme(theme)
}, process.env.THEME)
const actions = (name, ...args) => win.evaluate(([n, a]) => {
  window.__cp.player.getState().actions[n](...a)
}, [name, args])
const queue = async (index, list = songs) => {
  await actions('setSongList', list, index)
  await actions('setPlayingState', false)
  await sleep(500)
}
const next = () => actions('playNextSong')
const look = () =>
  win.evaluate((row) => {
    const list = [...document.querySelectorAll('[role=list]')].find((x) => x.querySelector('[data-row-index]') && x.closest('[data-radix-scroll-area-viewport]') && !x.closest('[inert]') && !x.closest('[aria-hidden=true]'))
    const el = list?.closest('[data-radix-scroll-area-viewport]')
    if (!el) return null
    const b = el.getBoundingClientRect()
    const index = window.__cp.player.getState().songlist.currentSongIndex
    const back = document.querySelector('[data-testid=queue-back]')
    const drawn = [...list.querySelectorAll('[data-row-index]')].filter((r) => {
      const q = r.getBoundingClientRect()
      return q.bottom > b.top + 1 && q.top < b.bottom - 1
    }).length
    return { top: el.scrollTop, most: el.scrollHeight - el.clientHeight, height: el.clientHeight, index, at: index * row, back: Boolean(back), full: drawn >= Math.floor(el.clientHeight / row), x: b.x + b.width / 2, y: b.y + b.height / 2, focus: document.activeElement?.closest('[data-row-index]')?.dataset.rowIndex }
  }, ROW)
const atTop = (x) => Math.abs(x.top - Math.min(x.at, x.most)) < 1
const wheel = async (px) => {
  const x = await look()
  await win.mouse.move(x.x, x.y)
  for (let left = Math.abs(px); left > 0; left -= 100) {
    await win.mouse.wheel(0, Math.sign(px) * Math.min(100, left))
    await sleep(25)
  }
  await sleep(500)
}
/** Quiet for so long that nobody is looking around any more. */
const quiet = () => sleep(2600)
const back = win.locator('[data-testid=queue-back]')

try {
  for (const where of ['panel', 'fullscreen']) {
    const n = (t) => `${where}: ${t}`
    await queue(5)
    if (where === 'panel') await win.locator('[data-testid=player-queue-button]').click()
    else {
      await actions('closeDrawer')
      await win.evaluate((b) => document.querySelector(b).click(), FULLSCREEN)
      await sleep(1500)
      if (!(await look()))
        await win.evaluate(() => document.querySelector('[data-testid=fs-queue-toggle]')?.click())
    }
    await sleep(1200)
    let x = await look()
    check(n('opens at the playing song, no button'), x && atTop(x) && !x.back, JSON.stringify(x))

    await next()
    await sleep(400)
    x = await look()
    check(n('the next song goes to the top'), atTop(x) && x.index === 6 && !x.back, `${x.top} of ${x.at}`)

    // Looking around near it.
    await wheel(-130)
    let from = await look()
    await next()
    await sleep(400)
    x = await look()
    check(n('scrolled just now: a new song moves nothing'), x.top === from.top && !x.back, `${from.top} → ${x.top}`)
    await quiet()
    await next()
    await sleep(400)
    x = await look()
    check(n('quiet, with the song in view: it follows again'), atTop(x), `${x.top} of ${x.at}`)

    // Far away.
    await wheel(1900)
    from = await look()
    check(n('scrolled away: "Back to playing" is there'), from.back && from.top - from.at > 1500)
    await quiet()
    for (let i = 0; i < 3; i++) {
      await next()
      await sleep(300)
    }
    x = await look()
    check(n('three new songs later the list has not moved'), x.top === from.top && x.back && x.full && x.index === from.index + 3, `${from.top} → ${x.top}`)
    if (shots) await win.screenshot({ path: path.join(shots, `${where}.png`) })
    if (where === 'panel') {
      // Beside the queue's buttons; the field for a name takes its place.
      await win.getByRole('button', { name: 'Save queue as playlist' }).click()
      await sleep(200)
      const beside = await back.isVisible()
      await win.locator('aside form').getByRole('button', { name: 'Cancel' }).click()
      await sleep(200)
      check(n('it makes room for the name of a new playlist'), !beside && (await back.isVisible()))
    }
    await back.click()
    await sleep(900)
    x = await look()
    check(n('a click on it: back at the song, the button is gone'), atTop(x) && !x.back && x.full, `${x.top} of ${x.at}`)
    await next()
    await sleep(400)
    x = await look()
    check(n('and it follows again'), atTop(x), `${x.top} of ${x.at}`)

    // Caught on the way back: the list stops there, the button is there again.
    // (The mouse stays over the list.)
    await wheel(2600)
    await back.evaluate((b) => b.click())
    await sleep(120)
    await win.mouse.wheel(0, 100)
    await sleep(120)
    await win.mouse.wheel(0, 2500)
    await sleep(600)
    x = await look()
    check(n('turned round on the way back: the button is there again'), x.back && x.top > x.at + 700, `${x.top}, song at ${x.at}`)
    await back.click()
    await sleep(900)

    // The keyboard, from above it.
    await wheel(-1500)
    x = await look()
    check(n('also when the song is further down'), x.back)
    await back.focus()
    await win.keyboard.press('Enter')
    await sleep(900)
    x = await look()
    check(n('Enter on it: the keyboard goes to the song, too'), atTop(x) && Number(x.focus) === x.index, `on row ${x.focus}, song ${x.index}`)
    await win.evaluate(() => document.activeElement.blur())

    // A song clicked in the list.
    await wheel(1200)
    x = await look()
    const row = Math.ceil(x.top / ROW) + 3
    await win.mouse.click(x.x - 60, x.y - x.height / 2 + row * ROW - x.top + 20)
    await sleep(500)
    await actions('setPlayingState', false)
    x = await look()
    check(n('a song clicked in the queue goes to the top'), x.index === row && atTop(x) && !x.back, `row ${row}, song ${x.index}, ${x.top} of ${x.at}`)
    await quiet()

    // A row's menu, then a drag.
    x = await look()
    await win.mouse.click(x.x - 60, x.y - x.height / 2 + 5 * ROW + 20, { button: 'right' })
    await sleep(350)
    await next()
    await sleep(350)
    from = x
    x = await look()
    const menu = await win.getByRole('menu').count()
    check(n('a row\'s menu is open: the list stays under it'), menu === 1 && (!x || x.top === from.top), `${from.top} → ${x?.top}`)
    await win.keyboard.press('Escape')
    await sleep(400)
    await next()
    await sleep(400)
    x = await look()
    check(n('menu closed: follows again'), atTop(x), `${x.top} of ${x.at}`)
    await win.mouse.move(x.x - 60, x.y - x.height / 2 + 4 * ROW + 20)
    await win.mouse.down()
    await win.mouse.move(x.x - 60, x.y - x.height / 2 + 5 * ROW + 30, { steps: 8 })
    from = await look()
    await next()
    await sleep(400)
    x = await look()
    const held = await win.locator('[data-dragging]').count()
    check(n('a row is dragged: nothing moves under it'), held > 0 && x.top === from.top && !x.back, `${from.top} → ${x.top}, held ${held}`)
    await win.mouse.up()
    await sleep(500)

    // Other songs: there is no place to keep.
    await wheel(1500)
    await queue(40, [...songs].reverse())
    x = await look()
    check(n('another queue: at its song'), x.index === 40 && atTop(x) && !x.back, `${x.top} of ${x.at}`)

    // The same queue in another order: the song's place is another one.
    await actions('toggleShuffle')
    await sleep(500)
    x = await look()
    const seen = x.at + ROW / 2 >= x.top && x.at + ROW / 2 <= x.top + x.height
    check(n('shuffled: the button is there exactly when the song is out of sight'), x.back === !seen, `song at ${x.at}, list at ${x.top}`)
    await actions('toggleShuffle')
    await sleep(400)

    if (where === 'panel') {
      await queue(5)
      await wheel(2000)
      await win.locator('[data-testid=player-queue-button]').click()
      await sleep(700)
      await next()
      await sleep(300)
      await win.locator('[data-testid=player-queue-button]').click()
      await sleep(900)
      x = await look()
      check(n('a new song while it was closed: opens at the song'), atTop(x) && !x.back, `${x.top} of ${x.at}`)
    }
  }
  // Less motion: there at once.
  await win.emulateMedia({ reducedMotion: 'reduce' })
  await queue(5)
  await wheel(2500)
  await win.evaluate(() => document.querySelector('[data-testid=queue-back]').click())
  await win.evaluate(() => new Promise((r) => requestAnimationFrame(r)))
  const x = await look()
  check('reduced motion: "Back to playing" is there at once', atTop(x), `${x.top} of ${x.at}`)
  check('no page errors', s.errors.length === 0, s.errors.join(' | '))
} catch (e) {
  check('ran to the end', false, String(e.stack ?? e).slice(0, 500))
  if (shots) await win.screenshot({ path: path.join(shots, 'failed.png') }).catch(() => {})
}
await s.close()
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
