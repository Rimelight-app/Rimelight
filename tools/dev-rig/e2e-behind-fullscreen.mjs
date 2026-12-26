// The page may change behind the fullscreen player: the mouse's Back button,
// Ctrl+K, a link. Until the test builds of 0.8.0 that could end the window's
// whole process (docs/performance.md, "Styling the whole page"). Also: the
// keyboard stays with the player, whatever the page behind does, and the page
// is there again afterwards.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-behind-fullscreen.mjs
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const songs = (await api('search3', { query: 'Perf Song', songCount: 5 })).searchResult3.song
const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-behind'), fresh: true })
const { win } = s
let failed = 0
let gone = false
win.on('crash', () => {
  gone = true
})
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const hash = async (h, ms) => {
  await win.evaluate((v) => (window.location.hash = v), h)
  await sleep(ms)
}
const now = () =>
  win.evaluate(() => {
    const sheet = document.querySelector('.cp-fullscreen-drawer')
    const el = document.activeElement
    return {
      open: Boolean(sheet && !sheet.inert),
      focus: el === document.body ? 'nothing' : sheet?.contains(el) ? 'player' : `${el?.tagName} ${el?.getAttribute('aria-label') ?? ''}`,
      typed: document.querySelector('#main-scroll-area input')?.value ?? '',
      playing: window.__cp.player.getState().playerState.isPlaying,
      hidden: document.querySelector('[data-slot=shell]').getAttribute('aria-hidden'),
      seen: document.querySelector('[data-slot=shell]').checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }),
      hash: location.hash,
    }
  })
const open = async (ms) => {
  await win.mouse.move(1391, 850)
  await win.click('[data-testid=track-fullscreen-button]')
  await sleep(ms)
}
try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    window.__cp.player.getState().actions.setSongList(list, 0)
  }, songs)
  await sleep(1500)
  // Exactly the steps of the random walk that ended it, pages never seen yet.
  await open(400)
  await win.evaluate(() => history.back())
  await sleep(240)
  await hash('/library/albums', 3000)
  await win.evaluate(() => {
    const r = document.querySelector('[data-testid=player-like-button]').getBoundingClientRect()
    document.elementFromPoint(r.x + 5, r.y + 5)
  })
  await sleep(1300)
  await hash('/library/genres', 1200)
  check('the page changes behind the player: the window lives', !gone)
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(700)
    for (const [name, h] of [['Search', '/search'], ['Artists', '/library/artists'], ['Songs', '/library/songs'], ['Home', '/'], ['Genres', '/library/genres'], ['Albums', '/library/albums']]) {
      await hash(h, 900)
      if (gone) break
      const a = await now()
      check(`${theme}: ${name} behind the player: the keyboard stays with it`, a.open && (a.focus === 'player' || a.focus === 'nothing') && a.hidden === 'true' && !a.seen, `focus: ${a.focus}, page seen: ${a.seen}`)
    }
    await hash('/search', 900)
    const a = await now()
    await win.keyboard.press('Space')
    await sleep(400)
    const b = await now()
    check(`${theme}: Space pauses, it doesn't type into the page's search box`, a.playing !== b.playing && b.typed === '', `"${b.typed}"`)
    await win.keyboard.press('Space')
    let out = ''
    for (let i = 0; i < 40 && !out; i++) {
      await win.keyboard.press('Tab')
      const t = await now()
      if (t.focus !== 'player' && t.focus !== 'nothing') out = `${i + 1}: ${t.focus}`
    }
    check(`${theme}: 40 times Tab never leaves the player`, !out, out)
    await win.keyboard.press('Escape')
    await sleep(900)
    const c = await now()
    check(`${theme}: closed, the page is there again and can be used`, !c.open && c.seen && c.hidden === null, JSON.stringify(c))
    await win.click('#main-scroll-area input')
    await win.keyboard.type('perf')
    await sleep(300)
    check(`${theme}: its search box takes what is typed`, (await now()).typed === 'perf')
    await hash('/library/albums', 900)
    await open(1100)
  }
  await win.keyboard.press('Escape')
  await sleep(900)
  check('closed with nothing changed: the keyboard is back on the button', (await win.evaluate(() => document.activeElement?.dataset.testid)) === 'track-fullscreen-button', await win.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)))
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  ${gone ? "the window's process has ended" : 'stopped'}: ${String(e.stack).slice(0, 400)}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
