// Rimelight minimized for a long time with the mini player open (0.8.1):
// songs end and follow each other, both windows agree, the server hears of
// every play. Chromium slows the timers of a hidden window down after five
// minutes, so it takes ten. By hand before a release (from tools/dev-rig):
//   ENGINE=html|mpv MINUTES=10 perf/xrun.sh node e2e-mini-long.mjs
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { openMini } from './lib/mini.mjs'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const engine = process.env.ENGINE ?? 'html'
const minutes = Number(process.env.MINUTES ?? 10)
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${engine}: ${name}${detail !== '' ? `  (${JSON.stringify(detail)})` : ''}`)
  if (!ok) failed++
}
const songs = (await api('search3', { query: '', songCount: 300, albumCount: 0, artistCount: 0 })).searchResult3.song.filter((s) => s.duration >= 15 && s.duration <= 70).slice(0, 80)
const s = await launch({ engine, userData: path.join(RIG, `userdata-long-${engine}`), fresh: true, size: [1300, 820] })
const { win } = s
/** Every process of the app: its processor time (s) and memory (PSS, MB). */
const cost = () => {
  const all = execFileSync('ps', ['-eo', 'pid,ppid']).toString().trim().split('\n').slice(1).map((l) => l.trim().split(/\s+/).map(Number))
  const mine = [s.app.process().pid]
  for (const id of mine) for (const [pid, ppid] of all) if (ppid === id && !mine.includes(pid)) mine.push(pid)
  let cpu = 0
  let mem = 0
  for (const pid of mine) {
    try {
      const f = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ')
      cpu += (Number(f[11]) + Number(f[12])) / 100
      mem += Number(fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+)/m)[1]) / 1024
    } catch {}
  }
  return { cpu, mem }
}
const over = async (ms) => {
  const a = cost()
  await sleep(ms)
  const b = cost()
  return `${(((b.cpu - a.cpu) / ms) * 100_000).toFixed(1)} % of one core, ${Math.round(b.mem)} MB`
}
const state = () => win.evaluate(() => { const p = window.__cp.player.getState(); const e = p.playerState.audioPlayerRef; return { i: p.songlist.currentSongIndex, t: e?.currentTime ?? -1, playing: p.playerState.isPlaying, title: p.songlist.currentList[p.songlist.currentSongIndex]?.title } })
try {
  await win.evaluate((l) => { const a = window.__cp.player.getState().actions; a.setSongList(l, 0); a.setPlayingState(true) }, songs)
  await sleep(8000)
  console.log(`      ${engine}: only the main window: ${await over(20_000)}`)
  const mini = await openMini(s)
  await sleep(4000)
  const min = await s.app.evaluate(({ BrowserWindow, webContents }) => { const w = webContents.getAllWebContents().find((c) => /index\.html/.test(c.getURL())); return BrowserWindow.fromWebContents(w)?.isMinimized() })
  check('Rimelight is minimized', min !== false, min)
  console.log(`      ${engine}: minimized, with the mini player: ${await over(20_000)}`)
  const t0 = Date.now()
  const from = await state()
  // Where it should be: the lengths of the songs, one after the other.
  const start = songs.slice(0, from.i).reduce((a, x) => a + x.duration, 0) + from.t
  let worst = 0
  let apart = 0
  let stood = 0
  let last = -1
  while (Date.now() - t0 < minutes * 60_000) {
    await sleep(5000)
    const [a, m] = [await state(), await mini.evaluate(() => ({ title: document.querySelector('.mini-title')?.textContent ?? '', bar: document.querySelector('[role=slider]')?.getAttribute('aria-valuenow') }))]
    const at = songs.slice(0, a.i).reduce((x, y) => x + y.duration, 0) + a.t
    const should = start + (Date.now() - t0) / 1000
    worst = Math.max(worst, Math.abs(at - should))
    if (!m.title.includes(a.title)) { await sleep(700); const b = await state(); const again = await mini.evaluate(() => document.querySelector('.mini-title')?.textContent ?? ''); if (!again.includes(b.title)) apart++ }
    if (at <= last) stood++
    last = at
  }
  const end = await state()
  check(`${minutes} minutes: songs follow each other in time`, end.playing && stood === 0 && worst < 3 + (end.i - from.i) * 1.2, { songs: end.i - from.i, 'most seconds away': Math.round(worst * 10) / 10, stood })
  check('the mini player always showed the song that played', apart === 0, apart)
  console.log(`      ${engine}: after ${minutes} minutes: ${await over(20_000)}`)
  await mini.keyboard.press('Control+ArrowRight')
  await sleep(1500)
  check('Next in the mini player works at once', (await state()).i >= end.i + 1)
  await mini.getByRole('button', { name: 'Back to Rimelight' }).first().click({ force: true })
  await sleep(2500)
  check('Back: Rimelight is there and the mini player is gone', !s.app.windows().some((w) => /mini\.html/.test(w.url())))
  const log = await api('getAlbumList2', { type: 'recent', size: 1 })
  check('the server heard of the plays', Date.now() - Date.parse(log.albumList2.album[0].played) < 180_000, log.albumList2.album[0].played)
  console.log(`      ${engine}: the mini player closed: ${await over(20_000)}`)
  check('no page errors', s.errors.length === 0, s.errors.slice(0, 3))
} catch (e) {
  check('e2e-mini-long.mjs', false, String(e.stack ?? e).split('\n').slice(0, 4).join(' '))
}
await s.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
