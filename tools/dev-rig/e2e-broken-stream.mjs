// A song whose connection breaks, goes silent or never answers, with both
// engines (0.8.1). Until 0.8.0 mpv took a broken line for the end of the song
// and went on to the next one, and a silent server left the built-in engine
// "playing" for ever.
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-broken-stream.mjs [html|mpv]
import path from 'node:path'
import { api, launch, libraryReady, login, RIG, sleep, startProxy } from './perf/lib.mjs'

const proxy = await startProxy(4541)
const songs = (await api('search3', { query: '', songCount: 200, albumCount: 0, artistCount: 0 })).searchResult3.song
  .filter((s) => s.duration >= 40 && s.duration <= 240 && s.size > 400_000 && /^(mp3|wav|flac)$/.test(s.suffix))
  .slice(0, 24)
// None is played after the one before it: mpv has fetched that one already.
if (songs.length < 24) throw new Error(`only ${songs.length} songs are long enough`)
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`)
  if (!ok) failed++
}

for (const engine of process.argv[2] ? [process.argv[2]] : ['html', 'mpv']) {
  await proxy.clear()
  const s = await launch({ engine, userData: path.join(RIG, `userdata-broken-${engine}`), fresh: true, size: [1200, 760], login: false })
  const { win } = s
  const state = () =>
    win.evaluate(() => {
      const p = window.__cp.player.getState()
      const e = p.playerState.audioPlayerRef
      return { i: p.songlist.currentSongIndex, playing: p.playerState.isPlaying, t: Math.round((e?.currentTime ?? -1) * 10) / 10, ready: e?.readyState }
    })
  const says = (text) => win.getByText(text).count()
  const until = async (fn, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await fn()) return true
    return false
  }
  const play = (i) =>
    win.evaluate(([l, i]) => {
      const a = window.__cp.player.getState().actions
      a.setSongList(l, i)
      a.setPlayingState(true)
    }, [songs, i])
  const jump = (t) => win.evaluate((t) => { window.__cp.player.getState().playerState.audioPlayerRef.currentTime = t }, t)
  /** How many bytes the engine gets for this song (the format may be another). */
  const size = async (i) => {
    const src = await win.evaluate(() => { const e = window.__cp.player.getState().playerState.audioPlayerRef; return e.src })
    const url = new URL(src)
    url.searchParams.set('id', songs[i].id)
    return (await (await fetch(url)).arrayBuffer()).byteLength
  }
  const fresh = () => s.app.evaluate(({ session }) => session.defaultSession.clearCache())
  const errors = () => s.errors.filter((e) => !/Audio (load error|playback failed)|\[playback\]|\[mpv\] load failed/.test(e))
  try {
    await login(win, proxy.url)
    await libraryReady(win)
    await win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
    await play(22)
    await until(async () => (await state()).t > 0.5, 15_000)

    // ---- the line breaks at a third, the server is there
    await proxy.setRules([`stream:id=${songs[0].id}:cut=${Math.round((await size(0)) / 3)}:times=1`])
    await fresh()
    await play(0)
    const third = songs[0].duration / 3
    let far = 0
    let back = 0
    let left = false
    const end = Date.now() + (third + 25) * 1000
    while (Date.now() < end && far < third + 6 && !left) {
      const x = await state()
      if (x.i !== 0) left = true
      else if (x.ready > 0) {
        back = Math.max(back, far - x.t)
        far = Math.max(far, x.t)
      }
      await sleep(100)
    }
    check(`${engine}: the line breaks in the middle: the song goes on from there`, !left && far >= third + 6 && back <= 1.5, { third: Math.round(third), far, back: Math.round(back * 10) / 10, left })
    check(`${engine}: without a message`, (await says(/couldn.t play|isn.t loading/i)) === 0)

    // ---- the same, and nothing answers from then on
    await proxy.setRules([`stream:id=${songs[2].id}:cut=${Math.round((await size(2)) / 3)}:times=1`, '*:down'])
    await fresh()
    await play(2)
    const stopped = await until(async () => !(await state()).playing, (songs[2].duration / 3 + 40) * 1000)
    const at = await win.evaluate(() => window.__cp.player.getState().playerProgress.progress)
    check(`${engine}: it breaks and the server is away: it stops there and says so`, stopped && (await state()).i === 2 && at > 3 && at < songs[2].duration - 5 && (await says(/can.t reach/i)) > 0, { at, ...(await state()) })
    await proxy.clear()
    await until(async () => (await says(/can.t reach/i)) === 0, 40_000)
    await win.keyboard.press('Space')
    const on = await until(async () => { const x = await state(); return x.i === 2 && x.t > at + 1.5 && x.t < at + 9 }, 12_000)
    check(`${engine}: Play goes on from there`, on, { at, ...(await state()) })

    // ---- a file that really ends early (its tags say more): the next song,
    // soon, and not the same place again and again
    await proxy.setRules([`stream:id=${songs[4].id}:short=${Math.round((await size(4)) / 4)}`])
    await fresh()
    await play(4)
    const quarter = songs[4].duration / 4
    await until(async () => (await state()).t > quarter - 3, (quarter + 15) * 1000)
    const next = await until(async () => { const x = await state(); return x.i === 5 && x.t > 0.5 }, 15_000)
    check(`${engine}: a file that is really shorter: the next song follows`, next, await state())

    // ---- slow, but alive
    await proxy.setRules([`stream:id=${songs[8].id}:delay=12000`])
    await fresh()
    await play(8)
    let told = false
    const slow = await until(async () => { told ||= (await says(/isn.t loading|couldn.t play/i)) > 0; const x = await state(); return x.i === 8 && x.t > 1 }, 30_000)
    check(`${engine}: an answer that takes 12 s: it plays, no message`, slow && !told, await state())

    // ---- never answers the first time
    await proxy.setRules([`stream:id=${songs[10].id}:hang:times=1`])
    await fresh()
    await play(10)
    const saidSo = await until(async () => (await says(/isn.t loading/i)) > 0, 30_000)
    check(`${engine}: no answer at all: after a while it says so and tries again`, saidSo)
    check(`${engine}: the second try plays`, await until(async () => { const x = await state(); return x.i === 10 && x.t > 1 }, 10_000), await state())

    // ---- never answers
    await proxy.setRules([`stream:id=${songs[12].id}:hang`])
    await fresh()
    await play(12)
    const gaveUp = await until(async () => (await says(/couldn.t play/i)) > 0, 55_000)
    check(`${engine}: never an answer: it says it couldn't play it`, gaveUp, await state())
    check(`${engine}: and the next song plays`, await until(async () => { const x = await state(); return x.i === 13 && x.t > 1 }, 10_000), await state())

    // ---- goes silent in the middle, once
    await proxy.setRules([`stream:id=${songs[16].id}:stall=${Math.round((await size(16)) / 3)}:times=1`])
    await fresh()
    await play(16)
    const where = songs[16].duration / 3
    const passed = await until(async () => { const x = await state(); return x.i !== 16 || x.t > where + 4 }, (where + 50) * 1000)
    check(`${engine}: silent in the middle: it goes on from there`, passed && (await state()).i === 16, { where: Math.round(where), ...(await state()) })

    // ---- paused while nothing comes: nobody waits, no message
    await proxy.setRules([`stream:id=${songs[18].id}:hang:times=1`])
    await fresh()
    await play(18)
    await sleep(4000)
    await win.keyboard.press('Space')
    await sleep(25_000)
    const p = await state()
    check(`${engine}: paused while nothing comes: it stays paused, without a message`, p.i === 18 && !p.playing && (await says(/isn.t loading|couldn.t play/i)) === 0, p)
    await win.keyboard.press('Space')
    check(`${engine}: and Play plays it`, await until(async () => { const x = await state(); return x.i === 18 && x.t > 1 }, 35_000), await state())

    // ---- one song on repeat, and its line breaks
    await proxy.setRules([`stream:id=${songs[20].id}:cut=${Math.round((await size(20)) / 3)}:times=1`])
    await fresh()
    await win.evaluate(() => { const g = window.__cp.player.getState; for (let i = 0; i < 3 && g().playerState.loopState !== 2; i++) g().actions.toggleLoop() })
    await play(20)
    const tenth = songs[20].duration / 3
    let top = 0
    let fell = false
    const stop = Date.now() + (tenth + 25) * 1000
    while (Date.now() < stop && top < tenth + 5 && !fell) {
      const x = await state()
      if (x.ready > 0) {
        if (x.t < top - 2) fell = true
        top = Math.max(top, x.t)
      }
      await sleep(100)
    }
    check(`${engine}: a song on repeat whose line breaks: on from there, not from the start`, top >= tenth + 5 && !fell, { third: Math.round(tenth), top, fell })
    await proxy.clear()
    await jump(songs[20].duration - 3)
    check(`${engine}: and at its real end it starts again`, await until(async () => { const x = await state(); return x.i === 20 && x.t > 0.5 && x.t < 8 }, 12_000), await state())
    check(`${engine}: no page errors`, errors().length === 0, errors().join(' | ').slice(0, 300))
  } catch (e) {
    check(`e2e-broken-stream, ${engine}`, false, String(e.stack ?? e).split('\n').slice(0, 3).join(' '))
  } finally {
    await s.close()
  }
}
await proxy.stop()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
