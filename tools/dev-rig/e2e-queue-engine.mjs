// The queue and what plays (0.8.0, part D), with both engines:
//   html  one song on repeat goes on, two skips load one song, the queue and
//         its place survive a kill, a big queue comes back, the old server's
//         queue goes after a switch and stays when it is the same server
//   similar  songs that "Keep playing similar music" finds late are for the
//         queue they were asked for, and for no other
//   mpv   the right song after two very fast skips (D3); mpv that keeps
//         stopping is not started for ever, says so, and Play starts it (D4)
// Usage (from tools/dev-rig): perf/xrun.sh node e2e-queue-engine.mjs
//   ONLY=<regex on the check's name>
import { execFileSync } from 'node:child_process'
import http from 'node:http'
import path from 'node:path'
import { api, launch, libraryReady, login, ND, RIG, sleep, startProxy } from './perf/lib.mjs'

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}
const until = async (fn, ms = 8000, step = 100) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn()
    if (v || Date.now() > end) return v
    await sleep(step)
  }
}
const start = async (name, opts = {}) => {
  const s = await launch({ size: [1440, 900], userData: path.join(RIG, `userdata-${name}`), ...opts })
  await s.win.evaluate(() => window.__cp.app.getState().update.setOpenDialog(false)).catch(() => {})
  return s
}
const act = (s, name, ...args) => s.win.evaluate(({ name, args }) => window.__cp.player.getState().actions[name](...args), { name, args })
const now = (s) =>
  s.win.evaluate(() => {
    const p = window.__cp.player.getState()
    const el = p.playerState.audioPlayerRef
    return {
      ids: p.songlist.currentList.map((x) => x.id),
      id: p.songlist.currentSong?.id,
      index: p.songlist.currentSongIndex,
      playing: p.playerState.isPlaying,
      progress: p.playerProgress.progress,
      time: el?.currentTime ?? null,
      duration: el?.duration ?? null,
      paused: el?.paused ?? null,
      src: el?.src ?? '',
    }
  })
const group = async (name, fn) => {
  if (ONLY && !ONLY.test(name)) return
  const open = []
  try {
    await fn(async (...a) => {
      const s = await start(...a)
      open.push(s)
      return s
    })
  } catch (e) {
    check(name, false, String(e.message ?? e).split('\n')[0].slice(0, 200))
  } finally {
    for (const s of open) await s.close()
  }
}

const all = (await api('search3', { query: '', songCount: 500, albumCount: 0, artistCount: 0 })).searchResult3.song
const long = all.filter((x) => x.duration >= 35)
const short = all.filter((x) => x.duration <= 10)

await group('html', async (open) => {
  const s = await open('queue-engine', { fresh: true })
  const { win } = s
  // ---- one song on repeat, without gapless
  await win.evaluate(() => window.__cp.settings.getState().set({ gapless: false }))
  await act(s, 'setSongList', [short[0] ?? long[0]], 0)
  await act(s, 'toggleLoop')
  await until(async () => (await now(s)).time > 0.3)
  await win.evaluate(() => {
    const el = window.__cp.player.getState().playerState.audioPlayerRef
    el.currentTime = el.duration - 0.6
  })
  await sleep(2500)
  const again = await now(s)
  check('html: a queue of one song on repeat starts again', again.playing && !again.paused && again.time > 0.2 && again.time < 4, `${again.time?.toFixed(1)} s`)
  await act(s, 'toggleLoop')
  await act(s, 'toggleLoop')
  await win.evaluate(() => window.__cp.settings.getState().set({ gapless: true }))

  // ---- two skips in one moment
  const asked = []
  win.on('request', (r) => /\/rest\/stream/.test(r.url()) && asked.push(new URL(r.url()).searchParams.get('id')))
  await act(s, 'setSongList', long.slice(0, 5), 0)
  await until(async () => (await now(s)).time > 0.3)
  asked.length = 0
  await win.evaluate(() => {
    const { playNextSong } = window.__cp.player.getState().actions
    playNextSong()
    playNextSong()
  })
  await until(async () => (await now(s)).time > 0.3)
  const two = await now(s)
  check('html: two skips play the song two further', two.index === 2 && two.src.includes(long[2].id) && !asked.includes(long[1].id), `asked for ${new Set(asked).size} song(s)`)

  // ---- a kill right after a song change
  await act(s, 'playNextSong')
  await until(async () => (await now(s)).time > 6.2, 15000)
  const before = await now(s)
  const pid = s.app.process().pid
  process.kill(pid, 'SIGKILL')
  await sleep(1500)
  const t = await start('queue-engine')
  await until(async () => (await now(t)).ids.length > 0)
  const after = await now(t)
  check('html: after a kill the same queue and song', after.ids.join() === before.ids.join() && after.id === before.id, `${after.index}`)
  check('html: and the position, at most 5 s back', before.progress - after.progress <= 5 && after.progress > 0, `${before.progress} → ${after.progress} s`)

  // ---- 10 000 songs come back
  const big = Array.from({ length: 10_000 }, (_, i) => ({ ...all[i % all.length] }))
  await t.win.evaluate((songs) => window.__cp.player.getState().actions.setSongList(songs, 4321), big)
  await act(t, 'setPlayingState', false)
  await sleep(4000)
  await t.close()
  const u = await start('queue-engine')
  await until(async () => (await now(u)).ids.length > 0)
  const back = await now(u)
  check('html: 10 000 songs come back at their place', back.ids.length === 10_000 && back.index === 4321 && !back.playing, `${back.ids.length}, ${back.index}`)
  check('html: no page errors', s.errors.length + t.errors.length + u.errors.length === 0, [...s.errors, ...t.errors, ...u.errors].join(' | ').slice(0, 300))
  await u.close()
})

