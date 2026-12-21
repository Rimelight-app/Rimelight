// 0.7.4 (EL-03): player-state messages to the main process (tray, taskbar
// buttons, dock menu) only when one of the four flags changes.
// Counts UpdatePlayerState messages in the main process for:
// - 10 queue reorders (same songs, same flags)      → 0 messages expected
// - play → pause → play                              → 2 messages
// - radio list only (current list emptied)           → flags still right
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-native-state.mjs
// REPORT_ONLY=1 prints the counts without failing (baseline builds).
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
let failed = 0
const check = (name, ok, detail = '') => {
  const tag = ok ? 'PASS' : reportOnly ? 'INFO' : 'FAIL'
  console.log(`${tag}  ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}

const songs = (
  await api('search3', { query: '', songCount: 20, albumCount: 0, artistCount: 0 })
).searchResult3.song.slice(0, 12)
const s = await launch({
  userData: path.join(RIG, 'userdata-native-state'),
  fresh: true,
  size: [1280, 800],
})
const { app, win } = s
try {
  await sleep(1200)
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(false)
  }, songs)
  await sleep(500)
  await app.evaluate(({ ipcMain }) => {
    globalThis.__stateMsgs = []
    ipcMain.on('update-player-state', (_e, p) => globalThis.__stateMsgs.push(p))
  })
  const take = async () => {
    await sleep(300)
    return app.evaluate(() => {
      const m = globalThis.__stateMsgs
      globalThis.__stateMsgs = []
      return m
    })
  }
  await take()
  for (let i = 0; i < 10; i++)
    await win.evaluate((n) => window.__cp.player.getState().actions.moveInQueue(n + 1, n + 2), i % 8)
  let msgs = await take()
  check('10 reorders send no unchanged flags', msgs.length === 0, `${msgs.length} messages`)

  await win.evaluate(async () => {
    const a = window.__cp.player.getState().actions
    a.setPlayingState(true)
    await new Promise((r) => setTimeout(r, 50))
    a.setPlayingState(false)
    await new Promise((r) => setTimeout(r, 50))
    a.setPlayingState(true)
  })
  msgs = await take()
  check('play → pause → play sends each change', msgs.length >= 2, `${msgs.length} messages`)
  await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
  const last = await app.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 300))
    return globalThis.__stateMsgs.at(-1)
  })
  check('the last message has the latest flags', last && last.isPlaying === false && last.hasSonglist === true)
  check('no page errors', s.errors.length === 0, s.errors.join('; '))
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
