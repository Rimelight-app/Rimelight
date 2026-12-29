// A Navidrome of the script's own, with a copy of the small library that it
// may change: add, tag and delete songs, scan, likes "from the phone", other
// users. Needs the rig's navidrome program and music (setup.sh).
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export async function ownServer({ rig, dir, port, music }) {
  const program = path.join(rig, 'nd/navidrome')
  if (!fs.existsSync(program)) throw new Error(`no ${program}: run setup.sh first`)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true })
  const folder = path.join(dir, 'music')
  fs.cpSync(music ?? path.join(rig, 'music'), folder, { recursive: true, dereference: true })
  fs.writeFileSync(
    path.join(dir, 'navidrome.toml'),
    `MusicFolder = "${folder}"
DataFolder = "${path.join(dir, 'data')}"
Address = "127.0.0.1"
Port = ${port}
LogLevel = "error"
EnableInsightsCollector = false
DevAutoCreateAdminPassword = "test1234"
Scanner.Schedule = "0"
Scanner.WatcherWait = "0"
`,
  )
  const url = `http://127.0.0.1:${port}`
  let child = null
  /** As a user of the server: the phone, or somebody else. */
  const api = async (what, params = {}, user = 'admin') => {
    const q = new URLSearchParams({ u: user, p: 'test1234', v: '1.16.1', c: 'phone', f: 'json' })
    for (const [k, v] of Object.entries(params)) for (const x of [v].flat()) q.append(k, String(x))
    const r = await fetch(`${url}/rest/${what}?${q}`)
    const a = (await r.json())['subsonic-response']
    if (a.status !== 'ok') throw new Error(`${what}: ${a.error?.message}`)
    return a
  }
  const start = async () => {
    child = spawn(program, ['--configfile', path.join(dir, 'navidrome.toml')], { stdio: 'ignore' })
    for (let i = 0; i < 100; i++) {
      if (await api('ping').then(() => true, () => false)) return
      await sleep(200)
    }
    throw new Error('the server did not start')
  }
  const stop = async () => {
    const old = child
    child = null
    if (!old) return
    const gone = new Promise((r) => old.once('exit', r))
    const timer = setTimeout(() => old.kill('SIGKILL'), 5000)
    old.kill('SIGTERM')
    await gone
    clearTimeout(timer)
  }
  /**
   * A full scan from now on. The server also scans by itself two seconds after
   * its start, and it answers "ok" to a request that comes during a scan, and
   * forgets it: so nothing may be running when ours is asked for.
   */
  const scan = async () => {
    const status = async () => (await api('getScanStatus')).scanStatus
    const end = Date.now() + 30_000
    let last
    while (Date.now() < end) {
      const before = await status()
      if (before.scanning) {
        await sleep(50)
        continue
      }
      last = await api('startScan', { fullScan: true })
      for (const t = Date.now(); Date.now() - t < 10_000; await sleep(100)) {
        const s = await status()
        last = s
        if (!s.scanning && s.lastScan !== before.lastScan) return s
        // Nothing has begun: asked at the wrong moment after all.
        if (!s.scanning && Date.now() - t > 2000) break
      }
    }
    throw new Error(`the scan did not end: ${JSON.stringify(last)}`)
  }
  /** A song file with these tags, made from another one. */
  const song = (from, to, tags) => {
    const target = path.join(folder, to)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    const meta = Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`])
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(folder, from), '-map', '0:a', '-c', 'copy', ...meta, target])
  }
  /** Another user of the same server (its own API, as admin). */
  const user = async (name) => {
    const { token } = await (await fetch(`${url}/auth/login`, { method: 'POST', body: JSON.stringify({ username: 'admin', password: 'test1234' }) })).json()
    const r = await fetch(`${url}/api/user`, {
      method: 'POST',
      headers: { 'x-nd-authorization': `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ userName: name, name, password: 'test1234', isAdmin: false }),
    })
    if (!r.ok) throw new Error(`user: ${r.status} ${await r.text()}`)
  }
  /**
   * A new server reads its music by itself, and nothing has changed since: the
   * end of that is enough. (Asked for another scan right behind it, it said
   * "ok" and did nothing, now and then for half a minute.)
   */
  const firstScan = async () => {
    for (const end = Date.now() + 15_000; Date.now() < end; await sleep(100)) {
      const s = (await api('getScanStatus')).scanStatus
      if (!s.scanning && s.lastScan && s.count > 0) return s
    }
    return scan()
  }
  await start()
  await firstScan()
  return { url, folder, dir, api, start, stop, scan, song, user }
}
