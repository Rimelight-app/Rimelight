// Sign-ins in the system's safe storage (0.8.0), in the app and with a real
// keyring (gnome-keyring, one of its own in a temporary folder):
//   - without a keyring everything is as in 0.7.5, and Settings says so
//   - such a profile, started with a keyring: the sign-in moves, nobody has to
//     sign in again, and no file of the profile holds the token any more
//     (what Chromium keeps for a while is reported)
//   - a locked keyring: the password in time, late, or not at all
//   - two addresses, switching, signing out
// The rules alone: sign-ins-unit.mjs.
// Usage (from tools/dev-rig, either library): perf/xrun.sh node e2e-safe-storage.mjs
// Needs gnome-keyring, dbus-x11 and xdotool.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launch, ND, RIG, sleep } from './perf/lib.mjs'

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
if (spawnSync('which', ['gnome-keyring-daemon']).status || spawnSync('which', ['xdotool']).status) {
  console.log('FAIL  gnome-keyring-daemon and xdotool are needed')
  process.exit(1)
}

// ---------------------------------------------------------------- a keyring
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rimelight-keyring-'))
const SECRET = 'keyring-password'
let daemon = null
/** `open`: unlocked with its password, or locked until somebody types it. */
async function keyring(open) {
  daemon?.kill()
  await sleep(400)
  daemon = spawn('gnome-keyring-daemon', ['--foreground', '--replace', '--components=secrets', ...(open ? ['--unlock'] : [])], {
    env: { ...process.env, HOME: home, XDG_DATA_HOME: path.join(home, 'data'), XDG_RUNTIME_DIR: home },
    stdio: ['pipe', 'ignore', 'ignore'],
  })
  daemon.stdin.end(open ? SECRET : '')
  await sleep(1200)
}
// The window that asks for the password is started by the session bus. Until it
// knows the screen, a keyring can ask nobody: like a computer without one.
const showQuestions = () =>
  execFileSync('dbus-update-activation-environment', ['DISPLAY', ...(process.env.XAUTHORITY ? ['XAUTHORITY'] : [])], { stdio: 'ignore' })
const question = () => {
  const r = spawnSync('xdotool', ['search', '--name', 'Unlock Login Keyring'], { encoding: 'utf8' })
  return r.stdout.trim().split('\n').filter(Boolean).pop()
}
async function waitForQuestion(ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    const w = question()
    if (w) return w
  }
  return null
}
const typePassword = async () => {
  await sleep(500)
  execFileSync('xdotool', ['type', '--delay', '40', SECRET])
  execFileSync('xdotool', ['key', 'Return'])
}

// ---------------------------------------------------------------- the app
const userData = path.join(RIG, 'userdata-safe-storage')
const box = path.join(userData, 'store', 'sign-ins.json')
const start = async (more = {}) => {
  const s = await launch({ userData, fresh: false, login: false, size: [1440, 900], ...more })
  await sleep(more.settle ?? 2500)
  await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false)).catch(() => {})
  return s
}
const now = (win) =>
  win.evaluate(() => {
    const d = window.__cp.app.getState().data
    const read = (k) => JSON.parse(localStorage.getItem(k) ?? 'null')?.state
    return {
      form: Boolean(document.querySelector('input[name="url"]')),
      url: document.querySelector('input[name="url"]')?.value ?? d.url,
      user: document.querySelector('input[name="username"]')?.value ?? d.username,
      token: d.password,
      covers: document.querySelectorAll('#main-scroll-area img').length,
      saved: [read('app_store')?.data?.password, ...(read('clearplay_servers')?.servers ?? []).map((x) => x.password)],
      locked: document.querySelector('[data-testid=login-locked]')?.textContent ?? null,
      queue: window.__cp.player.getState().songlist.currentList.length,
    }
  })
