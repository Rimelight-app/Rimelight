// The page's own process ends (a crash in Chromium, or the system takes its
// memory): the window must not stay empty. It loads again as after a restart,
// with the queue and the place, and nothing sounds that no button can stop.
// If it keeps ending, the app doesn't try for ever, and closing still works.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-lost-page.mjs
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const long = (await api('search3', { query: '', songCount: 50, albumCount: 0, artistCount: 0 })).searchResult3.song
  .filter((s) => s.duration >= 40)
  .slice(0, 5)
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}

for (const engine of ['html', 'mpv']) {
  const s = await launch({ engine, userData: path.join(RIG, `userdata-lost-${engine}`), fresh: true, size: [1200, 760] })
  const { app, win } = s
  /** Asks the page through the main process: Playwright's own line is gone with the page. */
  const ask = (code) =>
    app.evaluate(async ({ webContents }, code) => {
      const page = webContents.getAllWebContents()[0]
      if (!page || page.isCrashed()) return null
      return await Promise.race([
        page.executeJavaScript(code).catch(() => null),
        new Promise((r) => setTimeout(() => r(null), 2000)),
      ])
    }, code)
  const STATE = `(() => {
    if (!window.__cp || !document.querySelector('[data-testid=player-queue-button]')) return null
    const p = window.__cp.player.getState()
    return { title: p.songlist.currentSong?.title, length: p.songlist.currentList.length, playing: p.playerState.isPlaying, at: p.playerProgress.progress, shown: document.querySelector('[data-testid=track-title]')?.textContent }
  })()`
  const back = async (ms = 20_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
      const x = await ask(STATE)
      if (x?.length) return x
    }
    return null
  }
  const lose = () => app.evaluate(({ webContents }) => webContents.getAllWebContents()[0].forcefullyCrashRenderer())
  try {
    await win.evaluate((list) => {
      window.__cp.app.getState().update.setOpenDialog(false)
      const a = window.__cp.player.getState().actions
      a.setSongList(list, 2)
      a.setPlayingState(true)
    }, long)
    await win.waitForFunction(() => window.__cp.player.getState().playerProgress.progress >= 3, null, { timeout: 20_000 })
    await win.evaluate(() => {
      window.__cp.player.getState().playerState.audioPlayerRef.currentTime = 20
    })
    await sleep(6500) // it saves the place every 5 s
    await lose()
    const a = await back()
    check(`${engine}: the page is there again, with the queue`, a?.length === long.length && a.title === long[2].title, JSON.stringify(a))
    check(`${engine}: at the same place, and quiet`, a !== null && !a.playing && a.at >= 18 && a.at <= 30, `${a?.at} s, playing ${a?.playing}`)
    check(`${engine}: the player bar shows the song`, (a?.shown ?? '').includes(long[2].title), a?.shown)
    await sleep(2500)
    const b = await ask(STATE)
    check(`${engine}: it stays quiet`, b !== null && b.at === a.at, `${b?.at} s`)
    check(`${engine}: the computer may sleep`, (await app.evaluate(() => globalThis.__rimelightKeepAwake())) === false)
    await ask(`window.__cp.player.getState().actions.setPlayingState(true)`)
    await sleep(4000)
    const c = await ask(STATE)
    check(`${engine}: play goes on from there`, c?.playing === true && c.at > a.at + 1 && c.at < a.at + 12, `${a?.at} → ${c?.at} s`)
    if (engine === 'html') {
      await lose()
      const second = await back()
      await lose()
      const third = await back()
      check('three times it comes back', second !== null && third !== null)
      await lose()
      await sleep(3000)
      check('the fourth time it is left alone', await app.evaluate(({ webContents }) => webContents.getAllWebContents()[0].isCrashed()))
    }
    const child = app.process()
    const ended = new Promise((r) => child.once('exit', () => r(true)))
    await app.evaluate(({ BrowserWindow, webContents }) => BrowserWindow.fromWebContents(webContents.getAllWebContents()[0]).close()).catch(() => {})
    const gone = await Promise.race([ended, sleep(10_000).then(() => false)])
    check(`${engine}: closing the window ends the app`, gone)
    if (!gone) child.kill('SIGKILL')
  } catch (e) {
    check(`e2e-lost-page, ${engine}`, false, String(e.stack ?? e).split('\n').slice(0, 3).join(' '))
    app.process().kill('SIGKILL')
  }
}
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
