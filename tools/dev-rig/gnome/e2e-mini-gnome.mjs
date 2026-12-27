// The mini player on a real GNOME (0.8.1): in its own X11 program on top of
// everything, moved, snapped and resized with a real mouse, and Rimelight
// comes back where it was. Also: the scale changes while it is open, its
// program is killed, the app is killed, and a desktop without X11.
// Usage (as root): gnome/run.sh resolute 125 gnome/e2e-mini-gnome.mjs
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { shown, until } from '../lib/mini.mjs'
import { api, launch, RIG, sleep } from '../perf/lib.mjs'
import {
  end,
  evaluate,
  keys,
  mouse,
  picture,
  prepare,
  setScale,
  windows,
  workArea,
} from './session.mjs'

const suite = process.env.SUITE
const scale = Number(process.env.SCALE)
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`,
  )
  if (!ok) failed++
}
const TITLE = 'Rimelight Mini Player'
const OTHER = 'Another app'
const named = async (t) => (await windows()).find((w) => w.title === t)
const mini = () => named(TITLE)
const mainWindow = async () =>
  (await windows()).find((w) => w.title !== TITLE && w.title !== OTHER)
const near = (a, b, by = 2) => Math.abs(a - b) <= by
const same = (a, b, by = 1) =>
  ['x', 'y', 'width', 'height'].every((k) => near(a[k], b[k], by))
const helpers = () =>
  execFileSync('ps', ['-eo', 'pid,args'])
    .toString()
    .split('\n')
    .filter((l) => /--mini-helper/.test(l) && !/--type=/.test(l))
    .map((l) => Number(l.trim().split(' ')[0]))
const folder = (f) => f.startsWith('rimelight-mini-')
const fromBefore = new Set(fs.readdirSync('/tmp').filter(folder))
const folders = () =>
  fs.readdirSync('/tmp').filter((f) => folder(f) && !fromBefore.has(f))
const shot = async (name) => {
  const file = path.join(RIG, 'gnome-shots', `${suite}-${scale}-${name}.png`)
  await picture(file).catch(() => {})
  // Something is wrong already: a look at it in the log, where it can be read.
  if (!failed || !process.env.SHOW || !fs.existsSync(file)) return
  const state = await evaluate(
    '[global._main.modalCount, global._main.actionMode, global._main.sessionMode.currentMode, global._main.overview.visible]',
  ).catch(String)
  console.log(`      GNOME: ${JSON.stringify(state)}`)
  const text = fs.readFileSync(file).toString('base64')
  for (let i = 0; i < text.length; i += 6000)
    console.log(`IMG ${suite}-${scale}-${name} ${text.slice(i, i + 6000)}`)
}

/** The page inside the helper. */
async function page() {
  const file = await until(() =>
    folders()
      .map((f) => `/tmp/${f}/DevToolsActivePort`)
      .find((f) => fs.existsSync(f)),
  )
  const port = fs.readFileSync(file, 'utf8').split('\n')[0]
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  const p = await until(() =>
    browser
      .contexts()
      .flatMap((c) => c.pages())
      .find((x) => /mini\.html/.test(x.url())),
  )
  return { p, done: () => browser.close().catch(() => {}) }
}

const other = () =>
  spawn('foot', ['--fullscreen', '-T', OTHER, 'sh', '-c', 'sleep 9999'], {
    stdio: 'ignore',
  })
let app2 = null
let s = null
try {
  if (scale !== 100) await setScale(scale / 100)
  await prepare()
  const album = (
    await api('search3', { query: 'Neon Tides', songCount: 0, artistCount: 0 })
  ).searchResult3.album[0]
  const songs = (await api('getAlbum', { id: album.id })).album.song
  const start = async (env) => {
    s = await launch({
      size: scale === 200 ? [820, 430] : [1000, 640],
      userData: `/tmp/userdata-${suite}`,
      fresh: true,
      env,
    })
    await s.win.evaluate(
      (l) => window.__cp.player.getState().actions.setSongList(l, 1),
      songs,
    )
    await sleep(1500)
  }
  const press = () => s.win.click('[data-testid=player-mini-button]')
  const settled = async () => {
    const w = await until(mini, 10_000)
    await sleep(900)
    return w && mini()
  }

  await start()
  const first = await mainWindow()
  await evaluate(
    `global.get_window_actors().map((a) => a.meta_window).find((w) => w.get_title() == ${JSON.stringify(first.title)}).move_frame(true, 77, 99); 1`,
  )
  await sleep(400)
  const before = await mainWindow()

  // ---------------------------------------------------------------- opening
  app2 = other()
  await until(async () => (await named(OTHER))?.focus)
  await sleep(500)
  await press()
  let w = await settled()
  check('it opens', Boolean(w))
  if (!w) throw new Error('no mini player')
  const list = await windows()
  check(
    'as an X11 window of its own program',
    w.x11 && helpers().length === 1,
    w,
  )
  check(
    'on top, also of a fullscreen app with the keyboard',
    w.above &&
      list.findIndex((x) => x.title === TITLE) >
        list.findIndex((x) => x.title === OTHER) &&
      Boolean(await named(OTHER)),
    list,
  )
  check(
    'that app keeps the keyboard',
    (await named(OTHER)).focus,
    list.filter((x) => x.focus),
  )
  check('on all workspaces', w.everywhere)
  const lines = execFileSync('ps', ['-ww', '-eo', 'args'])
    .toString()
    .split('\n')
    .filter((l) => /--mini-helper/.test(l) && !/--type=/.test(l))
  check(
    'the helper can reach no server',
    lines.length === 1 &&
      lines[0].includes('--no-proxy-server') &&
      lines[0].includes('MAP * ~NOTFOUND'),
    lines,
  )
  check('not in Alt+Tab', w.hidden)
  // Only ours: a fresh system has things of its own to say.
  const told = await evaluate(
    'global._main.messageTray.getSources().map((x) => [x.title, ...(x.notifications ?? []).map((y) => y.title)].join(": "))',
  )
  check(
    'GNOME announces nothing',
    !told.some((x) => /rimelight|mini player|mira vale/i.test(x)),
    told,
  )
  check('Rimelight is minimized', (await mainWindow()).minimized)
  check('340x124', near(w.width, 340, 1) && near(w.height, 124, 1), w)
  // The whole screen, not the free part: the bar is hidden by the fullscreen app.
  let one = await page()
  const says = await until(async () => {
    const x = await shown(one.p)
    return x.title && x.covers > 0 && x
  })
  check(
    'it shows the song and its cover',
    says?.title === songs[1].title && says.artist === songs[1].artist,
    says,
  )
  const drawn = await one.p.evaluate(() => [innerWidth, innerHeight])
  check(
    'the page is as large as the window',
    near(drawn[0], 340, 1) && near(drawn[1], 124, 1),
    drawn,
  )
  await shot('open')

  // -------------------------------------------------------- moved by hand
  // A press on the cover, on the title, on the free surface.
  const area = await workArea()
  for (const [name, dx, dy] of [
    ['cover', 50, 50],
    ['title', 170, 30],
    ['free surface', 300, 95],
  ]) {
    w = await mini()
    // To where there is room for it, away from the edges it snaps to.
    const go = (at, size, from, room) =>
      at + 220 + size + 60 < from + room
        ? at + 220
        : Math.max(from + 45, at - 220)
    const x = go(w.x, w.width, area[0], area[2])
    const y = go(w.y, w.height, area[1], area[3])
    await mouse.drag([w.x + dx, w.y + dy], [x + dx, y + dy])
    const n = await mini()
    check(
      `dragged by the ${name}: it follows, as large as before`,
      near(n.x, x, 20) &&
        near(n.y, y, 20) &&
        n.width === w.width &&
        n.height === w.height,
      { w, x, y, n },
    )
  }
  w = await mini()
  await mouse.drag([w.x + 60, w.y + 50], [area[0] + 60 + 21, area[1] + 50 + 23])
  w = await mini()
  check(
    'close to a corner it snaps to 12 px',
    near(w.x, area[0] + 12, 1) && near(w.y, area[1] + 12, 1),
    { w, area },
  )
  const volume = () =>
    s.win.evaluate(() => window.__cp.player.getState().playerState.volume)
  await mouse.move(w.x + 60, w.y + 50)
  // GNOME swallows the first step after the pointer comes in.
  for (let i = 0; i < 4; i++) await mouse.wheel(true)
  check(
    'the wheel changes the volume',
    Boolean(await until(async () => (await volume()) < 100)),
    await volume(),
  )
  const corner = [w.x + w.width + 3, w.y + w.height + 3]
  await mouse.drag(corner, [corner[0] + 160, corner[1] + 120], 30)
  let n = await mini()
  check(
    'resized at its corner by 160x120',
    near(n.width, w.width + 160, 4) &&
      near(n.height, w.height + 120, 4) &&
      n.x === w.x &&
      n.y === w.y,
    { w, n },
  )
  await mouse.drag([n.x + 60, n.y + 60], [n.x + 360, n.y + 260])
  const moved = await mini()
  check(
    'and stays that large when it is moved',
    moved.width === n.width && moved.height === n.height,
    { n, moved },
  )
  await shot('resized')
  const playing = () =>
    s.win.evaluate(() => window.__cp.player.getState().playerState.isPlaying)
  const box = await one.p.locator('[data-testid=mini-play]').boundingBox()
  const was = await playing()
  await mouse.click(
    moved.x + box.x + box.width / 2,
    moved.y + box.y + box.height / 2,
  )
  check(
    'a real click on Pause',
    (await until(async () => (await playing()) !== was)) === true,
  )
  await mouse.click(
    moved.x + box.x + box.width / 2,
    moved.y + box.y + box.height / 2,
  )
  await until(async () => (await playing()) === was)

  // ------------------------------------------------------------ and back
  await one.done()
  app2.kill()
  await sleep(700)
  w = await mini()
  const back = async (name, how) => {
    await how()
    const m = await until(async () => {
      const x = await mainWindow()
      return x && !x.minimized && x.focus && !(await mini()) && x
    }, 8000)
    check(
      `${name}: Rimelight is back, with the keyboard, where it was`,
      Boolean(m) && same(m, before),
      { m: m ?? (await mainWindow()), before },
    )
  }
  await back('a double click on the cover', async () => {
    await mouse.move(w.x + 60, w.y + 60)
    for (let i = 0; i < 2; i++) {
      await mouse.button(true)
      await mouse.button(false)
    }
  })
  await press()
  w = await settled()
  check(
    'it opens as large as it was',
    near(w.width, moved.width, 3) && near(w.height, moved.height, 3),
    { w, moved },
  )
  one = await page()
  const b = await one.p.locator('[data-testid=mini-back]').boundingBox()
  await one.done()
  await back('Back', () =>
    mouse.click(w.x + b.x + b.width / 2, w.y + b.y + b.height / 2),
  )
  await press()
  w = await settled()
  await mouse.click(w.x + 90, w.y + 20)
  await sleep(300)
  await back('Ctrl+M in the mini player', () => keys(29, 50))
  check(
    'no program and no folder left',
    (await until(() => helpers().length === 0 && folders().length === 0)) ===
      true,
    { helpers: helpers(), folders: folders() },
  )

  // ------------------------------------------------------- the scale changes
  await press()
  await settled()
  const old = helpers()[0]
  await setScale(scale === 200 ? 1 : 2)
  await sleep(800)
  await until(
    async () =>
      helpers().length === 1 && helpers()[0] !== old && (await mini()),
    12_000,
  )
  await sleep(1200)
  n = await mini()
  check(
    'another scale: a new program, the same size',
    helpers()[0] !== old &&
      Boolean(n) &&
      near(n.width, moved.width, 3) &&
      near(n.height, moved.height, 3),
    { n, moved },
  )
  one = await page()
  check(
    'with the song',
    Boolean(
      await until(async () => (await shown(one.p)).title === songs[1].title),
    ),
  )
  await one.done()
  await setScale(scale / 100)
  await sleep(1500)
  await until(async () => helpers().length === 1 && (await mini()), 12_000)
  await sleep(1200)

  await s.win.evaluate(() => window.api.mini.toggle())
  await until(async () => !(await mini()))
  // -------------------------------------------------------- when it goes wrong
  await press()
  await settled()
  const [pid] = helpers()
  if (!pid)
    throw new Error(`no program of its own: ${JSON.stringify(await windows())}`)
  process.kill(pid, 'SIGKILL')
  const again = await until(
    async () => helpers()[0] && helpers()[0] !== pid && (await mini()),
    12_000,
  )
  check('its program is killed: it comes back once', Boolean(again))
  await sleep(1500)
  process.kill(helpers()[0], 'SIGKILL')
  const simple = await until(async () => {
    const x = await mini()
    return x && !x.x11 && x.width > 0 && x
  }, 10_000)
  check(
    'killed again: a normal window in its place',
    Boolean(simple) && !simple.above,
    simple,
  )
  await sleep(600)
  check('Rimelight stays minimized', (await mainWindow()).minimized)
  const here = await until(() =>
    s.app.windows().findLast((x) => /mini\.html/.test(x.url())),
  )
  const its = await here.locator('[data-testid=mini-back]').boundingBox()
  const now = await until(mini)
  await mouse.move(now.x + 100, now.y + 60)
  await mouse.click(
    now.x + its.x + its.width / 2,
    now.y + its.y + its.height / 2,
  )
  const m = await until(async () => {
    const x = await mainWindow()
    // GNOME 46 doesn't always give it the keyboard, too: no proof of a click.
    return x && !x.minimized && !(await mini()) && x
  })
  check('Back from there', Boolean(m), await windows())
  await sleep(2500)
  const large = await s.win.evaluate(() => [innerWidth, innerHeight])
  check(
    'Rimelight is as large as before',
    near(large[0], before.width, 1) && near(large[1], before.height, 1),
    { large, before },
  )
  await s.win.evaluate(() =>
    window.__cp.settings
      .getState()
      .set({ miniPlayer: { minimizeMain: false } }),
  )
  for (let i = 0; i < 8; i++) {
    await s.win.evaluate(() => window.api.mini.toggle())
    await sleep([30, 200, 500, 900][i % 4])
    await s.win.evaluate(() => window.api.mini.toggle())
    await sleep([500, 20, 100, 0][i % 4])
  }
  check(
    'opened and closed 8 times, also before it was there: nothing left',
    (await until(
      async () =>
        helpers().length === 0 && !(await mini()) && folders().length === 0,
      12_000,
    )) === true,
    { helpers: helpers(), folders: folders() },
  )
  await s.close()

  await start()
  await press()
  await settled()
  // Not s.app.process(): an AppImage starts the program behind itself.
  process.kill((await mainWindow()).pid, 'SIGKILL')
  check(
    'Rimelight is killed: the mini player goes, too',
    (await until(
      async () => helpers().length === 0 && !(await mini()),
      8000,
    )) === true,
    helpers(),
  )
  await s.close()

  // Without an X server its program can't run: a normal window that says so.
  await start({ DISPLAY: ':77' })
  const arrives = s.app.waitForEvent('window', { timeout: 20_000 })
  await press()
  const plain = await arrives
  w = await until(mini, 10_000)
  check('without X11: a normal window', Boolean(w) && !w.x11 && !w.above, w)
  const notice = await until(async () => (await shown(plain)).said)
  check(
    'that says so once',
    notice === "This desktop can't keep it on top",
    notice,
  )
  check(
    'and its pin is off',
    !(await shown(plain)).pinned &&
      (await plain.locator('[data-testid=mini-pin]').isDisabled()),
  )
  await shot('plain')
  await s.close()
} catch (e) {
  check('the script ran to its end', false, String(e?.stack ?? e))
  await shot('error')
} finally {
  app2?.kill()
  await s?.close()
  end()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
