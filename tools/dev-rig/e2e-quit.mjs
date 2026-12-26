// Closing the app while music plays: no error message, and the program really
// ends. Until 0.7.5 a refresh of the tray icon could come after the icon was
// gone: "A JavaScript error occurred in the main process", and the program
// stayed open behind it. And Quit in the tray's menu is a quit like any other:
// the queue is saved and the server hears that playback stopped (0.8.0).
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-quit.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { api, launch, libraryReady, login, RIG, sleep, startProxy } from './perf/lib.mjs'

const proxy = await startProxy(4537)
const songs = (await api('search3', { query: '', songCount: 5, albumCount: 0, artistCount: 0 })).searchResult3.song
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-quit-'))
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const errors = []
const slow = []
let n = 0
/** Plays, closes the window at once (or quits from the tray), and waits until the program has ended. */
async function quit(delay, tray = false) {
  // Before the window closes, the server is told that playback stopped. How
  // long that takes decides what still runs when the tray icon goes.
  await proxy.clear()
  const file = path.join(dir, `${n}.txt`)
  const s = await launch({ userData: path.join(RIG, 'userdata-quit'), fresh: n++ === 0, size: [1200, 760], login: false })
  await login(s.win, proxy.url)
  await libraryReady(s.win)
  await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  await s.app.evaluate((_, file) => {
    process.on('uncaughtException', (e) => process.getBuiltinModule('node:fs').appendFileSync(file, `${e.message}\n`))
  }, file)
  if (delay) await proxy.setRules([`reportPlayback:delay=${delay}`, `savePlayQueue:delay=${delay}`, `scrobble:delay=${delay}`])
  const child = s.app.process()
  const ended = new Promise((r) => child.once('exit', () => r(Date.now())))
  const t = Date.now()
  if (tray) {
    // The menu can't be opened here: take what the app builds it from.
    await s.app.evaluate(({ Menu }) => {
      const build = Menu.buildFromTemplate.bind(Menu)
      Menu.buildFromTemplate = (items) => {
        if (items.some((i) => i.label === 'Quit')) globalThis.__trayMenu = items
        return build(items)
      }
    })
    await s.win.evaluate((list) => {
      window.__cp.settings.getState().set({ syncQueue: true })
      const a = window.__cp.player.getState().actions
      a.setSongList(list, 0)
      a.setPlayingState(true)
    }, songs)
    await sleep(4000)
    await proxy.resetLog()
    await s.app.evaluate(() => {
      const item = globalThis.__trayMenu.find((i) => i.label === 'Quit')
      setTimeout(() => item.click(), 30)
    })
  } else {
    await s.win.evaluate((list) => {
      const a = window.__cp.player.getState().actions
      a.setSongList(list, 0)
      a.setPlayingState(true)
      setTimeout(() => window.api.closeWindow(), 30)
    }, songs).catch(() => {})
  }
  const at = await Promise.race([ended, sleep(12_000).then(() => null)])
  if (fs.existsSync(file)) errors.push(`${delay} ms: ${fs.readFileSync(file, 'utf8').trim().replaceAll('\n', ', ')}`)
  if (at === null) {
    slow.push(delay)
    child.kill('SIGKILL')
  }
  return at && at - t
}
try {
  const took = []
  for (const delay of [0, 40, 60, 80, 100, 120, 140, 160, 0, 90, 110, 130]) took.push(await quit(delay))
  check('no error while the app closes', !errors.length, errors.join(' | '))
  const fromTray = await quit(0, true)
  const { requests } = await proxy.log()
  check("Quit in the tray's menu ends the program", fromTray !== null, `${fromTray} ms`)
  check('and the server hears that playback stopped', requests.reportPlayback >= 1, JSON.stringify(requests))
  check('and has the queue', (requests.savePlayQueue ?? 0) + (requests.savePlayQueueByIndex ?? 0) >= 1, JSON.stringify(requests))
  check('the program ends every time', !slow.length, slow.length ? `not after a wait of ${slow.join(', ')} ms` : `${took.join(' ')} ms`)
} catch (e) {
  check('e2e-quit', false, String(e.message ?? e).split('\n')[0])
} finally {
  await proxy.stop?.()
  fs.rmSync(dir, { recursive: true, force: true })
}
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
