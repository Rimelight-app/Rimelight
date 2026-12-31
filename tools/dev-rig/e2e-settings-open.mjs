// Settings opens (0.8.3): the window first, its page a moment later, and the
// options of a drop-down only when somebody comes to it. What must be as ever:
//   - the page is there while the window is still fading in, also the first
//     time, and the keyboard is on the first entry of the list;
//   - a drop-down shows what is chosen, opens with the mouse and the keyboard
//     on that option, and takes a letter without being opened;
//   - no option is made before that.
// How long it blocks: perf/targets.mjs, settings-first and settings-again.
// Usage (from tools/dev-rig, small library): perf/xrun.sh node e2e-settings-open.mjs [shots dir]
import fs from 'node:fs'
import path from 'node:path'
import { launch, RIG, sleep } from './perf/lib.mjs'

const shots = process.argv[2]
if (shots) fs.mkdirSync(shots, { recursive: true })
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-settings-open'), fresh: true })
const { win } = s
await win.evaluate((theme) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  if (theme) window.__cp.theme.getState().setTheme(theme)
}, process.env.THEME)
await sleep(2500)

/** Opens it; how long until the page is drawn, and how solid the window is by then. */
const open = () =>
  win.evaluate(async () => {
    const t0 = performance.now()
    window.__cp.app.getState().settings.setOpenDialog(true)
    for (;;) {
      await new Promise((r) => requestAnimationFrame(r))
      const box = document.querySelector('.cp-settings-dialog')
      const page = box?.querySelector('[data-testid^=theme-tile]')
      if (page || performance.now() - t0 > 3000)
        return { ms: Math.round(performance.now() - t0), page: Boolean(page), opacity: box && Number(getComputedStyle(box).opacity) }
    }
  })
const close = async () => {
  await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
  await sleep(500)
}
const box = win.locator('.cp-settings-dialog')
const select = (name) => box.getByRole('combobox', { name })
const options = () => win.getByRole('option').allTextContents()

const times = []
for (let i = 0; i < 4; i++) {
  const r = await open()
  times.push(r)
  await sleep(400)
  if (i === 0) {
    const focus = await win.evaluate(() => {
      const list = [...document.querySelectorAll('.cp-settings-dialog [data-sidebar=menu-button]')]
      return list.indexOf(document.activeElement)
    })
    check('the keyboard is on the first entry of the list', focus === 0, focus)
    if (shots) await win.screenshot({ path: path.join(shots, 'open.png') })
  }
  if (i < 3) await close()
}
check(
  'the page is there while the window still fades in',
  times.every((t) => t.page && t.ms < (process.env.CI ? 500 : 250)),
  times.map((t) => `${t.ms} ms at ${t.opacity?.toFixed(2)}`).join(', '),
)

const background = select('Cover background')
const label = async () => (await background.textContent()).trim()
check('a drop-down shows what is chosen', (await label()) === 'Normal', await label())
// Radix keeps the options of a closed one outside the page: ask React.
const made = () =>
  background.evaluate((el) => {
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber'))
    let f = el[key]
    // Up to the drop-down itself, then look for an option below it.
    for (let i = 0; f && i < 40; i++) {
      if (f.memoizedProps?.onValueChange && f.memoizedProps?.options) break
      f = f.return
    }
    let n = 0
    const walk = (x) => {
      for (; x; x = x.sibling) {
        if (x.type === 'div' && x.memoizedProps?.role === 'option') n++
        walk(x.child)
      }
    }
    if (f) walk(f.child)
    return f ? n : -1
  })
check('its options are not made before somebody comes to it', (await win.getByRole('option').count()) === 0 && (await made()) <= 0, await made())

// The mouse.
await background.click()
await sleep(350)
const seen = await options()
const on = await win.evaluate(() => document.activeElement?.textContent)
check('it opens with the mouse, on the chosen option', seen.length === 4 && on === 'Normal', `${seen.join(', ')}; on ${on}`)
if (shots) await win.screenshot({ path: path.join(shots, 'drop-down.png') })
await win.getByRole('option', { name: 'Dim' }).click()
await sleep(350)
check('a click chooses', (await label()) === 'Dim', await label())

// The keyboard, on a drop-down nobody came to since the page was made.
await close()
await open()
await sleep(400)
await background.focus()
await win.keyboard.press('v')
await sleep(200)
check('a letter chooses without opening it', (await label()) === 'Vivid' && !(await options()).length, await label())
await win.keyboard.press('Enter')
await sleep(350)
const first = await win.evaluate(() => document.activeElement?.textContent)
await win.keyboard.press('ArrowDown')
// Radix moves on a timer.
await sleep(150)
await win.keyboard.press('Enter')
await sleep(350)
check('Enter opens it on the chosen one, the arrows go on from there', first === 'Vivid' && (await label()) === 'Normal', `${first} → ${await label()}`)
const back = await win.evaluate(() => document.activeElement?.getAttribute('role'))
check('and the keyboard is back on it', back === 'combobox', back)
await win.keyboard.press('Enter')
await sleep(300)
await win.keyboard.press('Escape')
await sleep(300)
check('Escape closes the options, not Settings', (await options()).length === 0 && (await box.count()) === 1)
check('no page errors', s.errors.length === 0, s.errors.join(' | '))
await s.close()
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