await group('server', async (open) => {
  // Another Navidrome that knows none of these songs.
  let silent = false
  const other = http.createServer((req, res) => {
    if (silent) return req.socket.destroy()
    const endpoint = new URL(req.url, 'http://x').pathname.split('/').pop().replace('.view', '')
    const base = { version: '1.16.1', type: 'navidrome', serverVersion: '0.64.2', openSubsonic: true }
    const body = endpoint === 'getSong' ? { ...base, status: 'failed', error: { code: 70, message: 'data not found' } } : { ...base, status: 'ok' }
    res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' })
    res.end(JSON.stringify({ 'subsonic-response': body }))
  })
  await new Promise((r) => other.listen(4547, '127.0.0.1', r))
  const proxy = await startProxy(4546)
  try {
    const s = await open('queue-server', { fresh: true })
    const { win } = s
    await act(s, 'setSongList', long.slice(0, 5), 1)
    await act(s, 'setPlayingState', false)
    await sleep(1500)
    const move = async (url) => {
      await win.evaluate((u) => window.__cp.app.setState((st) => {
          st.data.url = u
        }), url)
      await sleep(600)
      await win.reload()
      await sleep(3500)
    }
    await move(proxy.url)
    check('server: another address of the same server keeps the queue', (await now(s)).ids.length === 5)
    silent = true
    await move('http://127.0.0.1:4547')
    check('server: no answer, so nothing is thrown away', (await now(s)).ids.length === 5)
    silent = false
    await until(async () => (await now(s)).ids.length === 0, 40000)
    const gone = await now(s)
    check("server: another server doesn't keep the old one's queue", gone.ids.length === 0 && !gone.playing, `${gone.ids.length} songs`)
    await move(ND)
    check('server: and it stays gone', (await now(s)).ids.length === 0)
  } finally {
    proxy.stop()
    other.close()
  }
})

await group('similar', async (open) => {
  const proxy = await startProxy(4549)
  try {
    // The server asks services on the internet: that can take seconds.
    const slow = (ms) => proxy.setRules([`getSimilarSongs2:delay=${ms}`, `getSimilarSongs:delay=${ms}`])
    const s = await open('queue-similar', { fresh: true, login: false })
    await login(s.win, proxy.url)
    await libraryReady(s.win)
    const similar = (on) => s.win.evaluate((on) => window.__cp.settings.getState().set({ autoDj: on }), on)
    const play = async (songs) => {
      await act(s, 'setSongList', songs, 0)
      await act(s, 'setPlayingState', true)
    }
    const grows = (id) => until(async () => { const x = await now(s); return x.ids.length > 1 && x.ids[0] === id }, 9000)
    await similar(true)
    await slow(1500)
    await play([long[0]])
    await sleep(400)
    await play(long.slice(1, 4))
    await sleep(5000)
    let x = await now(s)
    check('similar songs found late are not added to another queue', x.ids.join() === long.slice(1, 4).map((y) => y.id).join(), `${x.ids.length} songs, 3 were chosen`)
    await play([long[0]])
    check('  the same song again: they are asked for again and come', await grows(long[0].id))
    await play([long[4]])
    check('and they come late to a queue that is still the same', await grows(long[4].id))
    await play([long[5]])
    await sleep(400)
    await similar(false)
    await sleep(5000)
    x = await now(s)
    check('switched off meanwhile: nothing is added', x.ids.length === 1, `${x.ids.length}`)
  } finally {
    proxy.stop()
  }
})