const kept = async (win) => {
  await win.evaluate(() => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage('servers')
    st.setOpenDialog(true)
  })
  const el = win.locator('[data-testid=sign-ins-kept]')
  await el.waitFor({ timeout: 5000 }).catch(() => {})
  const text = (await el.count()) ? await el.textContent() : ''
  if (process.env.SHOTS) await win.screenshot({ path: path.join(process.env.SHOTS, `kept-${Date.now()}.png`) })
  await win.evaluate(() => window.__cp.app.getState().settings.setOpenDialog(false))
  await sleep(500)
  return text
}
/** Files of the profile that hold the token as text. */
const holds = (token) => {
  const found = []
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) {
        const data = fs.readFileSync(p)
        // Its database keeps texts as UTF-16 or Latin-1.
        if (data.includes(token) || data.includes(Buffer.from(token, 'utf16le'))) found.push(path.relative(userData, p))
      }
    }
  }
  walk(userData)
  return found
}
const signIn = async (win) => {
  await win.fill('input[name="url"]', ND)
  await win.fill('input[name="username"]', 'admin')
  await win.fill('input[name="password"]', 'test1234')
  await win.keyboard.press('Enter')
  await win.locator('#main-scroll-area').waitFor({ timeout: 20_000 })
  await sleep(1500)
}

