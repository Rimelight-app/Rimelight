// Signing in (0.8.0).
//   A. Does Navidrome ever need the password sign-in 0.7.5 fell back to? Asks
//      a real Navidrome with users whose names and passwords are awkward:
//      the token has to work every time. (Before the mode was removed.)
//   B. The sign-in page: Navidrome is let in; another kind of server, a wrong
//      password and no server each get their own clear message.
//   C. Somebody already signed in to another kind of server is told so at the
//      start, and the sign-in is kept. A Navidrome server saved as "subsonic"
//      (one failed request was enough for that in 0.7.5) is not accused.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-sign-in.mjs   ONLY=A|B|C
import crypto from 'node:crypto'
import http from 'node:http'
import path from 'node:path'
import { launch, ND, RIG, sleep } from './perf/lib.mjs'

const ONLY = process.env.ONLY ?? 'ABC'
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const SALT = '40n50kuPl4y3r'
const md5 = (s) => crypto.createHash('md5').update(s, 'utf8').digest('hex')

// ---------------------------------------------------------------- A
if (ONLY.includes('A')) {
  const login = await (await fetch(`${ND}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'test1234' }) })).json()
  const admin = { 'content-type': 'application/json', 'x-nd-authorization': `Bearer ${login.token}` }
  const ask = async (user, how, endpoint = 'ping') => {
    const q = new URLSearchParams({ u: user, v: '1.16.1', c: 'rig', f: 'json', ...how })
    const r = (await (await fetch(`${ND}/rest/${endpoint}?${q}`)).json())['subsonic-response']
    return r.status === 'ok'
  }
  const people = [
    ['plain', 'test1234'],
    ['spaces', ' a b  c '],
    ['symbols', '&=+%?#"\'\\/<>{}|~`'],
    ['cyrillic', 'Парола-Щъркел-2026'],
    ['accents', 'Pässwörd-ñ-ø-ß'],
    ['emoji', '🎧música🎶'],
    ['long', 'x'.repeat(200)],
    ['one', 'x'],
    ['like-hex', 'enc:41424344'],
    ['Име', 'парола'],
  ]
  let token = 0
  const refused = []
  for (const [name, password] of people) {
    const made = await fetch(`${ND}/api/user`, { method: 'POST', headers: admin, body: JSON.stringify({ userName: `rig-${name}`, name, password, isAdmin: false }) })
    const user = await made.json().catch(() => ({}))
    const user2 = `rig-${name}`
    const how = { t: md5(password + SALT), s: SALT }
    const ok = (await ask(user2, how)) && (await ask(user2, how, 'getMusicFolders')) && !(await ask(user2, { t: md5(`${password}!${SALT}`), s: SALT }))
    if (ok) token++
    else refused.push(name)
    // A changed password counts at once.
    if (user.id) {
      const next = `${password}-2`
      await fetch(`${ND}/api/user/${user.id}`, { method: 'PUT', headers: admin, body: JSON.stringify({ ...user, userName: user2, name, password: next, isAdmin: false }) })
      if (!(await ask(user2, { t: md5(next + SALT), s: SALT }))) refused.push(`${name} (changed)`)
      await fetch(`${ND}/api/user/${user.id}`, { method: 'DELETE', headers: admin })
    } else refused.push(`${name}: not created, ${made.status}`)
  }
  check('Navidrome takes the token for every user, also after a new password; the password sign-in is never needed', token === people.length && !refused.length, `${token} of ${people.length}${refused.length ? `; refused: ${refused.join(', ')}` : ''}`)
}

/** A stand-in for another Subsonic server. */
const other = (body) =>
  new Promise((res) => {
    const server = http.createServer((req, r) => {
      r.setHeader('access-control-allow-origin', '*')
      r.setHeader('content-type', 'application/json')
      r.end(JSON.stringify({ 'subsonic-response': { status: 'ok', version: '1.15.0', ...body } }))
    })
    server.listen(0, '127.0.0.1', () => res({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }))
  })

// ---------------------------------------------------------------- B
if (ONLY.includes('B')) {
  const gonic = await other({ type: 'gonic' })
  const nameless = await other({})
  const s = await launch({ userData: path.join(RIG, 'userdata-sign-in'), fresh: true, login: false, size: [1440, 900] })
  const { win } = s
  await sleep(2000)
  const attempt = async (url, user = 'admin', password = 'test1234') => {
    await win.fill('input[name="url"]', url)
    await win.fill('input[name="username"]', user)
    await win.fill('input[name="password"]', password)
    await win.keyboard.press('Enter')
    for (let i = 0; i < 80; i++) {
      await sleep(150)
      if (!(await win.locator('input[name="url"]').count())) return 'in'
      const p = win.locator('[data-testid=login-problem]')
      if ((await p.count()) && !(await win.locator('button[type=submit][disabled]').count())) return (await p.innerText()).trim()
    }
    return 'nothing'
  }
  const g = await attempt(gonic.url)
  check('sign-in: another server is named and refused', /Gonic/.test(g) && /Navidrome only/.test(g), g)
  const n = await attempt(nameless.url)
  check('sign-in: … also one that gives no name', /not Navidrome/.test(n), n)
  const w = await attempt(ND, 'admin', 'wrong')
  check('sign-in: a wrong password', /username or password/.test(w), w)
  const d = await attempt('http://127.0.0.1:9')
  check('sign-in: no answer', /doesn.t answer/.test(d), d)
  const typed = await win.inputValue('input[name="username"]')
  check('sign-in: what was typed stays', typed === 'admin', typed)
  const ok = await attempt(ND)
  check('sign-in: Navidrome lets you in', ok === 'in', ok)
  await sleep(2500)
  check('sign-in: no notice for Navidrome', (await win.locator('[data-testid=wrong-server]').count()) === 0)
  // A server added in Settings gets the same check.
  await win.evaluate(() => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const st = window.__cp.app.getState().settings
    st.setCurrentPage('servers')
    st.setOpenDialog(true)
  })
  await sleep(1000)
  await win.locator('[role=dialog] button', { hasText: /Add/ }).first().click()
  await sleep(400)
  await win.locator('[role=dialog] input[placeholder*="4533"]').fill(gonic.url)
  await win.locator('[role=dialog] input[autocomplete=username]').fill('admin')
  await win.locator('[role=dialog] input[type=password]').fill('test1234')
  await win.keyboard.press('Enter')
  await sleep(1500)
  const a = await win.locator('[role=dialog] [role=alert]').innerText().catch(() => '')
  check('Settings: another server is refused, too', /Navidrome only/.test(a), a)
  check('sign-in: no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
  await s.close()
  gonic.close()
  nameless.close()
}

// ---------------------------------------------------------------- C
if (ONLY.includes('C')) {
  const gonic = await other({ type: 'gonic', musicFolders: { musicFolder: [] } })
  const s = await launch({ userData: path.join(RIG, 'userdata-sign-in-2'), fresh: true, size: [1440, 900] })
  const { win } = s
  const change = (patch) =>
    win.evaluate((p) => window.__cp.app.setState((st) => {
        Object.assign(st.data, p)
      }), patch)
  await change({ serverType: 'subsonic' })
  await sleep(300)
  await win.reload()
  await sleep(4000)
  const kind = await win.evaluate(() => window.__cp.app.getState().data.serverType)
  check('start: Navidrome saved as "subsonic" is asked again and gets no notice', kind === 'navidrome' && (await win.locator('[data-testid=wrong-server]').count()) === 0, kind)
  await change({ url: gonic.url, serverType: 'subsonic' })
  await sleep(300)
  await win.reload()
  await sleep(4000)
  const box = win.locator('[data-testid=wrong-server]')
  const text = (await box.count()) ? (await box.innerText()).replace(/\n/g, ' ') : ''
  check('start: somebody signed in to another server is told so', /Gonic/.test(text) && /kept/.test(text), text)
  const data = await win.evaluate(() => {
    const d = window.__cp.app.getState().data
    return { url: d.url, user: d.username, token: d.password.length, on: d.isServerConfigured }
  })
  check('start: the sign-in is kept', data.url === gonic.url && data.user === 'admin' && data.token === 32 && data.on)
  gonic.close()
  await sleep(300)
  await win.reload()
  await sleep(4000)
  check('start: without an answer nothing is claimed', (await box.count()) === 0)
  await s.close()
}
process.exit(failed ? 1 : 0)
