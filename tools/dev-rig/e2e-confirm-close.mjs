// 0.7.0: confirmation windows close on Escape and when the app goes to
// another page (in 0.6.9 the delete-playlist, logout and remove-radio ones did
// neither). Usage (from tools/dev-rig): perf/xrun.sh node e2e-confirm-close.mjs
import path from 'node:path'
import { findPlaylist, go, launch, RIG, sleep } from './perf/lib.mjs'

let passed = 0
let failed = 0
async function t(name, fn) {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    process.exitCode = 1
    console.log(`FAIL  ${name}: ${String(e.message ?? e).split('\n')[0]}`)
  }
}
const assert = (ok, msg) => {
  if (!ok) throw new Error(msg)
}

const pl = await findPlaylist('Playlist 300')

const s = await launch({ userData: path.join(RIG, 'userdata-confirm'), fresh: true, size: [1440, 900] })
const { win } = s
const dialog = win.locator('[role="alertdialog"]')
const isOpen = async () => (await dialog.count()) > 0 && (await dialog.first().isVisible())
const waitClosed = async () => {
  for (let i = 0; i < 20; i++) {
    if (!(await isOpen())) return true
    await sleep(100)
  }
  return false
}

const openers = {
  'delete playlist': async () => {
    await go(win, `/library/playlists/${pl.id}`, 3000)
    await win.locator('#main-scroll-area button[aria-haspopup="menu"]').first().click()
    await sleep(500)
    await win.getByRole('menuitem', { name: /^Delete playlist$/ }).click()
  },
  logout: async () => {
    await win.locator('header button[aria-haspopup="menu"]').last().click()
    await sleep(500)
    await win.getByRole('menuitem', { name: /log ?out/i }).click()
  },
}

for (const [name, open] of Object.entries(openers)) {
  await t(`${name}: Escape closes it`, async () => {
    await open()
    await sleep(700)
    assert(await isOpen(), 'did not open')
    await win.keyboard.press('Escape')
    assert(await waitClosed(), 'still open after Escape')
  })
  await t(`${name}: going to another page closes it`, async () => {
    await open()
    await sleep(700)
    assert(await isOpen(), 'did not open')
    // Another page than the one it opened on.
    await win.evaluate(() => {
      window.location.hash = window.location.hash.includes('/library/genres') ? '/library/artists' : '/library/genres'
    })
    assert(await waitClosed(), 'still open on another page')
    // The app is still usable (no leftover pointer-events: none).
    await sleep(500)
    const pe = await win.evaluate(() => getComputedStyle(document.body).pointerEvents)
    assert(pe !== 'none', 'page left unclickable')
    // Since 0.8.0 a pane over the page does it (index.css, .cp-page-off).
    const pane = await win.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.classList.contains('cp-page-off') ?? true)
    assert(!pane, 'page left unclickable behind the pane')
  })
}

console.log(`errors: ${s.errors.length ? s.errors.slice(0, 3).join(' | ') : 'none'}`)
console.log(`${passed} passed, ${failed} failed`)
await s.close()
