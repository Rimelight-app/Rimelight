// Escape and the tooltips (0.8.0). For Radix an open tooltip is the topmost
// layer: until 0.7.5 Escape closed only that, and what was under it stayed.
// Now the tooltip goes and the key is for what is under it. And a tooltip that
// Escape took away shows again the next time the pointer comes.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-escape.mjs
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const songs = (await api('search3', { query: '', songCount: 5, albumCount: 0, artistCount: 0 })).searchResult3.song
const s = await launch({ size: [1880, 1000], userData: path.join(RIG, 'userdata-escape'), fresh: true })
const { win } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const tips = () => win.evaluate(() => [...document.querySelectorAll('[role=tooltip]')].map((e) => e.textContent.trim().slice(0, 40)))
const away = async () => {
  for (const x of [720, 730, 740]) {
    await win.mouse.move(x + 200, 60)
    await sleep(80)
  }
  await sleep(400)
}
const over = async (selector) => {
  const at = await win.evaluate((q) => {
    for (const e of document.querySelectorAll(q)) {
      const r = e.getBoundingClientRect()
      const [x, y] = [r.x + Math.min(r.width / 2, 30), r.y + r.height / 2]
      const top = document.elementFromPoint(x, y)
      if (r.width && top && (e.contains(top) || top.contains(e))) return [x, y]
    }
    return null
  }, selector)
  if (!at) throw new Error(`nothing to point at: ${selector}`)
  await win.mouse.move(at[0] - 2, at[1] - 1)
  await win.mouse.move(at[0], at[1], { steps: 3 })
  await sleep(1400)
}
try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    window.__cp.player.getState().actions.setSongList(list, 1)
    window.location.hash = '/library/songs'
  }, songs)
  await sleep(2000)
  for (const theme of ['glass', 'liquid-glass']) {
    await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
    await sleep(800)
    for (const [name, selector] of [
      ['a button of the player bar', '[data-testid=player-queue-button]'],
      ['a name in a list', '#main-scroll-area [data-row-index] [data-tip]'],
      ['the quality of a song in a list', '#main-scroll-area [data-row-index] [data-tip-of]'],
      ['the side rail', 'nav a, nav button'],
    ]) {
      await away()
      await over(selector)
      const a = await tips()
      await win.keyboard.press('Escape')
      await sleep(300)
      const b = await tips()
      await away()
      await over(selector)
      const c = await tips()
      check(`${theme}: ${name}: its tooltip shows, Escape takes it away, it shows again`, a.length === 1 && b.length === 0 && c.length === 1 && c[0] === a[0], JSON.stringify([a, b, c]))
      // Two times more: nothing is left over from before.
      await win.keyboard.press('Escape')
      await away()
      await over(selector)
      const d = await tips()
      await away()
      const e = await tips()
      check(`${theme}: ${name}: once more, and it goes with the pointer`, d.length === 1 && e.length === 0, JSON.stringify([d, e]))
    }
    await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(true))
    await sleep(900)
    await over('[role=dialog] main svg.lucide-info')
    const info = await tips()
    await win.keyboard.press('Escape')
    await sleep(700)
    const after = await win.evaluate(() => ({ open: Boolean(document.querySelector('[role=dialog][data-state=open]')), body: getComputedStyle(document.body).pointerEvents }))
    check(`${theme}: Settings with an info tooltip open: Escape closes Settings`, info.length === 1 && !after.open && after.body !== 'none' && (await tips()).length === 0, JSON.stringify([info, after]))
  }
  // With the keyboard: Tab opens a button's tooltip at once.
  await away()
  await win.evaluate(() => document.querySelector('[data-testid=player-queue-button]').blur())
  await win.evaluate(() => document.querySelector('[data-testid=player-lyrics-button], [data-testid=player-like-button]').focus())
  await win.keyboard.press('Tab')
  await sleep(300)
  const k = await tips()
  await win.keyboard.press('Escape')
  await sleep(200)
  const gone = await tips()
  await win.keyboard.press('Tab')
  await sleep(300)
  check('Tab: the next button has its tooltip after an Escape', k.length === 1 && gone.length === 0 && (await tips()).length === 1, JSON.stringify([k, gone, await tips()]))
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${String(e.stack).slice(0, 400)}`)
} finally {
  await s.close()
}
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
