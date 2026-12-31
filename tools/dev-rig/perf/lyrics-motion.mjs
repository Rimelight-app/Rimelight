// How the lyrics move (0.8.2): lyrics with word times next to the same lines
// without, and next to an older version, which shows whole lines for both.
//   motion  the column's place, the new current line's size and brightness,
//           so many ms after the line became the current one: as a part of
//           the whole way (median of the line changes)
//   frames  time from one picture to the next while it plays (ms)
// Fails when lyrics with words glide, grow or brighten otherwise than whole
// lines do (by more than 4 % of the way at any moment).
//   work    CPU of all processes, and what the window does for it (a trace,
//           without anything that asks for pictures)
// Usage (from tools/dev-rig, small library):
//   perf/xrun.sh node perf/lyrics-motion.mjs [out.json] [film dir]
import fs from 'node:fs'
import path from 'node:path'
import { FULLSCREEN } from '../lib/open-fullscreen.mjs'
import { LINE, wordStrength, wordsServer } from '../lib/words-songs.mjs'
import { cpuOver, launch, median, RIG, sleep } from './lib.mjs'

const [out, film] = process.argv.slice(2)
const AT = [0, 33, 67, 100, 150, 200, 300, 400, 500]
const nd = await wordsServer('lyrics-motion', 4672)
process.on('exit', () => nd.stop())
const songs = (
  await nd.api('search3', { query: '', songCount: 20 })
).searchResult3.song.sort((a, b) => a.track - b.track)
const s = await launch({
  size: [1440, 900],
  userData: path.join(RIG, 'userdata-lyrics-motion'),
  login: false,
  fresh: true,
})
const { win } = s
await win.waitForFunction(() => window.__cp)
await win.evaluate(
  async ([url, theme]) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    if (theme) window.__cp.theme.getState().setTheme(theme)
    await window.__cp.app
      .getState()
      .actions.saveConfig({ url, username: 'admin', password: 'test1234' })
  },
  [nd.url, process.env.THEME],
)
await win.reload()
await win.waitForFunction(() => window.__cp?.library)
await sleep(3000)
await wordStrength(win)
await win.evaluate(() => {
  window.__cp.app.getState().pages.setHomeAutoScrollEnabled?.(false)
  window.__lines = () => {
    const full = window.__cp.player.getState().fullscreen.isFullscreen
    return [...document.querySelectorAll('p.origin-left')].filter(
      (p) => Boolean(p.closest('aside')) !== full,
    )
  }
})
const seek = (ms) =>
  win.evaluate(
    (x) =>
      (window.__cp.player.getState().playerState.audioPlayerRef.currentTime =
        x / 1000),
    ms,
  )