await group('mpv', async (open) => {
  const s = await open('queue-engine-mpv', { fresh: true, engine: 'mpv' })
  const { win } = s
  const main = s.app.process().pid
  const mpvs = () => {
    try {
      return execFileSync('pgrep', ['-P', String(main), '-x', 'mpv']).toString().trim().split('\n').filter(Boolean)
    } catch {
      return []
    }
  }
  // ---- D3: the first skip needs another sample rate, the second doesn't
  const hi = all.find((x) => x.samplingRate === 96000 && x.duration >= 20) ?? all.find((x) => x.samplingRate > 48000)
  if (hi) {
    const list = [long[0], hi, long[1], long[2]]
    let right = 0
    const TRIES = 10
    for (let i = 0; i < TRIES; i++) {
      await act(s, 'setSongList', list, 0)
      await until(async () => (await now(s)).time > 0.3)
      await win.evaluate((ms) => {
        const { playNextSong } = window.__cp.player.getState().actions
        playNextSong()
        setTimeout(playNextSong, ms)
      }, i % 2)
      await sleep(1600)
      const x = await now(s)
      // mpv reports the length of the file it really plays.
      if (x.index === 2 && Math.abs(x.duration - list[2].duration) < 1.5 && x.time > 0) right++
      else console.log(`      try ${i}: index ${x.index}, ${x.duration} s (${list[2].duration}), at ${x.time}`)
    }
    check('mpv: the right song after two very fast skips', right === TRIES, `${right} of ${TRIES}`)

    // The same two orders straight to the engine, 0 or 1 ms apart: closer
    // than the interface gets them (a media key and a click, say).
    await act(s, 'setSongList', list, 0)
    await until(async () => (await now(s)).time > 0.3)
    const lengths = await win.evaluate(
      async ({ hi, lo, tries }) => {
        const src = window.__cp.player.getState().playerState.audioPlayerRef.src
        const heard = { duration: null }
        window.api.mpv.onEvent((ev) => {
          if (ev.type === 'duration') heard.duration = ev.duration
        })
        const load = (id, samplerate) =>
          window.api.mpv.load({ url: src.replace(/([?&]id=)[^&]*/, `$1${id}`), kind: 'song', start: 0, paused: false, deviceKey: 'system', samplerate, softVolume: 100, hwVolume: null, quietStart: false, loop: false, speed: 1 }).catch(() => {})
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const out = []
        for (let i = 0; i < tries; i++) {
          await load(lo, 44100)
          await wait(400)
          load(hi, 96000)
          if (i % 2) await wait(1)
          load(lo, 44100)
          await wait(1500)
          out.push(Math.round(heard.duration))
        }
        return out
      },
      { hi: hi.id, lo: list[2].id, tries: TRIES },
    )
    const good = lengths.filter((x) => Math.abs(x - list[2].duration) <= 1).length
    check('mpv: … also when both orders reach the engine at once', good === TRIES, `${good} of ${TRIES}`)
  } else console.log('SKIP  mpv: two fast skips (no 96 kHz song in this library)')

  // ---- D4: mpv dies again and again
  await act(s, 'setSongList', long.slice(0, 3), 0)
  await until(async () => (await now(s)).time > 0.3)
  let kills = 0
  for (let i = 0; i < 8; i++) {
    const [pid] = (await until(async () => (mpvs().length ? mpvs() : null), 4000)) ?? []
    if (!pid || !(await now(s)).playing) break
    process.kill(Number(pid), 'SIGKILL')
    kills++
    await sleep(700)
  }
  const said = await until(async () => /mpv keeps stopping/i.test(await win.locator('body').innerText()), 6000)
  const stopped = await now(s)
  check('mpv: started again 3 times, then it stops', kills === 4 && !stopped.playing, `${kills} kills, ${stopped.playing ? 'still playing' : 'paused'}`)
  check('mpv: and says so', said)
  await act(s, 'togglePlayPause')
  const t0 = stopped.time
  check('mpv: Play starts it again', Boolean(await until(async () => (await now(s)).playing && (await now(s)).time > t0 + 0.3, 8000)), `${(await now(s)).time?.toFixed(1)} s`)
  check('mpv: no page errors', s.errors.length === 0, s.errors.join(' | ').slice(0, 300))
})
process.exit(failed ? 1 : 0)
