// The real thing on a real Windows (0.8.0; until then the Windows version was
// only built): a released version (0.7.5, 0.8.0, 0.8.1) is installed, set up and used; it updates
// itself to this build's installer; then this version is used, with both
// engines, closed, opened again. Pictures go into the log (IMG lines).
// Runs in the job "windows" of build.yml. Environment:
//   OLD_SETUP, NEW_SETUP   the two installers (…-win-x64.exe)
//   ND                     address of a Navidrome (admin / test1234)
import { _electron as electron } from 'playwright-core'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { openFullscreen } from '../lib/open-fullscreen.mjs'
import { checkMini } from './mini.mjs'

const { OLD_SETUP, NEW_SETUP } = process.env
const OLD = path.basename(OLD_SETUP).match(/v(\d+\.\d+\.\d+)/)[1]
const ND = process.env.ND ?? 'http://127.0.0.1:4533'
const VERSION = JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const until = async (fn, ms, every = 300) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(every)) {
    const x = await fn()
    if (x) return x
  }
  return null
}
const ps = (script) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim()
/** A picture as text in the log: the log is what can be read from outside. */
const show = (name, data) => {
  const text = data.toString('base64')
  for (let i = 0; i < text.length; i += 6000) console.log(`IMG ${name} ${text.slice(i, i + 6000)}`)
}
const page = async (win, name) => show(name, await win.screenshot({ type: 'jpeg', quality: 60 }))
/** The desktop: the frame, the buttons of the window, the taskbar. */
const desktop = (name) => {
  const file = path.join(os.tmpdir(), `${name}.jpg`)
  try {
    ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${file}',[System.Drawing.Imaging.ImageFormat]::Jpeg)`)
    show(name, fs.readFileSync(file))
  } catch (e) {
    console.log(`(no picture of the desktop: ${String(e.message).split('\n')[0]})`)
  }
}
/** What Windows lists under "Installed apps". */
const installed = () => {
  const text = ps(`Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Rimelight*' -or $_.DisplayName -like 'ClearPlay*' } | Select-Object DisplayName,DisplayVersion,InstallLocation,UninstallString,DisplayIcon | ConvertTo-Json -Compress`)
  const list = text ? JSON.parse(text) : []
  return Array.isArray(list) ? list : [list]
}
const processes = (name) => Number(ps(`@(Get-Process -Name '${name}' -ErrorAction SilentlyContinue).Count`))
const folder = () => path.dirname(installed()[0]?.DisplayIcon?.split(',')[0] ?? '')
const exe = () => path.join(folder(), 'Rimelight.exe')
const data = path.join(process.env.APPDATA, 'Rimelight')

async function start(env = {}, args = []) {
  const app = await electron.launch({ executablePath: exe(), args, env: { ...process.env, RIMELIGHT_E2E: '1', ...env }, timeout: 90_000 })
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
  await win.waitForLoadState('domcontentloaded')
  await until(() => win.evaluate(() => Boolean(window.__cp)).catch(() => false), 20_000)
  await sleep(3000)
  return { app, win, errors }
}
const now = (win) =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    const e = p.playerState.audioPlayerRef
    return {
      signedIn: !document.querySelector('input[name="url"]'),
      songs: p.songlist.currentList.map((s) => s.title).join('|'),
      index: p.songlist.currentSongIndex,
      at: p.playerProgress.progress,
      playing: p.playerState.isPlaying,
      sounds: Boolean(e && !e.paused),
      t: e?.currentTime ?? -1,
      volume: p.playerState.volume,
      theme: window.__cp.theme.getState().theme,
      backdrop: window.__cp.settings.getState().backdrop,
      token: window.__cp.app.getState().data.password,
    }
  })
const act = (win, name, ...args) => win.evaluate(({ name, args }) => window.__cp.player.getState().actions[name](...args), { name, args })
/** The app's window (getAllWindows() doesn't know it: it is a class of its own). */
const frame = (app, f, arg) => app.evaluate(({ BrowserWindow, webContents, app }, [f, arg]) => new Function('w', 'app', 'arg', `return (${f})(w, app, arg)`)(BrowserWindow.fromWebContents(webContents.getAllWebContents().find((c) => !/mini\.html/.test(c.getURL()))), app, arg), [String(f), arg])
/** Enter, in the installer's window: "Next", "Install", "Finish". */
const enter = () => {
  try {
    return ps(`$s=New-Object -ComObject WScript.Shell; if ($s.AppActivate('Rimelight Setup')) { Start-Sleep -Milliseconds 400; $s.SendKeys('{ENTER}'); 'sent' }`) === 'sent'
  } catch {
    return false
  }
}
const quiet = (win) => win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
/** Closes the window like a person and waits for the program to end. */
async function close(app, how = 'window') {
  const child = app.process()
  const ended = new Promise((r) => child.once('exit', () => r(true)))
  await frame(app, how === 'window' ? (w) => { w.close() } : (_, app) => { app.quit() }).catch(() => {})
  const ok = await Promise.race([ended, sleep(12_000).then(() => false)])
  if (!ok) spawnSync('taskkill', ['/F', '/T', '/PID', String(child.pid)])
  return ok
}