let s
try {
  // ---- without a keyring
  fs.rmSync(userData, { recursive: true, force: true })
  s = await start({ fresh: true })
  await signIn(s.win)
  let x = await now(s.win)
  const token = x.token
  check('no keyring: signed in, saved as in 0.7.5', /^[0-9a-f]{32}$/.test(token) && x.saved[0] === token && !fs.existsSync(box))
  let text = await kept(s.win)
  check('no keyring: Settings says that sign-ins are not protected', /not protected.*no keyring/.test(text), text)
  await s.close()

  // ---- the move
  showQuestions()
  await keyring(true)
  s = await start()
  x = await now(s.win)
  check('with a keyring: still signed in, Home shows covers', !x.form && x.token === token && x.covers > 3, `${x.covers} covers`)
  check('the old copies are gone, the protected file is there', x.saved.every((p) => p === '') && x.saved.length >= 2 && fs.existsSync(box), JSON.stringify(x.saved))
  const file = fs.readFileSync(box, 'utf8')
  check('the file is protected by the keyring and holds no token as text', Buffer.from(JSON.parse(file).box, 'base64').subarray(0, 3).toString() === 'v11' && !file.includes(token))
  text = await kept(s.win)
  check('Settings says where they are now', /safe storage/.test(text), text)
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
  await s.close()

  // ---- the next start
  const t0 = Date.now()
  s = await start({ settle: 0 })
  await s.win.waitForFunction(() => window.__cp?.app.getState().data.password, null, { timeout: 10_000 })
  const ms = await s.win.evaluate(() => performance.getEntriesByType('resource').find((e) => /\/rest\//.test(e.name))?.startTime ?? performance.now())
  await sleep(3000)
  x = await now(s.win)
  check('the next start is signed in', !x.form && x.token === token && x.covers > 3, `first request ${Math.round(ms)} ms after the page started, ${Date.now() - t0} ms in all`)
  await s.close()
  // Not hidden: the addresses of covers in Chromium's cache have it (that is
  // how a Subsonic server is asked), and its database keeps what was written
  // over until it tidies up.
  const by = {}
  for (const f of holds(token)) by[f.split(path.sep)[0]] = (by[f.split(path.sep)[0]] ?? 0) + 1
  console.log(`      Chromium's own files that hold the token as text: ${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`)
  check('nothing Rimelight writes itself holds the token', !holds(token).some((f) => /^(store|library|local-library)/.test(f)))

  // ---- locked: the password in time
  await keyring(false)
  let starting = start({ settle: 0 })
  let w = await waitForQuestion()
  check('locked: the system asks for its password', Boolean(w))
  await typePassword()
  s = await starting
  await sleep(4000)
  x = await now(s.win)
  check('locked, password typed at once: signed in', !x.form && x.token === token, JSON.stringify([x.form, x.locked]))
  await s.close()

  // ---- locked: late
  await keyring(false)
  starting = start({ settle: 0 })
  w = await waitForQuestion()
  s = await starting
  await s.win.locator('[data-testid=login-locked]').waitFor({ timeout: 15_000 }).catch(() => {})
  x = await now(s.win)
  check('locked, nobody answers: the sign-in page after a moment, with address and name', x.form && x.url === ND && x.user === 'admin' && /locked/.test(x.locked ?? ''), JSON.stringify([x.url, x.user, x.locked]))
  if (process.env.SHOTS) await s.win.screenshot({ path: path.join(process.env.SHOTS, 'locked.png') })
  check('the protected file stays as it was', fs.existsSync(box))
  if (w) spawnSync('xdotool', ['windowactivate', '--sync', w])
  await typePassword()
  await s.win.waitForFunction(() => window.__cp?.app.getState().data.password && !document.querySelector('input[name="url"]'), null, { timeout: 15_000 }).catch(() => {})
  await sleep(2500)
  x = await now(s.win)
  check('the password comes late: Rimelight goes on signed in by itself', !x.form && x.token === token && x.covers > 3, JSON.stringify([x.form, x.covers]))
  await s.close()

  // ---- locked: refused, and signed in by hand
  await keyring(false)
  starting = start({ settle: 0 })
  w = await waitForQuestion()
  await sleep(400)
  spawnSync('xdotool', ['key', 'Escape'])
  s = await starting
  // Refused once, some keyrings ask again.
  for (let i = 0; i < 4; i++) {
    await sleep(700)
    if (question()) spawnSync('xdotool', ['key', 'Escape'])
  }
  await s.win.locator('input[name="password"]').waitFor({ timeout: 15_000 })
  const boxWas = fs.readFileSync(box, 'utf8')
  await signIn(s.win)
  x = await now(s.win)
  check('refused: signing in by hand works', !x.form && x.token === token && x.covers > 3)
  check('… kept as in 0.7.5 until the keyring opens', x.saved[0] === token && fs.readFileSync(box, 'utf8') === boxWas)
  text = await kept(s.win)
  check('… and Settings says why', /locked/.test(text), text)
  await s.close()
  await keyring(true)
  s = await start()
  x = await now(s.win)
  check('the next start with the keyring: protected again', !x.form && x.saved.every((p) => p === '') && x.token === token, JSON.stringify(x.saved))

  // ---- a second address, switching, signing out
  const other = ND.replace('127.0.0.1', 'localhost')
  await s.win.evaluate(() => {
    const st = window.__cp.app.getState().settings
    st.setCurrentPage('servers')
    st.setOpenDialog(true)
  })
  await s.win.getByRole('button', { name: 'Add server' }).click()
  await s.win.getByRole('textbox', { name: 'Server address' }).fill(other)
  await s.win.getByRole('textbox', { name: 'Username' }).fill('admin')
  await s.win.getByRole('textbox', { name: 'Password' }).fill('test1234')
  await s.win.getByRole('button', { name: 'Check and save' }).click()
  await s.win.getByRole('button', { name: 'Use', exact: true }).waitFor({ timeout: 10_000 })
  await sleep(500)
  x = await now(s.win)
  check('another address is saved without its token in the old place', x.saved.length === 3 && x.saved.every((p) => p === ''), JSON.stringify(x.saved))
  await s.win.getByRole('button', { name: 'Use', exact: true }).click()
  await sleep(4500)
  x = await now(s.win)
  check('switching to it: signed in', !x.form && x.token === token && (await s.win.evaluate(() => window.__cp.app.getState().data.url)) === other && x.covers > 3)
  await s.close()
  s = await start()
  x = await now(s.win)
  check('the next start is on it, signed in', !x.form && x.token === token && (await s.win.evaluate(() => window.__cp.app.getState().data.url)) === other)
  await s.win.evaluate((u) => {
    const { servers, remove } = window.__cp.servers.getState()
    for (const one of servers) if (one.url !== u) remove(one.id)
  }, '')
  await s.win.evaluate(() => window.__cp.app.getState().actions.removeConfig())
  await sleep(1200)
  check('signed out everywhere: the file is gone', !fs.existsSync(box))
  await s.close()
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
  await s?.close()
} finally {
  daemon?.kill()
  fs.rmSync(home, { recursive: true, force: true })
}
process.exit(failed ? 1 : 0)
