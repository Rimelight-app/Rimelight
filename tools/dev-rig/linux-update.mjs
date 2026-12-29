// The update on Linux (0.8.1): a released AppImage finds this build, as a user
// does it, replaces itself and starts again; settings, queue, position and
// sign-in stay. Its updates come from a server in here instead of GitHub.
// GitHub runs it with every push (job "linux update", 0.8.2). By hand (from
// tools/dev-rig, rig's server running):
//   OLD=<released>.AppImage NEW=<dist with latest-linux.yml> RIG=<rig>
//   perf/xrun.sh node linux-update.mjs
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { _electron as electron } from 'playwright-core'

const { OLD, NEW, RIG } = process.env
const ND = process.env.ND ?? 'http://127.0.0.1:4533'
const VERSION = fs.readFileSync(path.join(NEW, 'latest-linux.yml'), 'utf8').match(/^version: (.+)$/m)[1]
const FROM = path.basename(OLD).match(/v(\d+\.\d+\.\d+)/)[1]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`)
  if (!ok) failed++
}
const until = async (fn, ms) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) {
    const x = await fn()
    if (x) return x
  }
  return null
}
const hash = (f) => createHash('sha512').update(fs.readFileSync(f)).digest('base64')

const work = path.join(RIG, 'linux-update')
fs.rmSync(work, { recursive: true, force: true })
fs.mkdirSync(path.join(work, 'home'), { recursive: true })
const mine = path.join(work, path.basename(OLD))
fs.copyFileSync(OLD, mine)
fs.chmodSync(mine, 0o755)
const unpack = (file, name) => {
  spawnSync(file, ['--appimage-extract'], { cwd: work, stdio: 'ignore' })
  fs.renameSync(path.join(work, 'squashfs-root'), path.join(work, name))
  return path.join(work, name)
}

const asked = []
const server = http.createServer((req, res) => {
  const name = decodeURIComponent(path.basename(req.url.split('?')[0]))
  asked.push(`${name} ${req.headers.range ?? ''}`)
  const file = path.join(NEW, name)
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
await new Promise((r) => server.listen(8898, '127.0.0.1', r))

// Without FUSE it unpacks itself; as root Chromium starts only without its sandbox.
const env = { ...process.env, HOME: path.join(work, 'home'), XDG_CONFIG_HOME: path.join(work, 'home/.config'), RIMELIGHT_E2E: '1', APPIMAGE_EXTRACT_AND_RUN: '1', ELECTRON_DISABLE_SANDBOX: '1' }
async function start(dir) {
  const app = await electron.launch({ executablePath: path.join(dir, 'rimelight'), args: ['--no-sandbox', '--disable-gpu-sandbox'], env: { ...env, APPIMAGE: mine, APPDIR: dir }, timeout: 60_000 })
  const win = await app.firstWindow()
  await win.waitForLoadState('domcontentloaded')
  await until(() => win.evaluate(() => Boolean(window.__cp)).catch(() => false), 20_000)
  await sleep(3000)
  return { app, win }
}
const now = (win) =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    const e = p.playerState.audioPlayerRef
    return {
      signedIn: !document.querySelector('input[name="url"]'),
      songs: p.songlist.currentList.map((s) => s.id).join('|'),
      index: p.songlist.currentSongIndex,
      at: p.playerProgress.progress,
      sounds: Boolean(e && !e.paused),
      t: e?.currentTime ?? -1,
      volume: p.playerState.volume,
      theme: window.__cp.theme.getState().theme,
      backdrop: window.__cp.settings.getState().backdrop,
    }
  })
const act = (win, name, ...args) => win.evaluate(({ name, args }) => window.__cp.player.getState().actions[name](...args), { name, args })

/** The app's window: its place and size, after `to` was asked for. */
const bounds = (app, to) =>
  app.evaluate(({ BrowserWindow, webContents }, to) => {
    const w = webContents.getAllWebContents().filter((c) => !/mini\.html/.test(c.getURL())).map((c) => BrowserWindow.fromWebContents(c)).find(Boolean)
    if (to) w.setBounds(to)
    return w.getBounds()
  }, to)
/** Neither the first window's size nor its place (0.8.2 has other ones). */
const MINE = { x: 62, y: 44, width: 1120, height: 700 }

try {
  const old = unpack(mine, 'old')
  const from = path.join(old, 'resources/app-update.yml')
  console.log(fs.readFileSync(from, 'utf8').replaceAll('\n', ' '))
  fs.writeFileSync(from, 'provider: generic\nurl: http://127.0.0.1:8898/\nuseMultipleRangeRequest: false\nupdaterCacheDirName: rimelight-updater\n')
  const s = await start(old)
  check(`the released ${FROM} starts`, (await s.app.evaluate(({ app }) => app.getVersion())) === FROM)
  await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
  await s.win.fill('input[name="url"]', ND)
  await s.win.fill('input[name="username"]', 'admin')
  await s.win.fill('input[name="password"]', 'test1234')
  await s.win.keyboard.press('Enter')
  await until(async () => (await now(s.win)).signedIn, 20_000)
  const q = new URLSearchParams({ u: 'admin', p: 'test1234', v: '1.16.1', c: 'check', f: 'json', query: '', songCount: '60', albumCount: '0', artistCount: '0' })
  const songs = (await (await fetch(`${ND}/rest/search3?${q}`)).json())['subsonic-response'].searchResult3.song.filter((x) => x.duration > 40).slice(0, 6)
  await act(s.win, 'setSongList', songs, 2)
  await act(s.win, 'setVolume', 37)
  await s.win.evaluate(() => {
    window.__cp.theme.getState().setTheme('liquid-glass')
    window.__cp.settings.getState().set({ backdrop: 'vivid' })
  })
  await bounds(s.app, MINE)
  await act(s.win, 'setPlayingState', true)
  await until(async () => (await now(s.win)).t > 1, 15_000)
  await s.win.evaluate(() => {
    window.__cp.player.getState().playerState.audioPlayerRef.currentTime = 20
  })
  await sleep(2000)
  await act(s.win, 'setPlayingState', false)
  await sleep(6000)
  const was = await now(s.win)
  check(`${FROM}: signed in, plays, paused at 20 s`, was.signedIn && was.at >= 20 && was.index === 2, was)

  await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(true))
  const dialog = s.win.locator('.cp-update-dialog')
  const offers = await dialog.waitFor({ timeout: 20_000 }).then(() => true, () => false)
  const words = (await dialog.innerText().catch(() => '')).replaceAll('\n', ' ')
  check(`${FROM} offers ${VERSION}`, offers && words.includes(VERSION), words.slice(0, 90))
  const process0 = s.app.process()
  const ended = new Promise((r) => process0.once('exit', () => r(true)))
  await dialog.locator('button[type=submit]').click()
  check('it downloads it and ends', Boolean(await Promise.race([ended, sleep(180_000).then(() => false)])), `${asked.length} requests`)
  await sleep(12_000)
  const file = fs.readdirSync(work).find((f) => f.endsWith('.AppImage'))
  const want = fs.readdirSync(NEW).find((f) => f.endsWith('.AppImage'))
  check('the file is the new one, byte for byte', hash(path.join(work, file)) === hash(path.join(NEW, want)), file)
  const runs = execFileSync('ps', ['-ww', '-eo', 'pid,args']).toString().split('\n').filter((l) => /appimage_extracted_\w+\/rimelight|\.mount_\w+\/rimelight/.test(l) && !/--type=/.test(l))
  check('and it started by itself', runs.length === 1, runs)
  for (const l of runs) process.kill(Number(l.trim().split(/\s+/)[0]), 'SIGTERM')
  await sleep(4000)

  const fresh = unpack(path.join(work, file), 'new')
  const n = await start(fresh)
  const info = await n.app.evaluate(({ app }) => [app.getVersion(), app.getPath('userData')])
  check('the new one uses the same folder', info[0] === VERSION && info[1].startsWith(path.join(work, 'home')), info)
  const x = await now(n.win)
  check('signed in, queue, position, volume, theme, background as before', ['signedIn', 'songs', 'index', 'volume', 'theme', 'backdrop'].every((k) => x[k] === was[k]) && Math.abs(x.at - was.at) <= 1, x)
  const stands = await bounds(n.app)
  check('the window has the size and the place it had', Object.keys(MINE).every((k) => Math.abs(stands[k] - MINE[k]) <= 1), stands)
  await act(n.win, 'setPlayingState', true)
  const on = await until(async () => { const y = await now(n.win); return y.sounds && y.t > was.at + 1.5 && y }, 15_000)
  check('Play goes on from there', Boolean(on), on ?? (await now(n.win)))
  await n.win.keyboard.press('Control+m')
  check('Ctrl+M opens the mini player', Boolean(await until(() => n.app.windows().some((w) => /mini\.html/.test(w.url())), 10_000)))
  await n.app.close()
} catch (e) {
  check('linux-update.mjs', false, String(e.stack ?? e).split('\n').slice(0, 4).join(' '))
}
server.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