try {
  // ---------------------------------------------------------------- the old version
  const t = Date.now()
  spawnSync(OLD_SETUP, ['/S'], { stdio: 'inherit' })
  await until(() => installed().length && fs.existsSync(exe()), 120_000)
  let list = installed()
  check(`the released ${OLD} is installed`, list.length === 1 && list[0].DisplayVersion === OLD, `${JSON.stringify(list[0])} ${Date.now() - t} ms`)
  // How an update looked until now: the old version's own installer, called the same way.
  const like = spawn(OLD_SETUP, ['--updated'], { stdio: 'ignore' })
  await sleep(9000)
  desktop('installer-075-as-an-update')
  spawnSync('taskkill', ['/F', '/T', '/PID', String(like.pid)])
  spawnSync('taskkill', ['/F', '/IM', path.basename(OLD_SETUP)])
  await sleep(1500)
  // Its updates come from here instead of GitHub.
  const asked = []
  const dist = path.dirname(NEW_SETUP)
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(path.basename(req.url.split('?')[0]))
    asked.push(`${name} ${req.headers.range ?? ''}`)
    const file = path.join(dist, name)
    if (!fs.existsSync(file)) return res.writeHead(404).end()
    const { size } = fs.statSync(file)
    const m = req.headers.range?.match(/^bytes=(\d+)-(\d+)?$/)
    if (m) {
      const [a, b] = [Number(m[1]), m[2] ? Number(m[2]) : size - 1]
      res.writeHead(206, { 'content-range': `bytes ${a}-${b}/${size}`, 'content-length': b - a + 1, 'accept-ranges': 'bytes' })
      return fs.createReadStream(file, { start: a, end: b }).pipe(res)
    }
    res.writeHead(200, { 'content-length': size, 'accept-ranges': 'bytes' })
    fs.createReadStream(file).pipe(res)
  })
  await new Promise((r) => server.listen(8899, '127.0.0.1', r))
  const updateFrom = path.join(folder(), 'resources/app-update.yml')
  console.log(fs.readFileSync(updateFrom, 'utf8').replaceAll('\n', ' '))
  fs.writeFileSync(updateFrom, 'provider: generic\nurl: http://127.0.0.1:8899/\nuseMultipleRangeRequest: false\nupdaterCacheDirName: rimelight-updater\n')

  let s = await start()
  check(`${OLD} starts`, (await s.app.evaluate(({ app }) => app.getVersion())) === OLD)
  await quiet(s.win)
  await s.win.fill('input[name="url"]', ND)
  await s.win.fill('input[name="username"]', 'admin')
  await s.win.fill('input[name="password"]', 'test1234')
  await s.win.keyboard.press('Enter')
  await until(async () => (await now(s.win)).signedIn, 20_000)
  const q = new URLSearchParams({ u: 'admin', p: 'test1234', v: '1.16.1', c: 'check', f: 'json', query: '', songCount: '12', albumCount: '0', artistCount: '0' })
  const songs = (await (await fetch(`${ND}/rest/search3?${q}`)).json())['subsonic-response'].searchResult3.song.sort((a, b) => a.path.localeCompare(b.path))
  check('the server has the 12 songs', songs.length === 12, songs.map((x) => `${x.album}/${x.title}`).join(', ').slice(0, 200))
  await act(s.win, 'setSongList', songs.slice(0, 6), 2)
  await act(s.win, 'setVolume', 37)
  await s.win.evaluate(() => {
    window.__cp.theme.getState().setTheme('liquid-glass')
    window.__cp.settings.getState().set({ backdrop: 'vivid' })
  })
  // Neither the first window's size nor its place (0.8.2 has other ones).
  const MINE = { x: 12, y: 10, width: 1000, height: 640 }
  await frame(s.app, (w, _, to) => w.setBounds(to), MINE)
  await act(s.win, 'setPlayingState', true)
  await until(async () => (await now(s.win)).t > 1, 15_000)
  await s.win.evaluate(() => {
    window.__cp.player.getState().playerState.audioPlayerRef.currentTime = 20
  })
  await sleep(2000)
  await act(s.win, 'setPlayingState', false)
  await sleep(6000)
  const was = await now(s.win)
  check(`${OLD}: signed in, plays, paused at 20 s`, was.signedIn && was.at >= 20 && was.index === 2, JSON.stringify({ ...was, token: 'hidden' }))
  await page(s.win, '075-home')

  // ---------------------------------------------------------------- the update, as a user does it
  await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(true))
  const dialog = s.win.locator('.cp-update-dialog')
  check(`${OLD} offers this version`, await dialog.waitFor({ timeout: 20_000 }).then(() => true, () => false), (await dialog.innerText().catch(() => '')).replaceAll('\n', ' ').slice(0, 80))
  const old = s.app.process()
  const ended = new Promise((r) => old.once('exit', () => r(true)))
  await dialog.locator('button[type=submit]').click()
  check('it downloads it and ends', Boolean(await Promise.race([ended, sleep(180_000).then(() => false)])), `${asked.length} requests`)
  await sleep(9000)
  desktop('installer-as-an-update')
  // Enter for every page of the installer, until it is done and the app runs.
  let pages = 0
  let runs = false
  let done = false
  for (const end = Date.now() + 240_000; Date.now() < end && !runs; await sleep(2500)) {
    if (enter()) pages++
    const x = installed()
    if (!done && x.length && x[0].DisplayVersion === VERSION && fs.existsSync(exe())) {
      done = true
      desktop('installer-last-page')
    }
    runs = done && processes('Rimelight') > 0
  }
  list = installed()
  check('the installer put this version in its place, once', done && list.length === 1, `${pages} times Enter, ${JSON.stringify(list)}`)
  check('and starts it', runs)
  await sleep(10_000)
  desktop('after-the-update')
  spawnSync('taskkill', ['/F', '/IM', 'Rimelight.exe', '/T'])
  await sleep(2000)

  // ---------------------------------------------------------------- this version, with that profile
  s = await start()
  const info = await s.app.evaluate(({ app, safeStorage }) => [app.getVersion(), app.isPackaged, app.getPath('userData'), safeStorage.isEncryptionAvailable()])
  check('this version starts on the same folder', info[0] === VERSION && info[1] && path.normalize(info[2]) === path.normalize(data), info.join(' '))
  let x = await now(s.win)
  check(`signed in, queue, position, volume, theme, background as in ${OLD}`, x.signedIn && x.songs === was.songs && x.index === was.index && Math.abs(x.at - was.at) <= 1 && !x.playing && ['volume', 'theme', 'backdrop'].every((k) => x[k] === was[k]), JSON.stringify({ ...x, token: 'hidden' }))
  const stands = await frame(s.app, (w) => w.getBounds())
  check(`the window has the size and the place it had in ${OLD}`, Object.keys(MINE).every((k) => Math.abs(stands[k] - MINE[k]) <= 1), JSON.stringify(stands))
  const file = path.join(data, 'store/sign-ins.json')
  const saved = await s.win.evaluate(() => JSON.stringify([localStorage.getItem('app_store'), localStorage.getItem('clearplay_servers')]))
  check('the sign-in is in the safe storage of Windows and nowhere else', fs.existsSync(file) && /^[0-9a-f]{32}$/.test(x.token) && !fs.readFileSync(file, 'utf8').includes(x.token) && !saved.includes(x.token))
  await frame(s.app, (w) => w.setBounds({ x: 40, y: 20, width: 1440, height: 820 }))
  await sleep(1500)
  await page(s.win, 'home-liquid')
  desktop('desktop-liquid')
  await act(s.win, 'setPlayingState', true)
  await sleep(4000)
  x = await now(s.win)
  check('the built-in engine goes on from there', x.sounds && x.t > was.at + 1, `${was.at} → ${x.t} s`)
  for (const [name, hash] of [['albums', '/library/albums'], ['songs', '/library/songs'], ['album', `/library/albums/${songs[0].albumId}`], ['stats', '/stats'], ['now-playing', '/now-playing'], ['search', '/search']]) {
    await s.win.evaluate((h) => (window.location.hash = h), hash)
    await sleep(2200)
    await page(s.win, name)
  }
  await s.win.evaluate(() => document.querySelector('[data-testid=player-queue-button]').click())
  await sleep(1200)
  await page(s.win, 'queue-liquid')
  await s.win.evaluate(() => document.querySelector('[data-testid=player-queue-button]').click())
  await s.win.evaluate(() => window.__cp.theme.getState().setTheme('glass'))
  await s.win.evaluate(() => (window.location.hash = '/library/albums'))
  await sleep(2500)
  await page(s.win, 'albums-glass')
  await openFullscreen(s.win)
  await sleep(2500)
  await page(s.win, 'fullscreen-glass')
  await s.win.keyboard.press('Escape')
  await sleep(800)
  await s.win.evaluate(() => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage('servers')
    st.setOpenDialog(true)
  })
  await sleep(1500)
  await page(s.win, 'settings-servers')
  await s.win.evaluate(() => window.__cp.app.getState().settings.setCurrentPage('desktop'))
  await sleep(1000)
  await page(s.win, 'settings-desktop')
  await s.win.keyboard.press('Escape')
  await sleep(500)

  // ---- the window: maximize, minimize, the tray, a second start
  const bounds = () => frame(s.app, (w) => ({ visible: w.isVisible(), max: w.isMaximized(), min: w.isMinimized(), ...w.getBounds() }))
  await frame(s.app, (w) => w.maximize())
  await sleep(1200)
  check('maximized', (await bounds()).max)
  desktop('desktop-maximized')
  await frame(s.app, (w) => w.unmaximize())
  await sleep(600)
  await frame(s.app, (w) => w.minimize())
  await sleep(600)
  const other = spawn(exe(), [], { stdio: 'ignore' })
  const gone = await Promise.race([new Promise((r) => other.once('exit', () => r(true))), sleep(15_000).then(() => false)])
  await sleep(800)
  const b = await bounds()
  check('a second start brings the window back and ends itself', gone && b.visible && !b.min, JSON.stringify(b))
  await checkMini({ s, check, until, desktop, act, now })
  check('no page errors', s.errors.length === 0, s.errors.join(' | '))
  check('closing the window ends the program', await close(s.app), `${processes('Rimelight')} left`)
  await sleep(1000)
  check('and nothing of it stays', processes('Rimelight') === 0, `${processes('Rimelight')} processes`)

  // ---------------------------------------------------------------- mpv, which comes with the Windows version
  fs.writeFileSync(path.join(data, 'store/audio-engine.json'), JSON.stringify({ engine: 'mpv' }))
  s = await start({ RIMELIGHT_MPV_DEVICE_MAP: 'auto=null' })
  await act(s.win, 'setPlayingState', true)
  await sleep(6000)
  x = await now(s.win)
  const status = await s.win.evaluate(() => window.api.mpv.status())
  check('mpv is there and is the engine', status.sessionEngine === 'mpv' && status.available, JSON.stringify(status).slice(0, 300))
  const { t: from } = x
  await sleep(2000)
  x = await now(s.win)
  check('mpv plays', x.sounds && x.t > from + 1, `${from} → ${x.t} s`)
  await act(s.win, 'playNextSong')
  await sleep(3000)
  const next = await now(s.win)
  check('mpv: the next song', next.index === x.index + 1 && next.t > 0.5, JSON.stringify([x.index, next.index, next.t]))
  check('mpv runs once', processes('mpv') === 1, `${processes('mpv')}`)
  check('mpv: no page errors', s.errors.length === 0, s.errors.join(' | '))
  check('closing ends the program and mpv', (await close(s.app, 'quit')) && (await until(() => processes('mpv') === 0, 5000)) !== null, `${processes('Rimelight')} and ${processes('mpv')} left`)

  // ---------------------------------------------------------------- once more, and out
  fs.writeFileSync(path.join(data, 'store/audio-engine.json'), JSON.stringify({ engine: 'builtin' }))
  s = await start()
  x = await now(s.win)
  check('the next start: signed in, Glass, the song from before', x.signedIn && x.theme === 'glass' && x.index === next.index && x.songs === was.songs, JSON.stringify({ ...x, token: 'hidden' }))
  await close(s.app)
  const un = path.join(folder(), 'Uninstall Rimelight.exe')
  check('the uninstaller is there', fs.existsSync(un))
  const where = folder()
  spawnSync(un, ['/S'])
  check('uninstalled: the program is gone, the settings stay', Boolean(await until(() => installed().length === 0 && !fs.existsSync(path.join(where, 'Rimelight.exe')), 60_000, 1000)) && fs.existsSync(file))
  server.close()
} catch (e) {
  check('windows/check.mjs', false, String(e.stack ?? e).split('\n').slice(0, 5).join(' '))
  desktop('stopped-here')
}
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
