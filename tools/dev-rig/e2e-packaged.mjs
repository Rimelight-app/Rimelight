// The packaged app with a profile of the last release (0.7.5): what was set
// and queued there is still there, the new things work on it, it survives a
// restart, and the last release can still open the profile afterwards.
// Usage (from tools/dev-rig):
//   BIN=<unpacked package>/rimelight OLD=<built checkout of the last release> \
//     VERSION=0.7.5 perf/xrun.sh node e2e-packaged.mjs
import fs from 'node:fs'
import path from 'node:path'
import { _electron as electron } from 'playwright-core'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const { BIN, OLD, VERSION } = process.env
const userData = path.join(RIG, 'userdata-packaged')
fs.rmSync(userData, { recursive: true, force: true })
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
const read = (win) =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    const st = p.playerState
    return {
      queue: p.songlist.currentList.map((x) => x.title.replace('Perf Song ', '')).join('|'),
      index: p.songlist.currentSongIndex,
      current: p.songlist.currentSong?.title,
      playing: st.isPlaying,
      volume: st.volume,
      theme: document.documentElement.className,
      user: window.__cp.app.getState().data.username,
      hash: window.location.hash,
      backdrop: window.__cp.settings.getState().backdrop,
      errors: document.querySelectorAll('[data-testid=load-problem]').length,
    }
  })
const start = async () => {
  const errors = []
  const app = await electron.launch({
    executablePath: BIN,
    args: ['--no-sandbox', '--disable-gpu-sandbox', `--user-data-dir=${userData}`],
    env: { ...process.env, RIMELIGHT_E2E: '1', RIMELIGHT_NO_UPDATE: '1' },
    timeout: 60000,
  })
  const win = await app.firstWindow()
  win.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
  await win.waitForFunction(() => window.__cp && document.querySelector('[data-testid=player-queue-button]'), null, { timeout: 30000 })
  await sleep(2500)
  await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  return { app, win, errors }
}
try {
  // The last release makes the profile.
  let old = await launch({ appDir: OLD, userData, size: [1200, 760] })
  await old.win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setSongList([...list, list[1]], 1)
    a.setPlayingState(false)
    a.setVolume(37)
    window.__cp.theme.getState().setTheme('liquid-glass')
    window.__cp.settings.getState().set({ backdrop: 'vivid' })
    window.location.hash = '/library/albums'
  }, songs)
  await sleep(2500)
  const was = await read(old.win)
  await old.close()

  let s = await start()
  const info = await s.app.evaluate(({ app }) => ({ version: app.getVersion(), packaged: app.isPackaged }))
  check('the package starts with the old profile', info.packaged && info.version === VERSION, JSON.stringify(info))
  let now = await read(s.win)
  check('queue, playing copy, volume, theme, background and login are as they were', ['queue', 'index', 'current', 'volume', 'backdrop', 'user'].every((k) => now[k] === was[k]) && now.theme.includes('liquid-glass') && !now.playing, JSON.stringify({ was, now }))
  // It plays, a duplicate comes and goes, the cover travels.
  await s.win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(true))
  await sleep(3500)
  const t = await s.win.evaluate(() => window.__cp.player.getState().playerState.audioPlayerRef?.currentTime ?? 0)
  check('it plays', t > 1, `${t.toFixed(1)} s`)
  await s.win.evaluate(() => document.querySelector('[data-testid=player-queue-button]').click())
  await sleep(1200)
  await s.win.locator('aside [data-row-index]').last().hover()
  await s.win.locator('aside [data-row-index]').last().getByTestId('queue-remove').click()
  await sleep(500)
  const less = await read(s.win)
  await s.win.getByTestId('undo-remove').click()
  await sleep(500)
  const back = await read(s.win)
  check('one copy out and back on the old queue', less.queue === was.queue.split('|').slice(0, -1).join('|') && back.queue === was.queue && back.index === was.index && back.playing, `${was.queue} → ${less.queue} → ${back.queue}`)
  await s.win.evaluate(() => document.querySelector('[data-testid=track-fullscreen-button]').click())
  await sleep(1500)
  await s.win.keyboard.press('Escape')
  await sleep(1200)
  const trips = await s.win.evaluate(() => window.__cp.coverFlight.map((x) => x.result).join(','))
  check('the cover travels both ways', trips === 'flew,landed,flew,landed', trips)
  await s.win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
  await sleep(6000)
  check('no page errors', !s.errors.length, s.errors.join(' | '))
  await s.app.close()

  s = await start()
  now = await read(s.win)
  check('after a restart: the same', ['queue', 'index', 'current', 'volume', 'backdrop'].every((k) => now[k] === was[k]) && !now.playing && now.theme.includes('liquid-glass'), JSON.stringify(now))
  await s.app.close()

  old = await launch({ appDir: OLD, userData, size: [1200, 760], login: false })
  await sleep(3000)
  now = await read(old.win)
  check('the last release still opens the profile (going back is possible)', ['queue', 'index', 'current', 'volume'].every((k) => now[k] === was[k]) && !old.errors.length, JSON.stringify(now))
  await old.close()
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
}
process.exit(failed ? 1 : 0)