const result = {}
const EVENTS = ['UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'RunTask']

for (const where of ['panel', 'fullscreen']) {
  for (const title of ['Whole lines', 'Words']) {
    await win.evaluate(
      ([list, i]) => {
        const a = window.__cp.player.getState().actions
        a.setSongList(list, i)
        a.setPlayingState(true)
        if (!window.__cp.player.getState().playerState.lyricsState)
          a.toggleLyricsAction()
      },
      [songs, songs.findIndex((x) => x.title === title)],
    )
    await sleep(1500)
    if (
      where === 'fullscreen' &&
      !(await win.evaluate(
        () => window.__cp.player.getState().fullscreen.isFullscreen,
      ))
    ) {
      await win.evaluate((b) => document.querySelector(b).click(), FULLSCREEN)
      await sleep(1500)
    }
    await win.waitForFunction(() => window.__lines().length > 5, null, {
      timeout: 8000,
    })
    await seek(LINE(0) + 1500)
    await sleep(1500)
    // ---- every picture during four line changes
    const seen = await win.evaluate(async (ms) => {
      const lines = window.__lines()
      const col = lines[0].parentElement
      const shots = []
      const changes = []
      let last = lines.findIndex((p) => p.style.opacity === '1')
      const t0 = performance.now()
      while (performance.now() - t0 < ms) {
        const now = await new Promise((r) => requestAnimationFrame(r))
        const at = lines.findIndex((p) => p.style.opacity === '1')
        if (at !== last) changes.push({ now, at })
        last = at
        shots.push({
          now,
          y: new DOMMatrix(getComputedStyle(col).transform).m42,
          lines: lines.map((p) => {
            const c = getComputedStyle(p)
            // As words, the first one says how bright the line has become.
            const word = p.querySelector('.cp-lyrics-word')
            return [
              new DOMMatrix(c.transform).a,
              Number(c.opacity) * (word ? window.__strength(word) : 1),
            ]
          }),
        })
      }
      return { shots, changes }
    }, 16_000)
    const part = (list) => {
      const [a, b] = [list[0], list.at(-1)]
      return list.map((v) => (Math.abs(b - a) < 1e-6 ? 1 : (v - a) / (b - a)))
    }
    const curves = { place: [], size: [], light: [] }
    for (const c of seen.changes) {
      const from = seen.shots.findIndex((x) => x.now >= c.now)
      const list = seen.shots
        .slice(Math.max(0, from - 1), from + 60)
        .filter((x) => x.now <= c.now + 800)
      if (list.length < 20) continue
      // Animations start with the picture after the change.
      const times = list.map((x) => x.now - list[1].now)
      const at = (values, ms) => {
        const i = times.findIndex((t) => t >= ms)
        if (i <= 0) return values[Math.max(i, 0)]
        const k = (ms - times[i - 1]) / (times[i] - times[i - 1])
        return values[i - 1] + k * (values[i] - values[i - 1])
      }
      curves.place.push(AT.map((ms) => at(part(list.map((x) => x.y)), ms)))
      curves.size.push(
        AT.map((ms) => at(part(list.map((x) => x.lines[c.at][0])), ms)),
      )
      curves.light.push(
        AT.map((ms) => at(part(list.map((x) => x.lines[c.at][1])), ms)),
      )
    }
    const mid = (rows) =>
      AT.map((_, i) => Number(median(rows.map((r) => r[i])).toFixed(3)))
    const gaps = seen.shots
      .slice(1)
      .map((x, i) => x.now - seen.shots[i].now)
      .sort((a, b) => a - b)
    const p = (q) =>
      Number(
        gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * q))].toFixed(1),
      )

    // ---- the work, with nothing of ours on the page
    await seek(LINE(0) + 1500)
    await sleep(800)
    const cpu = await cpuOver(s.app, 12_000)
    await seek(LINE(0) + 1500)
    await sleep(800)
    const events = []
    const on = (e) => events.push(...e.value)
    s.cdp.on('Tracing.dataCollected', on)
    await s.cdp.send('Tracing.start', {
      categories: 'devtools.timeline,toplevel',
      transferMode: 'ReportEvents',
    })
    await sleep(12_000)
    const done = new Promise((r) => s.cdp.once('Tracing.tracingComplete', r))
    await s.cdp.send('Tracing.end')
    await done
    s.cdp.off('Tracing.dataCollected', on)
    const pid = events.find((e) => e.name === 'UpdateLayoutTree')?.pid
    const main = events.find((e) => e.name === 'UpdateLayoutTree')?.tid
    const work = {}
    for (const name of EVENTS) {
      const list = events.filter(
        (e) =>
          e.name === name &&
          e.pid === pid &&
          e.tid === main &&
          e.dur !== undefined,
      )
      work[name] = {
        n: list.length,
        ms: Number((list.reduce((a, e) => a + e.dur, 0) / 1000).toFixed(1)),
        longest: Number(
          (Math.max(0, ...list.map((e) => e.dur)) / 1000).toFixed(1),
        ),
      }
    }
    result[`${where}, ${title}`] = {
      changes: curves.place.length,
      place: mid(curves.place),
      size: mid(curves.size),
      light: mid(curves.light),
      frames: { median: p(0.5), p95: p(0.95), p99: p(0.99), longest: p(1) },
      cpu,
      work,
    }
    console.log(
      `${where}, ${title}`,
      JSON.stringify(result[`${where}, ${title}`]),
    )

    // ---- a film of one line change
    if (film) {
      const dir = path.join(
        film,
        `${where}-${title.toLowerCase().replace(' ', '-')}`,
      )
      fs.rmSync(dir, { recursive: true, force: true })
      fs.mkdirSync(dir, { recursive: true })
      await seek(LINE(1) + 3000)
      const list = []
      const frame = async (f) => {
        list.push(f)
        await s.cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId })
      }
      s.cdp.on('Page.screencastFrame', frame)
      await s.cdp.send('Page.startScreencast', {
        format: 'png',
        everyNthFrame: 1,
      })
      await sleep(2600)
      await s.cdp.send('Page.stopScreencast')
      s.cdp.off('Page.screencastFrame', frame)
      list.forEach((f, i) =>
        fs.writeFileSync(
          path.join(
            dir,
            `${String(i).padStart(3, '0')}-${Math.round((f.metadata.timestamp - list[0].metadata.timestamp) * 1000)}.png`,
          ),
          Buffer.from(f.data, 'base64'),
        ),
      )
    }
  }
}
let failed = 0
for (const where of ['panel', 'fullscreen'])
  for (const what of ['place', 'size', 'light']) {
    const both = ['Whole lines', 'Words'].map((x) => result[`${where}, ${x}`])
    const [a, b] = both.map((x) => x[what])
    const off = Math.max(...a.map((v, i) => Math.abs(v - b[i])))
    const ok = off <= 0.04 && both.every((x) => x.changes >= 2)
    console.log(
      `${ok ? 'PASS' : 'FAIL'}  ${where}: ${what} of the line as without words  (at most ${(off * 100).toFixed(1)} % apart)`,
    )
    if (!ok) failed++
  }
if (out) fs.writeFileSync(out, JSON.stringify({ at: AT, result }, null, 2))
await s.close()
await nd.stop()
process.exit(failed ? 1 : 0)
