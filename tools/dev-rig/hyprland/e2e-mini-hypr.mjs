// The mini player and the minimize button on a real Hyprland (0.8.1). It needs
// a graphics device, so it runs in a virtual machine: README.md.
// Usage: node hyprland/e2e-mini-hypr.mjs  (the machine and the app run)
import { spawn } from 'node:child_process'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { api, login, sleep } from '../perf/lib.mjs'
import { shown, until } from '../lib/mini.mjs'
const py = spawn('python3', ['-u', path.join(path.dirname(fileURLToPath(import.meta.url)), 'vm.py')], { stdio: ['pipe', 'pipe', 'inherit'] })
const q = []
readline.createInterface({ input: py.stdout }).on('line', (l) => q.shift()(JSON.parse(l)))
const vm = async (w, a) => { const r = await new Promise((s) => { q.push(s); py.stdin.write(JSON.stringify([w, a]) + '\n') }); if (r.error) throw new Error(r.error); return r.ok }
let failed = 0
const check = (n, ok, d = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? `  (${typeof d === 'string' ? d : JSON.stringify(d)})` : ''}`); if (!ok) failed++ }
const clients = async () => { for (let i = 0; i < 20; i++) { const r = await vm('hc', 'clients'); if (Array.isArray(r)) return r; await sleep(700) } return [] }
const TITLE = 'Rimelight Mini Player'
const brief = (c) => c && { title: c.title, at: c.at, size: c.size, pinned: c.pinned, floating: c.floating, ws: c.workspace.name }
const mini = async () => (await clients()).find((c) => c.title === TITLE)
/** Where it is once it no longer moves: the machine may be behind the hand. */
const settled = async () => { let was; for (let i = 0; i < 15; i++) { const m = await mini(); const is = JSON.stringify([m?.at, m?.size]); if (m && is === was) return m; was = is; await sleep(1000) } return mini() }
const main = async () => (await clients()).find((c) => /rimelight/.test(c.class) && c.title !== TITLE)
const active = async () => { for (let i = 0; i < 16; i++) { const r = await vm('hc', 'activewindow'); if (r && typeof r === 'object') return r; await sleep(500) } return {} }
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333')
const pages = () => browser.contexts().flatMap((c) => c.pages())
const win = pages().find((p) => /index\.html/.test(p.url()))
await vm('h', 'pkill -x foot')
if (await mini()) { await win.evaluate(() => window.api.mini.toggle()); await until(async () => !(await mini()), 20000); await sleep(3000) }
// The first page, whichever it is: with KVM this script is here before it.
await win.waitForSelector('input[name="url"], [data-testid=player-mini-button]', { timeout: 60000 })
if (await win.locator('input[name="url"]').count()) await login(win, 'http://10.0.2.2:4533')
await win.waitForSelector('[data-testid=player-mini-button]', { timeout: 60000 })
const album = (await api('search3', { query: 'Neon Tides', songCount: 0, artistCount: 0 })).searchResult3.album[0]
const songs = (await api('getAlbum', { id: album.id })).album.song
const start = Date.now()
await win.evaluate((l) => { const a = window.__cp.player.getState().actions; a.setSongList(l, 1) }, songs)
await sleep(4000)
try {
  // P6: the minimize button
  const before = await main()
  console.log('main', brief(before))
  const btn = win.getByRole('button', { name: 'Minimize' })
  if (await btn.count()) {
    await btn.click()
    const parked = await until(async () => { const m = await main(); return m?.workspace.name === 'special:minimized' && m }, 15000)
    check('the minimize button parks Rimelight', Boolean(parked), brief(parked || (await main())))
    await vm('h', '(/opt/rimelight/rimelight --no-sandbox --disable-gpu >/dev/null 2>&1 &)')
    const back = await until(async () => { const m = await main(); return m?.workspace.name === before.workspace.name && m }, 60000)
    check('starting it again brings it back to its workspace', Boolean(back), brief(back || (await main())))
    check('with the keyboard', (await until(async () => /rimelight/.test((await active()).class), 8000)) === true, (await active()).title)
  } else console.log('no minimize button', await win.locator('header button').evaluateAll((l) => l.map((b) => b.getAttribute('aria-label'))))
  // the mini player
  await vm('h', '(foot -T terminal >/dev/null 2>&1 &)')
  await until(async () => (await active()).title === 'terminal', 15000)
  await sleep(1500)
  await win.evaluate(() => document.querySelector('[data-testid=player-mini-button]').click())
  await until(mini, 40000)
  await sleep(6000)
  let m = await mini()
  check('opens: floating, pinned, 340x124, bottom right', m?.floating && m.pinned && m.size[0] === 340 && m.size[1] === 124 && m.at[0] === 1024 - 352 && m.at[1] === 640 - 136, brief(m))
  check('the terminal keeps the keyboard', (await active()).title === 'terminal', (await active()).title)
  check('Rimelight is parked', (await main()).workspace.name === 'special:minimized', brief(await main()))
  const page = await until(() => pages().find((p) => /mini\.html/.test(p.url())))
  check('it shows the song', (await until(async () => { const s = await shown(page); return s.title && s.covers && s.title === (await win.evaluate(() => window.__cp.player.getState().songlist.currentSong.title)) }, 15000)) === true, await shown(page))
  // drag by the cover and by the title
  // Comes in like a hand: one single step wouldn't give it the keyboard, and
  // then Hyprland takes the first press for that instead of a drag.
  // And from the song's start, so that the title stays the same under it.
  await win.evaluate(() => { window.__cp.player.getState().playerState.audioPlayerRef.currentTime = 2 })
  await vm('path', [[m.at[0] - 200, m.at[1] + 60], [m.at[0] + 150, m.at[1] + 32]])
  check('the pointer over it gives it the keyboard', (await until(async () => (await active()).title === TITLE, 15000)) === true, (await active()).title)
  await sleep(1500)
  for (const [name, dx, dy] of [['title', 150, 32], ['cover', 80, 90], ['cover', 40, 40]]) {
    m = await mini()
    const [x, y] = [m.at[0] + dx, m.at[1] + dy]
    await vm('move', [x, y]); await sleep(900); await vm('btn', [true]); await sleep(400)
    await vm('path', [[x, y], [x - 120, y - 90]]); await sleep(500); await vm('btn', [false]); await sleep(1500)
    const n = await settled()
    check(`dragged by the ${name}`, n.at[0] - m.at[0] < -40 && n.at[1] - m.at[1] < -30, { from: m.at, to: n.at })
  }
  // wheel on free surface
  m = await mini()
  const vol = () => win.evaluate(() => window.__cp.player.getState().playerState.volume)
  await vm('move', [m.at[0] + 310, m.at[1] + 80]); await sleep(900)
  for (let i = 0; i < 3; i++) { await vm('wheel', true); await sleep(400) }
  check('the wheel changes the volume', Boolean(await until(async () => (await vol()) < 100, 6000)), String(await vol()))
  // own handles
  for (const [edge, dx, dy, bw, bh] of [['corner', -5, -5, 140, 100], ['right edge', -2, 60, -40, 0], ['bottom edge', 100, -2, 0, 30]]) {
    m = await mini()
    const [x, y] = [m.at[0] + dx + (dx < 0 ? m.size[0] : 0), m.at[1] + dy + (dy < 0 ? m.size[1] : 0)]
    await vm('move', [x, y]); await sleep(900); await vm('btn', [true]); await sleep(500)
    await vm('path', [[x, y], [x + (bw || 5), y + (bh || 5)]]); await sleep(900); await vm('btn', [false]); await sleep(2000)
    const n = await settled()
    check(`resized at the ${edge}`, Math.abs(n.size[0] - m.size[0] - bw) <= 6 && Math.abs(n.size[1] - m.size[1] - bh) <= 6 && n.at[0] === m.at[0] && n.at[1] === m.at[1], { from: m.size, to: n.size, at: [m.at, n.at] })
  }
  // pin off and on
  await page.locator('[data-testid=mini-pin]').click()
  check('the pin off', Boolean(await until(async () => !(await mini()).pinned, 10000)))
  await page.locator('[data-testid=mini-pin]').click()
  check('the pin on', Boolean(await until(async () => (await mini()).pinned, 10000)))
  // another workspace
  await vm('h', "hyprctl dispatch 'hl.dsp.focus({ workspace = \"3\" })'"); await sleep(2500)
  check('it comes along to another workspace', (await mini()).workspace.name === '3', brief(await mini()))
  m = await mini()
  const b = await page.locator('[data-testid=mini-back]').boundingBox()
  await vm('move', [m.at[0] + b.x + b.width / 2, m.at[1] + b.y + b.height / 2]); await sleep(900); await vm('btn', [true]); await sleep(100); await vm('btn', [false])
  await until(async () => !(await mini()), 20000)
  await sleep(3000)
  const r = await main()
  check('Back: the mini player is gone, Rimelight is back on its own workspace', !(await mini()) && r.workspace.name === '1', brief(r))
  check('with the keyboard', /rimelight/.test((await active()).class ?? ''), (await active()).title)
  await win.evaluate(() => document.querySelector('[data-testid=player-mini-button]').click())
  await until(mini, 40000); await sleep(4000)
  const n = await mini()
  check('opens where it was, as large as it was', Math.abs(n.at[0] - m.at[0]) <= 1 && Math.abs(n.at[1] - m.at[1]) <= 1 && n.size[0] === m.size[0] && n.size[1] === m.size[1], { was: [m.at, m.size], is: [n.at, n.size] })
  // Reset from the settings, square layout
  await win.evaluate(() => window.api.mini.reset())
  check('Reset', Boolean(await until(async () => { const x = await mini(); return x.size[0] === 340 && x.size[1] === 124 && x.at[0] === 672 }, 25000)), brief(await mini()))
  await win.evaluate(() => window.api.mini.toggle())
  await until(async () => !(await mini()), 20000)
  await sleep(2500)
  check('closed from Rimelight', (await main()).workspace.name === '3' || (await main()).workspace.name === '1', brief(await main()))
} catch (e) { check('to the end', false, String(e.stack)) }
console.log(failed ? `${failed} failed` : 'all passed', `${Math.round((Date.now() - start) / 1000)} s`)
py.stdin.end()
process.exit(failed ? 1 : 0)
