// Reading ahead in the lyrics (0.7.5), in the side panel and in the
// fullscreen player, with a real clock and real wheel events:
//   - new lines don't pull the page back while the listener looks around;
//   - with the current line still in view it follows again once, after a
//     quiet moment; from further away it stays and offers "Follow lyrics";
//   - it never scrolls past the first or the last line;
//   - a click on a line, a seek and another song end the reading.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-lyrics-browse.mjs
//   REPORT_ONLY=1 prints without failing (0.7.4: pulled back every line).
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'
import { FULLSCREEN } from './lib/open-fullscreen.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig').sort((a, b) => a.title.localeCompare(b.title))
const s = await launch({ size: [1440, 900], userData: path.join(RIG, 'userdata-lyrics-browse'), fresh: true })
const { win } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : reportOnly ? 'NOTE' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
const look = () =>
  win.evaluate(() => {
    const line = [...document.querySelectorAll('p.origin-left')].filter((p) => !p.closest('[inert]'))
    const col = line[0].parentElement
    const box = col.parentElement.getBoundingClientRect()
    const at = line.findIndex((p) => p.style.opacity === '1')
    const r = line[at]?.getBoundingClientRect()
    return {
      y: new DOMMatrix(getComputedStyle(col).transform).m42,
      line: at,
      lines: line.length,
      middle: r ? (r.top + r.height / 2 - box.top) / box.height : null,
      first: (line[0].getBoundingClientRect().top - box.top) / box.height,
      last: (line.at(-1).getBoundingClientRect().bottom - box.top) / box.height,
      follow: Boolean(document.querySelector('[data-testid=lyrics-follow]')),
      box: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      time: window.__cp.player.getState().playerState.audioPlayerRef?.currentTime ?? null,
    }
  })
/** The column's place on every frame for `ms`. */
const watch = (ms) =>
  win.evaluate(async (ms) => {
    const col = [...document.querySelectorAll('p.origin-left')].find((p) => !p.closest('[inert]')).parentElement
    const out = []
    const t0 = performance.now()
    while (performance.now() - t0 < ms) {
      await new Promise((r) => requestAnimationFrame(r))
      out.push([Math.round(performance.now() - t0), new DOMMatrix(getComputedStyle(col).transform).m42])
    }
    return out
  }, ms)
