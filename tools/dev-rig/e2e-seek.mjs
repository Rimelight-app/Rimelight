// One seek per gesture (0.7.5): every assignment to the engine's currentTime
// is counted while the real mouse and keyboard work the progress bars of the
// player bar and the fullscreen player.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-seek.mjs
//   REPORT_ONLY=1 prints the counts without failing (0.7.4: up to three).
import path from 'node:path'
import { api, launch, RIG, sleep } from './perf/lib.mjs'

const reportOnly = process.env.REPORT_ONLY === '1'
const songs = (await api('search3', { query: 'Perf Song', songCount: 10 })).searchResult3.song.filter((x) => x.artist === 'Perf Rig')
const long = (await api('search3', { query: 'Three Hours', songCount: 10 })).searchResult3.song?.find((x) => x.duration > 7200)
const s = await launch({ size: [1280, 800], userData: path.join(RIG, 'userdata-seek'), fresh: true })
const { win } = s
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : reportOnly ? 'NOTE' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok && !reportOnly) failed++
}
try {
  await win.evaluate((list) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
  }, songs)
  await sleep(2500)
  // Counts what reaches the media element the app seeks through.
  await win.evaluate(() => {
    window.__seeks = []
    const proto = HTMLMediaElement.prototype
    const d = Object.getOwnPropertyDescriptor(proto, 'currentTime')
    Object.defineProperty(proto, 'currentTime', {
      ...d,
      set(v) {
        window.__seeks.push(+Number(v).toFixed(2))
        d.set.call(this, v)
      },
    })
  })
  const seeks = async () => {
    await sleep(450)
    return win.evaluate(() => window.__seeks.splice(0))
  }
  const st = () =>
    win.evaluate(() => {
      const x = window.__cp.player.getState()
      return { i: x.songlist.currentSongIndex, playing: x.playerState.isPlaying, p: x.playerProgress.progress, fs: x.fullscreen.isFullscreen, d: x.playerState.currentDuration }
    })
  const bar = (fs) => win.locator(fs ? '.cp-fullscreen-drawer [role=slider]' : '.cp-player-bar [data-testid=player-progress-slider] [role=slider], .cp-player-bar [role=slider]').first()
  const rect = (fs) =>
    win.evaluate((f) => {
      const t = document.querySelector(f ? '.cp-fullscreen-drawer [role=slider]' : '.cp-player-bar [data-testid=player-progress-slider]')
      const r = (t.getAttribute('role') === 'slider' ? t.closest('[data-orientation=horizontal]').parentElement.closest('[data-orientation=horizontal]') ?? t.parentElement.parentElement : t).getBoundingClientRect()
      return { x: r.left, y: r.top + r.height / 2, w: r.width }
    }, fs)

  for (const fs of [false, true]) {
    const where = fs ? 'fullscreen' : 'player bar'
    if (fs) {
      await win.evaluate(() => window.__cp.player.getState().fullscreen.setIsFullscreen(true))
      await sleep(900)
    }
    const r = await rect(fs)
    const at = (f) => [r.x + r.w * f, r.y]
    const go = (f) => win.mouse.move(...at(f), { steps: 4 })
    await seeks()
    await win.mouse.click(...at(0.5))
    let got = await seeks()
    check(`${where}: a click seeks once`, got.length === 1 && Math.abs(got[0] - 30) <= 1.5, JSON.stringify(got))
    await go(0.2)
    await win.mouse.down()
    await go(0.6)
    const during = await win.evaluate(() => window.__seeks.length)
    const playing = (await st()).playing
    await go(0.8)
    const text = await win.evaluate((f) => (f ? document.querySelector('.cp-fullscreen-drawer') : document.querySelector('.cp-player-bar')).textContent.match(/\d\d:\d\d/)[0], fs)
    await win.mouse.up()
    got = await seeks()
    check(`${where}: a drag previews (${text}), plays on, seeks once at the end`, during === 0 && playing && text === '00:48' && got.length === 1 && Math.abs(got[0] - 48) <= 1.5, JSON.stringify(got))
    // Released far outside.
    await go(0.4)
    await win.mouse.down()
    await win.mouse.move(r.x - 300, r.y - 200, { steps: 5 })
    await win.mouse.up()
    got = await seeks()
    check(`${where}: released outside: once, held to the start`, got.length === 1 && got[0] === 0, JSON.stringify(got))
    // Escape.
    await go(0.3)
    await win.mouse.down()
    await go(0.7)
    await win.keyboard.press('Escape')
    await go(0.9)
    await win.mouse.up()
    got = await seeks()
    const x = await st()
    check(`${where}: Escape: no seek${fs ? ', and the player stays open' : ''}`, got.length === 0 && (!fs || x.fs), JSON.stringify(got))
    await win.keyboard.press('ArrowRight')
    got = await seeks()
    check(`${where}: the arrow keys work right after a cancelled drag`, got.length === 1, JSON.stringify(got))
    // The window loses the focus.
    await go(0.3)
    await win.mouse.down()
    await go(0.5)
    await win.evaluate(() => window.dispatchEvent(new Event('blur')))
    await win.mouse.up()
    got = await seeks()
    check(`${where}: lost focus: no seek`, got.length === 0, JSON.stringify(got))
    // The song changes under the pointer.
    await go(0.3)
    await win.mouse.down()
    await go(0.6)
    const i = (await st()).i
    await win.evaluate(() => window.__cp.player.getState().actions.playNextSong())
    await sleep(300)
    await win.evaluate(() => window.__seeks.splice(0))
    await win.mouse.up()
    got = await seeks()
    check(`${where}: the next song isn't sought`, got.length === 0 && (await st()).i === i + 1, JSON.stringify(got))
    // Keyboard.
    await win.evaluate(() => window.__cp.player.getState().actions.setProgress(10))
    await win.mouse.click(...at(0.2))
    await seeks()
    const from = (await st()).p
    for (let k = 0; k < 6; k++) await win.keyboard.press('ArrowRight')
    got = await seeks()
    check(`${where}: six quick arrows: one seek, 30 s on`, got.length === 1 && Math.abs(got[0] - from - 30) <= 2, `${from} → ${JSON.stringify(got)}`)
    await win.keyboard.press('Home')
    const home = await seeks()
    await win.keyboard.press('End')
    const end = await seeks()
    check(`${where}: Home and End, without leaving the song`, home.length === 1 && home[0] === 0 && end.length === 1 && end[0] === 59, JSON.stringify([home, end]))
    await win.keyboard.press('Home')
    await seeks()
    const wasPlaying = (await st()).playing
    await win.keyboard.press('Space')
    await sleep(300)
    const y = await st()
    check(`${where}: Space with the bar focused plays or pauses once`, y.playing === !wasPlaying)
    await win.keyboard.press('Space')
    const a = await bar(fs).evaluate((e) => ({ label: e.getAttribute('aria-label'), text: e.getAttribute('aria-valuetext') }))
    check(`${where}: named, with its time in words`, Boolean(a.label) && / of 1 minute$/.test(a.text ?? ''), JSON.stringify(a))
  }
  // Fullscreen closed while its bar is being dragged.
  {
    const r = await rect(true)
    await win.mouse.move(r.x + r.w * 0.3, r.y)
    await win.mouse.down()
    await win.mouse.move(r.x + r.w * 0.6, r.y, { steps: 3 })
    await win.evaluate(() => window.__cp.player.getState().fullscreen.setIsFullscreen(false))
    await sleep(700)
    await win.mouse.up()
    const got = await seeks()
    check('the bar goes away under the pointer: no seek', got.length === 0, JSON.stringify(got))
  }
  // The same song twice: dragging in one never lands in the other.
  await win.evaluate((x) => {
    const a = window.__cp.player.getState().actions
    a.setSongList([{ ...x }, { ...x }], 0)
  }, songs[0])
  await sleep(1500)
  {
    const r = await rect(false)
    await seeks()
    await win.mouse.move(r.x + r.w * 0.3, r.y)
    await win.mouse.down()
    await win.mouse.move(r.x + r.w * 0.6, r.y, { steps: 3 })
    await win.evaluate(() => window.__cp.player.getState().actions.playNextSong())
    await sleep(200)
    await win.evaluate(() => window.__seeks.splice(0))
    await win.mouse.up()
    const got = await seeks()
    check('the second copy of the same song isn\'t sought', got.length === 0, JSON.stringify(got))
  }
  // Hour-long: nothing moves when it passes 59:59.
  if (long) {
    await win.evaluate((x) => window.__cp.player.getState().actions.setSongList([x], 0), long)
    await sleep(2500)
    const layout = () => win.evaluate(() => [...document.querySelectorAll('.cp-player-bar [data-testid^=player-button], .cp-player-bar [data-testid=player-progress-slider]')].map((e) => Math.round(e.getBoundingClientRect().left * 10) / 10))
    await win.evaluate(() => window.__cp.player.getState().actions.setPlayingState(false))
    await win.evaluate(() => window.__cp.player.getState().actions.setProgress(3599))
    await sleep(200)
    const a = await layout()
    await win.evaluate(() => window.__cp.player.getState().actions.setProgress(3600))
    await sleep(200)
    const b = await layout()
    check('59:59 → 1:00:00 moves nothing', JSON.stringify(a) === JSON.stringify(b), `${a} / ${b}`)
    const r = await rect(false)
    for (const f of [0.002, 0.5, 0.998]) {
      await win.mouse.move(r.x + r.w * f, r.y)
      await sleep(250)
      const t = await win.evaluate(() => {
        const e = [...document.querySelectorAll('[data-radix-popper-content-wrapper]')].at(-1)
        if (!e) return null
        const b = e.firstElementChild.getBoundingClientRect()
        return { l: b.left, r: b.right, b: b.bottom, w: b.width, text: e.textContent }
      })
      check(`the time over the bar at ${f} is inside the window, above the pointer`, t && t.l >= 0 && t.r <= 1280 && t.b <= r.y, JSON.stringify(t))
    }
  } else console.log('SKIP  no three-hour song in this library')
  check('no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
} catch (e) {
  failed++
  console.log(`FAIL  stopped: ${e.stack}`)
} finally {
  await s.close()
}
process.exit(failed ? 1 : 0)
