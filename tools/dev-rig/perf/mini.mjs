// What the mini player costs (0.8.1): how long it takes to come, the memory it
// adds, and the processor's work while it shows a playing song. On X11, where
// its window belongs to the app; on GNOME it is a program of its own.
// Usage (from tools/dev-rig): perf/xrun.sh node perf/mini.mjs
//   BUILDS="old=/path/a new=/path/b"  several builds in turn; N rounds; THEME
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { openMini, until } from '../lib/mini.mjs'
import { api, launch, RIG, sleep } from './lib.mjs'

const N = Number(process.env.N ?? 3)
const builds = (process.env.BUILDS ?? `app=${process.env.RIMELIGHT_APP ?? path.resolve('../..')}`).split(' ').map((b) => b.split('='))
const median = (l) => [...l].sort((a, b) => a - b)[l.length >> 1]

/** Every process of the app: memory in MB, processor time in seconds. */
function use(root) {
  const all = execFileSync('ps', ['-eo', 'pid,ppid']).toString().trim().split('\n').slice(1).map((l) => l.trim().split(/\s+/).map(Number))
  const mine = [root]
  for (const id of mine) for (const [p, pp] of all) if (pp === id && !mine.includes(p)) mine.push(p)
  let mb = 0
  let cpu = 0
  for (const p of mine)
    try {
      mb += Number(fs.readFileSync(`/proc/${p}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+)/m)[1]) / 1024
      const s = fs.readFileSync(`/proc/${p}/stat`, 'utf8').split(') ')[1].split(' ')
      cpu += (Number(s[11]) + Number(s[12])) / 100
    } catch {
      // It has just gone.
    }
  return { mb, cpu }
}
const share = async (root, seconds) => {
  const a = use(root)
  const t = performance.now()
  await sleep(seconds * 1000)
  return ((use(root).cpu - a.cpu) / ((performance.now() - t) / 1000)) * 100
}

const songs = (await api('search3', { query: process.env.SONGS ?? '', songCount: 200, albumCount: 0, artistCount: 0 })).searchResult3.song
const long = [...songs].sort((a, b) => b.duration - a.duration).slice(0, 10)
const found = {}
for (let round = 0; round < N; round++)
  for (const [name, dir] of round % 2 ? [...builds].reverse() : builds) {
    const s = await launch({ appDir: dir, userData: path.join(RIG, `userdata-mini-${name}`), fresh: round === 0, size: [1300, 820] })
    const root = s.app.process().pid
    await s.win.evaluate(([l, theme]) => {
      if (theme) window.__cp.theme.getState().setTheme(theme)
      const a = window.__cp.player.getState().actions
      a.setSongList(l, 0)
      a.setPlayingState(true)
    }, [long, process.env.THEME])
    await sleep(20_000)
    const r = { alone: use(root).mb }
    await s.app.evaluate(({ app }) => {
      globalThis.__mini = { shown: 0, sent: 0 }
      app.on('browser-window-created', (_, w) => {
        w.once('show', () => {
          globalThis.__mini.shown = Date.now()
        })
        const { send } = w.webContents
        w.webContents.send = (...args) => {
          globalThis.__mini.sent++
          return send.apply(w.webContents, args)
        }
      })
    })
    const times = []
    let mini
    for (let i = 0; i < 8; i++) {
      let at = 0
      mini = await openMini(s, async () => {
        at = await s.win.evaluate(() => {
          window.api.mini.toggle()
          return Date.now()
        })
      })
      times.push((await s.app.evaluate(() => globalThis.__mini.shown)) - at)
      if (i === 0) r.bytes = await mini.evaluate(() => performance.getEntriesByType('resource').filter((e) => /\.js/.test(e.name)).length)
      if (i === 7) break
      await sleep(1200)
      await s.win.evaluate(() => window.api.mini.toggle())
      await until(() => mini.isClosed())
      await sleep(1200)
    }
    r.first = times[0]
    r.open = median(times.slice(1))
    await sleep(15_000)
    const before = await s.app.evaluate(() => globalThis.__mini.sent)
    r.cpu = await share(root, 25)
    r.messages = (await s.app.evaluate(() => globalThis.__mini.sent)) - before
    r.adds = use(root).mb - r.alone
    await s.win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
    await sleep(3000)
    r.paused = await share(root, 10)
    await s.close()
    for (const k in r) ((found[name] ??= {})[k] ??= []).push(r[k])
    console.log(name, Object.entries(r).map(([k, v]) => `${k} ${v.toFixed(1)}`).join('  '))
  }
for (const name in found) console.log('RESULT', name, Object.entries(found[name]).map(([k, v]) => `${k} ${median(v).toFixed(1)}`).join('  '))