const spread = (list) => Math.max(...list.map((x) => x[1])) - Math.min(...list.map((x) => x[1]))
const seek = (to) => win.evaluate((t) => (window.__cp.player.getState().playerState.audioPlayerRef.currentTime = t), to)
try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(true)
    a.toggleLyricsAction()
  }, songs)
  await win.waitForFunction(() => document.querySelectorAll('p.origin-left').length > 5, null, { timeout: 15000 })
  await sleep(1500)
  for (const where of ['panel', 'fullscreen']) {
    if (where === 'fullscreen') {
      await win.evaluate((button) => {
        window.__cp.player.getState().actions.closeDrawer()
        window.__cp.player.getState().actions.setPlayingState(true)
        document.querySelector(button).click()
      }, FULLSCREEN)
      await sleep(1500)
      await win.evaluate(() => {
        if (![...document.querySelectorAll('p.origin-left')].some((p) => !p.closest('[inert]')))
          document.querySelector('[data-testid=fullscreen-lyrics-button], [data-testid=fullscreen-tab-lyrics]')?.click()
      })
      await win.waitForFunction(() => [...document.querySelectorAll('p.origin-left')].some((p) => !p.closest('[inert]')), null, { timeout: 8000 })
    }
    await seek(11)
    await sleep(900)
    let x = await look()
    const home = x.middle
    check(`${where}: follows: the current line at its place`, Math.abs(home - (where === 'panel' ? 0.4 : 0.42)) < 0.03, `${home?.toFixed(3)}`)
    // A short way: the line stays in view.
    await win.mouse.move(x.box.x, x.box.y)
    await win.mouse.wheel(0, 90)
    await sleep(250)
    const from = await look()
    const quiet = await watch(2000)
    const then = await look()
    check(`${where}: reading: ${then.line - from.line} new line(s) moved nothing`, spread(quiet) < 0.6 && then.line > from.line, `${spread(quiet).toFixed(1)} px`)
    const back = await watch(1500)
    // Not in the middle of the glide to the next line.
    for (let i = 0; i < 10 && spread(await watch(200)) > 0.2; i++);
    x = await look()
    let turns = 0
    for (let i = 2; i < back.length; i++) if ((back[i][1] - back[i - 1][1]) * (back[i - 1][1] - back[i - 2][1]) < -0.01) turns++
    if (Math.abs(x.middle - home) >= 0.03) console.log('      ', JSON.stringify(x), back.filter((_, i) => i % 8 === 0).map((b) => b[1].toFixed(0)).join(' '))
    check(`${where}: then follows again, in one motion, without a button`, Math.abs(x.middle - home) < 0.03 && !x.follow && turns === 0, `${x.middle?.toFixed(3)}, ${turns} turns`)
    // Far away.
    for (let i = 0; i < 6; i++) {
      await win.mouse.wheel(0, 240)
      await sleep(60)
    }
    await sleep(300)
    const far = await look()
    const stay = await watch(5200)
    x = await look()
    check(`${where}: far away: stays ${x.line - far.line} lines long and offers the way back`, spread(stay) < 0.6 && x.follow && x.line > far.line, `${spread(stay).toFixed(1)} px, button ${x.follow}`)
    if (process.env.SHOTS) await win.screenshot({ path: path.join(process.env.SHOTS, `lyrics-follow-${where}.png`) })
    if (x.follow) await win.evaluate(() => document.querySelector('[data-testid=lyrics-follow]').click())
    await sleep(700)
    x = await look()
    check(`${where}: Follow lyrics: back at the current line`, Math.abs(x.middle - home) < 0.03 && !x.follow, `${x.middle?.toFixed(3)}`)
    // Past the ends.
    for (let i = 0; i < 12; i++) await win.mouse.wheel(0, -900)
    await sleep(400)
    x = await look()
    check(`${where}: not past the first line`, x.first > 0 && x.first < 0.45, x.first.toFixed(2))
    for (let i = 0; i < 20; i++) await win.mouse.wheel(0, 900)
    await sleep(400)
    x = await look()
    check(`${where}: not past the last line`, x.last > 0.35 && x.last < 0.7, x.last.toFixed(2))
    // A seek ends it, then a click on a line does.
    await seek(5.2)
    await sleep(700)
    x = await look()
    if (Math.abs(x.middle - home) >= 0.03) for (let i = 0; i < 4; i++) { console.log('      ', JSON.stringify(x)); await sleep(700); x = await look() }
    check(`${where}: a seek follows again`, Math.abs(x.middle - home) < 0.03 && !x.follow, `${x.middle?.toFixed(3)}`)
    for (let i = 0; i < 3; i++) await win.mouse.wheel(0, 240)
    await sleep(400)
    const goal = await win.evaluate(() => {
      const list = [...document.querySelectorAll('p.origin-left')].filter((p) => !p.closest('[inert]'))
      const box = list[0].parentElement.parentElement.getBoundingClientRect()
      const i = list.findIndex((p) => p.getBoundingClientRect().top > box.top + box.height * 0.3)
      list[i].click()
      return i
    })
    await sleep(700)
    x = await look()
    check(`${where}: a click on a line plays from it and follows`, x.line === goal && Math.abs(x.middle - home) < 0.03 && !x.follow, `line ${x.line} of ${goal}, ${x.middle?.toFixed(3)}`)
    // Another song.
    for (let i = 0; i < 3; i++) await win.mouse.wheel(0, 240)
    await sleep(300)
    await win.evaluate(() => window.__cp.player.getState().actions.playNextSong())
    await sleep(2200)
    x = await look()
    check(`${where}: the next song starts at its own line`, x.line <= 1 && Math.abs(x.middle - home) < 0.03 && !x.follow, `line ${x.line}, ${x.middle?.toFixed(3)}`)
  }
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack} ${s.errors.join(' | ').slice(0, 500)}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
