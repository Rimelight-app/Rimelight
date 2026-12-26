// A song that couldn't be played because the server was away: Play brings it
// back once the server is there, from where it was, with both engines. Until
// 0.7.5 the player bar said "playing" and nothing was heard; only another
// song helped (found in the last look before 0.8.0).
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-play-again.mjs
import path from 'node:path'
import { api, launch, libraryReady, login, RIG, sleep, startProxy } from './perf/lib.mjs'

const proxy = await startProxy(4539)
const songs = (await api('search3', { query: '', songCount: 100, albumCount: 0, artistCount: 0 })).searchResult3.song
  .filter((s) => s.duration >= 40 && s.size > 400_000 && /^(mp3|wav)$/.test(s.suffix))
  .slice(0, 5)
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}

for (const engine of ['html', 'mpv']) {
  await proxy.clear()
  const userData = path.join(RIG, `userdata-again-${engine}`)
  let s = await launch({ engine, userData, fresh: true, size: [1200, 760], login: false })
  let { win } = s
  const state = () =>
    win.evaluate(() => {
      const p = window.__cp.player.getState()
      const e = p.playerState.audioPlayerRef
      return { i: p.songlist.currentSongIndex, playing: p.playerState.isPlaying, sounds: Boolean(e && !e.paused), t: Math.round(e?.currentTime ?? -1), at: p.playerProgress.progress }
    })
  const away = () => win.locator('[data-testid=server-unreachable-pill], [data-testid*=pill]').filter({ hasText: /can.t reach/i }).count()
  const until = async (fn, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await fn()) return true
    return false
  }
  const play = (i) =>
    win.evaluate(([l, i]) => {
      const a = window.__cp.player.getState().actions
      a.setSongList(l, i)
      a.setPlayingState(true)
    }, [songs, i])
  /** Pressed once; then it must sound and move on. */
  const pressPlay = async () => {
    await win.keyboard.press('Space')
    await sleep(3500)
    const a = await state()
    await sleep(1500)
    return [a, await state()]
  }
  try {
    await login(win, proxy.url)
    await libraryReady(win)
    await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))

    // ---- before the song has begun
    await proxy.setRules(['*:down'])
    await play(2)
    const stopped = await until(async () => !(await state()).playing, 15_000)
    check(`${engine}: the server is away: it stops on the song and says so`, stopped && (await state()).i === 2 && (await away()) > 0, JSON.stringify(await state()))
    await win.keyboard.press('Space')
    const again = await until(async () => { const x = await state(); return !x.playing }, 15_000)
    check(`${engine}: Play while it is still away stops again`, again && (await state()).i === 2)
    await proxy.clear()
    check(`${engine}: the server is back: the message goes`, await until(async () => (await away()) === 0, 40_000))
    const [a, b] = await pressPlay()
    check(`${engine}: Play plays it`, a.i === 2 && a.playing && a.sounds && b.t > a.t, `${a.t} → ${b.t} s`)

    if (engine === 'html') {
      // ---- in the middle of a song: the connection breaks at a third of it.
      // (mpv takes a broken line for the end of the song and goes on to the
      // next one, as in 0.7.5; it stops there.)
      // One that hasn't been played yet: Chromium keeps what it has read.
      const long = songs[4]
      // How long the answer is depends on the format: ask for it once.
      const url = new URL(await win.evaluate(() => window.__cp.player.getState().playerState.audioPlayerRef.src))
      url.searchParams.set('id', long.id)
      const { byteLength } = await (await fetch(url)).arrayBuffer()
      await s.app.evaluate(({ session }) => session.defaultSession.clearCache())
      // From the break on nothing answers: it asks again at once.
      await proxy.setRules([`stream:id=${long.id}:cut=${Math.round(byteLength / 3)}:times=1`, '*:down'])
      await play(4)
      const broke = await until(async () => !(await state()).playing, (long.duration / 3 + 30) * 1000)
      const at = await state()
      check('html: it breaks off in the middle: it stops there', broke && at.i === 4 && at.t > 3 && at.t < long.duration - 5, JSON.stringify(at))
      await proxy.clear()
      await until(async () => (await away()) === 0, 40_000)
      const [c, d] = await pressPlay()
      check('html: Play goes on from there', c.i === 4 && c.sounds && c.t >= at.t && c.t <= at.t + 8 && d.t > c.t, `stopped at ${at.t} s, then ${c.t} → ${d.t} s`)
    }

    // ---- started while the server is away, with a song at 20 s
    await play(1)
    await until(async () => (await state()).i === 1 && (await state()).t >= 1, 15_000)
    await win.evaluate(() => {
      window.__cp.player.getState().playerState.audioPlayerRef.currentTime = 20
    })
    await sleep(6500) // it saves the place every 5 s
    // Else the song still plays from Chromium's own store, which is fine, too.
    await s.app.evaluate(({ session }) => session.defaultSession.clearCache())
    await s.close()
    await proxy.setRules(['*:down'])
    s = await launch({ engine, userData, size: [1200, 760], login: false, library: false })
    win = s.win
    await sleep(3000)
    await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
    await win.keyboard.press('Space')
    await sleep(1000)
    const quiet = await until(async () => !(await state()).playing, 15_000)
    const e = await state()
    check(`${engine}: started while the server is away: Play stops again, the place stays`, quiet && e.i === 1 && e.at >= 20 && e.at <= 30, JSON.stringify(e))
    await proxy.clear()
    await until(async () => (await away()) === 0, 70_000)
    const [f, g] = await pressPlay()
    check(`${engine}: the server is back: Play goes on from there`, f.i === 1 && f.sounds && f.t >= e.at && f.t <= e.at + 8 && g.t > f.t, `${e.at} s, then ${f.t} → ${g.t} s`)
    check(`${engine}: no page errors`, s.errors.filter((e) => !/Audio (load error|playback failed)|\[playback\]|\[mpv\] load failed/.test(e)).length === 0, s.errors.join(' | ').slice(0, 300))
  } catch (e) {
    check(`e2e-play-again, ${engine}`, false, String(e.stack ?? e).split('\n').slice(0, 3).join(' '))
  } finally {
    await s.close()
  }
}
await proxy.stop()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
