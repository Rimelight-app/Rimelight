// Gapless playback and keep-awake on the built app (pnpm electron:build first),
// one engine per run. Run through e2e-gapless.sh (Xvfb + a private session bus):
//   ENGINE=mpv  tools/dev-rig/e2e-gapless.sh [filter]
//   ENGINE=html tools/dev-rig/e2e-gapless.sh [filter]
// MPV_BIN=<mpv>: another mpv (e.g. a 0.41 build; the system one may be older).
//
// The app signs in through perf/fault-proxy.mjs (it counts every request and
// can break chosen ones). mpv plays the pretend EW200 into the pcm sink (sample
// checks); the built-in engine is checked with the level probe and the two
// song elements (window.__cp.htmlElement). Queue edits use the store's
// actions (what the menus call). Keep-awake is read from the inhibit stub on
// the session bus (GNOME's SessionManager) and from Electron's blocker.
import fs from 'node:fs'
import path from 'node:path'
import { median } from './lib/gap-analysis.mjs'
import {
  analyseHtmlPass,
  analyseMpvPass,
  launchGapless,
  until,
} from './lib/gapless-rig.mjs'
import { startInhibitProbe } from './lib/inhibit-probe.mjs'
import { api, ENGINE, RIG, sleep, startProxy } from './perf/lib.mjs'

const engine = ENGINE
const mpv = engine === 'mpv'
const filter = process.argv[2] ? new RegExp(process.argv[2], 'i') : null

const probe = await startInhibitProbe('gnome')
const proxy = await startProxy(Number(process.env.FAULT_PORT || 4536))
// mpv: the first two checks read samples (pcm sink); the rest run on mpv's
// real-time null output (see launchGapless).
const sampleChecks = ['tone album: the cuts', 'MP3 cuts (encoder padding): reported']
const usePcm = !mpv || !filter || sampleChecks.some((n) => filter.test(n))
let s = await launchGapless({ engine, server: proxy.url, mpvBin: process.env.MPV_BIN, pcm: usePcm })
let { app, win } = s
/** Closes the app; kills it if it doesn't quit within 15 s. */
async function closeApp(x) {
  const done = await Promise.race([x.close().then(() => true), sleep(15000).then(() => false)])
  if (!done) {
    // Where the main process is stuck (diagnostics for a quit that hangs).
    try {
      const pid = x.app.process().pid
      const tasks = fs.readdirSync(`/proc/${pid}/task`)
      const info = tasks.map((t) => {
        const r = (f) => {
          try {
            return fs.readFileSync(`/proc/${pid}/task/${t}/${f}`, 'utf8').trim()
          } catch {
            return '?'
          }
        }
        return `${r('comm')}:${r('wchan')}`
      })
      const kids = fs
        .readdirSync('/proc')
        .filter((d) => /^\d+$/.test(d))
        .filter((d) => {
          try {
            return fs.readFileSync(`/proc/${d}/stat`, 'utf8').split(') ')[1].split(' ')[1] === String(pid)
          } catch {
            return false
          }
        })
        .map((d) => {
          try {
            return fs.readFileSync(`/proc/${d}/comm`, 'utf8').trim() + ':' + fs.readFileSync(`/proc/${d}/stat`, 'utf8').split(') ')[1].split(' ')[0]
          } catch {
            return d
          }
        })
      console.log(`QUITHANG main ${pid}: ${info.join(' ')} | children: ${kids.join(' ')}`)
    } catch (e) {
      console.log('QUITHANG (no info)', String(e))
    }
    try {
      x.app.process().kill('SIGKILL')
    } catch {}
    await sleep(500)
  }
  return done
}
const hookBlocker = () => app.evaluate(({ powerSaveBlocker }) => {
  globalThis.__psb = []
  const start = powerSaveBlocker.start.bind(powerSaveBlocker)
  const stop = powerSaveBlocker.stop.bind(powerSaveBlocker)
  powerSaveBlocker.start = (type) => {
    const id = start(type)
    globalThis.__psb.push({ t: Date.now(), call: 'start', type, id })
    return id
  }
  powerSaveBlocker.stop = (id) => {
    globalThis.__psb.push({ t: Date.now(), call: 'stop', id })
    return stop(id)
  }
})
await hookBlocker()

// ---- runner
let passed = 0
let failed = 0
const report = {}
async function test(name, fn) {
  if (filter && !filter.test(name)) return
  try {
    const r = await fn()
    if (r !== undefined) report[name] = r
    passed++
    console.log(`PASS  ${name}${r !== undefined ? `  ${JSON.stringify(r).slice(0, 400)}` : ''}`)
  } catch (e) {
    failed++
    report[name] = `FAIL: ${String(e?.message || e)}`
    console.log(`FAIL  ${name}: ${String(e?.message || e).split('\n')[0].slice(0, 400)}`)
    await win.screenshot({ path: `/tmp/e2e-gapless-${engine}-fail-${name.replace(/\W+/g, '_')}.png` }).catch(() => {})
  } finally {
    await proxy.clear().catch(() => {})
    await stop()
  }
}
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg)
}

// ---- state
const st = () =>
  win.evaluate(() => {
    const p = window.__cp.player.getState()
    return {
      title: p.songlist.currentSong?.title ?? null,
      id: p.songlist.currentSong?.id ?? null,
      index: p.songlist.currentSongIndex,
      ids: p.songlist.currentList.map((x) => x.id),
      playing: p.playerState.isPlaying,
      progress: p.playerProgress.progress,
      error: p.playerState.playbackError,
      out: window.__cp.mpv.getState().output,
      mpvEl: window.__cp.mpvElement(),
      html: window.__cp.htmlElement(),
      sleep: window.__cp.sleep.getState().until,
    }
  })
const activeSlot = (x) => x.html?.findIndex((e) => e.active) ?? -1
const elTime = (x) => (mpv ? x.mpvEl?.time : x.html?.find((e) => e.active)?.time) ?? 0
const elPaused = (x) => (mpv ? x.mpvEl?.paused : x.html?.find((e) => e.active)?.paused) ?? true

async function albumSongs(name) {
  const r = await api('search3', { query: name, albumCount: 5, songCount: 0, artistCount: 0 })
  const a = r.searchResult3.album.find((x) => x.name === name)
  return (await api('getAlbum', { id: a.id })).album.song.sort((x, y) => x.track - y.track)
}
const flac = await albumSongs('Rig Gapless') // 3 x 8 s at 44.1/16, then 96/24
const mp3 = await albumSongs('Rig Gapless MP3')
const [G1, G2, G3, G4] = flac

/** Calls player store actions in the page: call('setNextOnQueue', [song]). */
const call = (name, ...args) =>
  win.evaluate(([n, a]) => window.__cp.player.getState().actions[n](...a), [name, args])
const setSleep = (v) => win.evaluate((x) => window.__cp.sleep.getState().set(x), v)
const setLoop = (loop) =>
  win.evaluate((l) => {
    const g = () => window.__cp.player.getState()
    for (let i = 0; i < 3 && g().playerState.loopState !== l; i++) g().actions.toggleLoop()
  }, loop)

async function playList(songs, index = 0, { loop = 0, timed = true } = {}) {
  const t0 = Date.now()
  await win.evaluate(([l, i]) => window.__cp.player.getState().actions.setSongList(l, i), [songs, index])
  await setLoop(loop)
  await call('setPlayingState', true)
  const ok = await until(async () => {
    const x = await st()
    // With mpv's pcm output the position comes late (see launchGapless).
    return x.id === songs[index].id && x.playing && (!timed || elTime(x) > 0.1) ? x : null
  }, 15000)
  expect(ok, `${songs[index].title} did not start`)
  return t0
}
async function stop() {
  await call('setPlayingState', false).catch(() => {})
  await setSleep(null).catch(() => {})
  await setLoop(0).catch(() => {})
}
const waitTitle = (id, ms = 15000) =>
  until(async () => {
    const x = await st()
    return x.id === id ? x : null
  }, ms)
/** Waits until the song `id` plays (store), and returns the state then. */
const waitPlaying = (id, ms = 15000) =>
  until(async () => {
    const x = await st()
    return x.id === id && x.playing && elTime(x) > 0.05 ? x : null
  }, ms, 50)

// Settings (mpv device list).
async function openAudioSettings() {
  if (!(await win.locator('[data-testid=output-info]').count())) {
    await win.locator('nav button:has(svg.lucide-settings)').click()
    await sleep(600)
    await win.getByText(/^Player & Audio$/).first().click()
    await sleep(600)
  }
}
async function pickSelect(rowLabel, optionText) {
  const combo = win
    .getByText(rowLabel, { exact: true })
    .first()
    .locator('xpath=ancestor::div[.//*[@role="combobox"]][1]')
    .locator('[role=combobox]')
    .first()
  await combo.scrollIntoViewIfNeeded()
  await combo.click()
  await sleep(300)
  await win.getByRole('option', { name: optionText }).first().click()
  await sleep(500)
}

// Gapless step evidence.
const trace = (t) => s.trace(t)
const replacesOf = (t, id) =>
  trace(t).filter((e) => e.cmd?.[0] === 'loadfile' && e.cmd[2] === 'replace' && (!id || String(e.cmd[1]).includes(`id=${id}`)))
const appendsOf = (t, id) =>
  trace(t).filter((e) => e.cmd?.[0] === 'loadfile' && e.cmd[2] === 'append' && (!id || String(e.cmd[1]).includes(`id=${id}`)))
/** Steps from A to B since t without reloading B (mpv: no replace; html: the elements swapped). */
async function steppedGaplessly(t, toId, slotBefore) {
  if (mpv) return replacesOf(t, toId).length === 0 && appendsOf(t, toId).length > 0
  const x = await st()
  return activeSlot(x) !== slotBefore
}
/** Collects messages shown in the page (toasts, pills) every 100 ms until stopped. */
function watchText(re) {
  const seen = new Set()
  let on = true
  ;(async () => {
    while (on) {
      const m = await win.evaluate((src) => document.body.innerText.match(new RegExp(src, 'g')) ?? [], re.source).catch(() => [])
      for (const x of m) seen.add(x)
      await sleep(100)
    }
  })()
  return {
    stop: () => {
      on = false
      return [...seen]
    },
  }
}
const streamRequests = async (id) => (await proxy.log()).recent.filter((r) => r.endpoint === 'stream' && r.id === id).length

// =================== gapless ===================

await test('tone album: the cuts', async () => {
  s.sink?.reset()
  const from = mpv ? 0 : ((await win.evaluate(() => window.__cp.levelProbe.now())) ?? 0)
  if (!mpv) await win.evaluate(() => window.__cp.levelProbe.clear())
  const t0 = await playList(flac, 0, { timed: !mpv })
  if (!mpv) expect(await until(() => win.evaluate(() => window.__cp.levelProbe.start()), 5000), 'level probe')
  // Built-in engine: the next song waits in the other element at its start.
  let standby = null
  if (!mpv) {
    standby = await until(async () => {
      const x = await st()
      const sb = x.html?.find((e) => !e.active)
      return x.id === G1.id && sb?.songId === G2.id && sb.readyState >= 3 ? sb : null
    }, 9000)
    expect(standby && standby.time === 0 && standby.paused, `next song not waiting at 0: ${JSON.stringify(standby)}`)
  }
  let atFour = null
  if (mpv) {
    atFour = await until(async () => {
      const x = await st()
      return x.id === G4.id && x.out?.output?.rate === 96000 ? x : null
    }, 40000)
  }
  const end = await until(async () => {
    const x = await st()
    return x.index === 3 && !x.playing ? x : null
  }, 50000, 250)
  expect(end, 'album did not play to its end')
  await sleep(800)
  if (mpv) {
    const r = analyseMpvPass(s.sink, 'flac')
    const line = await win.evaluate(() => document.querySelector('[data-testid=output-line]')?.dataset.output ?? null)
    expect(r.complete, `not every sample played (${r.matched} of ${r.refLength})`)
    for (const g of r.gaps) expect(g.shiftSamples === 0 && g.glitches === 0, `cut at ${g.cut}: ${JSON.stringify(g)}`)
    expect(atFour, 'the 96 kHz song did not show 96 kHz output')
    expect(replacesOf(t0).length === 1, `${replacesOf(t0).length} loadfile replace (expected the first song only)`)
    const learned = await win.evaluate(() => Object.values(window.__cp.bitPerfect.getState().devices).flatMap((d) => d.learnedUnsupported ?? []))
    expect(learned.length === 0, `learned unsupported rates after the rate step: ${learned}`)
    return { gaps: r.gaps.map((g) => g.shiftSamples), rateStepMs: r.rateStep?.ms, out96: atFour?.out?.output, outputLine: line }
  }
  const gaps = await analyseHtmlPass(win, from, [G2.id, G3.id, G4.id])
  const cut = gaps.slice(0, 2)
  expect(cut.every((g) => !g.missing), `song changes missing: ${JSON.stringify(gaps)}`)
  expect(median(cut.map((g) => g.gapMs)) <= 50, `median gap ${median(cut.map((g) => g.gapMs))} ms`)
  expect(gaps.every((g) => (g.loudMs ?? 0) === 0), `two songs at once: ${JSON.stringify(gaps)}`)
  return { gapsMs: gaps.map((g) => g.gapMs), standby }
})

await test('MP3 cuts (encoder padding): reported', async () => {
  s.sink?.reset()
  const from = mpv ? 0 : ((await win.evaluate(() => window.__cp.levelProbe.now())) ?? 0)
  await playList(mp3, 0, { timed: !mpv })
  const end = await until(async () => {
    const x = await st()
    return x.index === 2 && !x.playing ? x : null
  }, 40000, 250)
  expect(end, 'did not play to its end')
  await sleep(800)
  if (mpv) {
    const r = analyseMpvPass(s.sink, 'mp3')
    return { gapsSamples: r.gaps.map((g) => g.shiftSamples), complete: r.complete }
  }
  return { gapsMs: (await analyseHtmlPass(win, from, [mp3[1].id, mp3[2].id])).map((g) => g.gapMs) }
})

if (mpv && usePcm) {
  await closeApp(s)
  s = await launchGapless({ engine, server: proxy.url, mpvBin: process.env.MPV_BIN, pcm: false })
  ;({ app, win } = s)
  await hookBlocker()
}

await test('natural step: no reload, one request per song', async () => {
  // Media cache off: every load is a new URL (_cb token), so a second
  // download would show here, and songs are told apart by id.
  await win.evaluate(() => window.__cp.app.getState().pages.setMediaCacheEnabled(false))
  await proxy.resetLog()
  const t0 = await playList(flac.slice(0, 3))
  const slot = activeSlot(await st())
  expect(await waitPlaying(G2.id, 12000), 'second song did not start')
  const gapless = await steppedGaplessly(t0, G2.id, slot)
  expect(await waitPlaying(G3.id, 12000), 'third song did not start')
  await sleep(500)
  const counts = [await streamRequests(G1.id), await streamRequests(G2.id), await streamRequests(G3.id)]
  await win.evaluate(() => window.__cp.app.getState().pages.setMediaCacheEnabled(true))
  expect(gapless, 'the step reloaded the next song')
  expect(counts.every((n) => n === 1), `stream requests per song: ${counts}`)
  return { requests: counts, replaces: mpv ? replacesOf(t0).length : undefined }
})

/** Plays G1..G3 from G1, does `edit` 2 s in, lets G1 end; returns what plays next. */
async function editThenEnd(edit, list = flac.slice(0, 3), index = 0, opts = {}) {
  const t0 = await playList(list, index, opts)
  const first = list[index].id
  const slot = activeSlot(await st())
  await sleep(2000)
  await edit()
  await sleep(400)
  const next = await until(async () => {
    const x = await st()
    return x.id !== first || (opts.loop === 2 && x.progress === 0 && elTime(x) < 2 && Date.now() - t0 > 8000) ? x : null
  }, 12000, 100)
  return { t0, slot, next }
}

await test('queue edit: Play next', async () => {
  const { t0, slot, next } = await editThenEnd(() => call('setNextOnQueue', [G3]))
  expect(next?.id === G3.id, `next was ${next?.title}`)
  expect(await steppedGaplessly(t0, G3.id, slot), 'not gapless')
})
await test('queue edit: remove the next song', async () => {
  const { t0, slot, next } = await editThenEnd(() => call('removeSongFromQueue', G2.id))
  expect(next?.id === G3.id, `next was ${next?.title}`)
  expect(await steppedGaplessly(t0, G3.id, slot), 'not gapless')
})
await test('queue edit: reorder', async () => {
  const { t0, slot, next } = await editThenEnd(() => call('moveInQueue', 2, 1))
  expect(next?.id === G3.id, `next was ${next?.title}`)
  expect(await steppedGaplessly(t0, G3.id, slot), 'not gapless')
})
await test('queue edit: shuffle on and off', async () => {
  const { t0, slot, next } = await editThenEnd(async () => {
    await call('toggleShuffle')
    await call('toggleShuffle')
  })
  expect(next?.id === G2.id, `next was ${next?.title}`)
  expect(await steppedGaplessly(t0, G2.id, slot), 'not gapless')
})
await test('repeat all at the last song: the first', async () => {
  const { t0, slot, next } = await editThenEnd(async () => {}, flac.slice(0, 3), 2, { loop: 1 })
  expect(next?.id === G1.id && next.index === 0, `next was ${next?.title} (${next?.index})`)
  expect(await steppedGaplessly(t0, G1.id, slot), 'not gapless')
})
await test('repeat one: the same song again', async () => {
  const t0 = await playList(flac.slice(0, 3), 0, { loop: 2 })
  const again = await until(async () => {
    const x = await st()
    return Date.now() - t0 > 8500 && x.id === G1.id && elTime(x) < 3 && x.playing ? x : null
  }, 14000, 100)
  expect(again, 'did not start again')
  expect((await st()).index === 0, 'moved on')
  if (mpv) expect(appendsOf(t0).length === 0, 'a next song was queued with repeat one')
})
await test('last song, repeat off: stops at its end, queue kept', async () => {
  await playList(flac.slice(0, 3), 2)
  const end = await until(async () => {
    const x = await st()
    return !x.playing ? x : null
  }, 12000, 100)
  expect(end && end.index === 2 && end.ids.length === 3, `state ${JSON.stringify(end && { i: end.index, n: end.ids.length })}`)
  if (mpv) expect(appendsOf(Date.now() - 12000).length === 0, 'something was queued after the last song')
})

await test('sleep timer "end of song": stops after the song, the next never plays', async () => {
  await playList(flac.slice(0, 3))
  await sleep(1500)
  await setSleep('track')
  const after = await waitTitle(G2.id, 12000)
  expect(after, 'did not move to the next song')
  const sinkBefore = s.sink ? s.sink.segments.reduce((a, x) => a + x.dataFrames, 0) : 0
  let maxTime = 0
  let played = false
  for (let i = 0; i < 20; i++) {
    const x = await st()
    maxTime = Math.max(maxTime, elTime(x))
    if (x.playing || !elPaused(x)) played = true
    await sleep(150)
  }
  const sinkAfter = s.sink ? s.sink.segments.reduce((a, x) => a + x.dataFrames, 0) : 0
  expect(!played && maxTime === 0, `next song played: time ${maxTime}, playing ${played}`)
  if (mpv) {
    // Up to one device buffer of the first song may still arrive after the switch.
    expect(sinkAfter - sinkBefore < 44100 * 0.2, `${sinkAfter - sinkBefore} frames played after the song ended`)
  }
  return { maxTime }
})

/**
 * Built-in engine: with the media cache on, Chromium plays a song it already
 * downloaded this session from its cache (a broken server doesn't matter
 * then). The failure checks turn it off, so every load is a new download.
 */
const mediaCache = (on) => win.evaluate((v) => window.__cp.app.getState().pages.setMediaCacheEnabled(v), on)

await test('next song broken (404): retry once, then "Couldn\'t play" and skip', async () => {
  await mediaCache(false)
  await proxy.setRules([`stream:id=${G2.id}:404`])
  await proxy.resetLog()
  const w = watchText(/Couldn.t play [^\n]*/)
  await playList(flac.slice(0, 3))
  const third = await waitPlaying(G3.id, 25000)
  await sleep(300)
  const toast = w.stop().find((x) => x.includes('Gapless 2')) ?? null
  const tries = await streamRequests(G2.id)
  await mediaCache(true)
  expect(third, 'did not skip to the third song')
  expect(toast?.includes('Gapless 2'), `toast: ${toast}`)
  return { toast, g2Requests: tries }
})

await test('server down while the next song prefetches: "Can\'t reach" and pause', async () => {
  // The next song's download fails (connection dropped, as when the server
  // goes away), and the server stays down: at the song change the error
  // path finds it unreachable.
  await mediaCache(false)
  await proxy.setRules([`stream:id=${G2.id}:drop`])
  const w = watchText(/Can.t reach [^\n]*/)
  await playList(flac.slice(0, 3))
  await sleep(3000)
  await proxy.setRules(['*:down'])
  const paused = await until(async () => {
    const x = await st()
    return !x.playing ? x : null
  }, 25000, 200)
  await sleep(1500)
  const text = w.stop()[0] ?? null
  await proxy.clear()
  await mediaCache(true)
  expect(paused, 'did not pause')
  expect(text, 'no "Can\'t reach" message')
  return { on: paused.title, text }
})

if (mpv) {
  await test('mpv: pause over 60 s (device released), resume: next step still gapless', async () => {
    await playList(flac.slice(0, 3))
    await sleep(1500)
    await call('setPlayingState', false)
    await sleep(62000)
    const t1 = Date.now()
    await call('setPlayingState', true)
    expect(await waitPlaying(G1.id, 10000), 'did not resume')
    const resumedWith = replacesOf(t1, G1.id).length
    const slot = -1
    expect(await waitPlaying(G2.id, 12000), 'next song did not start')
    expect(resumedWith === 1, `resume reloads the song once (got ${resumedWith})`)
    expect(await steppedGaplessly(t1, G2.id, slot), 'next step not gapless after the release')
  })

  await test('mpv: device change mid-song: next step still gapless', async () => {
    await playList(flac.slice(0, 3))
    await sleep(1000)
    const t1 = Date.now()
    // Settings → Player & Audio → Output device: the song continues there.
    await openAudioSettings()
    await pickSelect('Output device', /^System default$/)
    await win.keyboard.press('Escape')
    const moved = replacesOf(t1, G1.id).length
    expect(await waitPlaying(G2.id, 14000), 'next song did not start')
    const ok = await steppedGaplessly(t1, G2.id, -1)
    await call('setPlayingState', false)
    await openAudioSettings()
    await pickSelect('Output device', /SIMGOT EW200/)
    await win.keyboard.press('Escape')
    expect(moved === 1, `the song was reloaded on the new device ${moved} times`)
    expect(ok, 'not gapless after the device change')
  })

  await test('mpv: manual skip right after a gapless rate change plays at the right rate', async () => {
    await playList(flac, 2)
    const at96 = await until(async () => {
      const x = await st()
      return x.id === G4.id && x.out?.output?.rate === 96000 ? x : null
    }, 15000)
    expect(at96, 'gapless step to 96 kHz not seen')
    await call('playPrevSong')
    const back = await until(async () => {
      const x = await st()
      return x.id === G3.id && x.out?.output?.rate === 44100 && x.out?.source?.rate === 44100 ? x : null
    }, 10000)
    expect(back, `previous song not at 44.1 kHz: ${JSON.stringify((await st()).out?.output)}`)
    await call('playNextSong')
    const fwd = await until(async () => {
      const x = await st()
      return x.id === G4.id && x.out?.output?.rate === 96000 ? x : null
    }, 10000)
    expect(fwd, `next song not at 96 kHz: ${JSON.stringify((await st()).out?.output)}`)
    return { rates: [at96.out.output.rate, back.out.output.rate, fwd.out.output.rate] }
  })
}

await test('queue edit in the last 200 ms: the wrong song plays at most one load', async () => {
  // The store moves on when mpv (or the element) starts the next song, a
  // little before the last one is heard to end. Aim the edit at the last
  // ~200 ms before that step; if it lands after the step, try a bit earlier.
  let applied = false
  let lead = 0
  for (const before of [250, 350, 450, 600]) {
    await proxy.resetLog()
    await playList(flac.slice(0, 3))
    await until(async () => {
      const x = await st()
      return elTime(x) >= 7 ? x : null
    }, 12000, 20)
    applied = await win.evaluate(
      ([g1, g3, ms]) =>
        new Promise((resolve) => {
          const p = () => window.__cp.player.getState()
          const el = p().playerState.audioPlayerRef
          const left = (el.duration || 8) - el.currentTime
          setTimeout(() => {
            if (p().songlist.currentSong?.id !== g1) return resolve(false)
            p().actions.setNextOnQueue([g3])
            resolve(true)
          }, Math.max(0, left * 1000 - ms))
        }),
      [G1.id, G3, before],
    )
    lead = before
    if (applied) break
    await stop()
  }
  expect(applied, 'the edit never landed before the song change')
  const seen = []
  const t = Date.now()
  while (Date.now() - t < 4000) {
    const x = await st()
    seen.push([Date.now() - t, x.title])
    await sleep(50)
  }
  const final = await st()
  const g2For = seen.filter(([, title]) => title === 'Gapless 2').length * 50
  expect(final.id === G3.id && final.playing, `ended on ${final.title}`)
  expect(g2For <= 1500, `Gapless 2 shown for ${g2For} ms`)
  return { editMsBeforeEnd: lead, g2ShownMs: g2For, g2Requests: await streamRequests(G2.id) }
})

await test('radio: nothing queued, plays as before', async () => {
  const q = new URLSearchParams({ u: 'admin', p: 'test1234', v: '1.16.1', c: 'rig', id: G1.id })
  const streamUrl = `${proxy.url}/rest/stream?${q}`
  await api('createInternetRadioStation', { streamUrl, name: 'Rig Radio', homepageUrl: 'http://127.0.0.1/' })
  const radios = (await api('getInternetRadioStations')).internetRadioStations.internetRadioStation ?? []
  const radio = radios.find((r) => r.name === 'Rig Radio')
  const t0 = Date.now()
  await call('setPlayRadio', [radio], 0)
  await call('setPlayingState', true)
  const playing = await until(async () => {
    const x = await st()
    return x.playing ? x : null
  }, 10000)
  await sleep(1500)
  const x = await st()
  const held = probe.sleepHeld().length
  await call('clearPlayerState')
  for (const r of radios) await api('deleteInternetRadioStation', { id: r.id })
  expect(playing, 'radio did not play')
  if (mpv) expect(appendsOf(t0).length === 0, 'something was queued for radio')
  else expect(x.html === null, 'the song player is used for radio')
  return { keepAwakeHeld: held }
})

await test('"Keep playing similar music": the added songs are queued before the last song ends', async () => {
  await win.evaluate(() => window.__cp.settings.getState().set({ autoDj: true }))
  const t0 = await playList([G1])
  const grown = await until(async () => {
    const x = await st()
    return x.ids.length > 1 && x.id === G1.id ? x : null
  }, 7000)
  expect(grown, 'no songs added before the song ended')
  const nextId = grown.ids[1]
  const queued = await until(async () => {
    if (mpv) return appendsOf(t0, nextId).length > 0
    const x = await st()
    return x.id === G1.id && x.html?.find((e) => !e.active)?.songId === nextId
  }, 6000)
  const slot = activeSlot(await st())
  const moved = await waitTitle(nextId, 10000)
  await win.evaluate(() => window.__cp.settings.getState().set({ autoDj: false }))
  expect(queued, 'the added song was not prepared as next')
  expect(moved, 'did not move to the added song')
  expect(await steppedGaplessly(t0, nextId, slot), 'not gapless')
  return { added: grown.ids.length - 1 }
})

await test('gapless switch off: as before (no next prepared, a fresh load per song)', async () => {
  await win.evaluate(() => window.__cp.settings.getState().set({ gapless: false }))
  await proxy.resetLog()
  const t0 = await playList(flac.slice(0, 3))
  const slot = activeSlot(await st())
  expect(await waitPlaying(G2.id, 12000), 'second song did not start')
  expect(await waitPlaying(G3.id, 12000), 'third song did not start')
  const x = await st()
  await win.evaluate(() => window.__cp.settings.getState().set({ gapless: true }))
  if (mpv) {
    expect(appendsOf(t0).length === 0, 'something was appended')
    expect(replacesOf(t0).length === 3, `${replacesOf(t0).length} loadfile replace for 3 songs`)
  } else {
    expect(activeSlot(x) === slot, 'the elements swapped')
    expect(x.html.every((e) => e.active || e.songId === null), 'a next song was loaded')
  }
})

await test('after a gapless step: scrobble, Now Playing, Continue, media session, lyrics follow', async () => {
  await win.evaluate(() => window.__cp.settings.getState().set({ syncQueue: true }))
  const neon = await albumSongs('Neon Tides')
  const [A, B] = neon
  await proxy.resetLog()
  const t0 = await playList(neon.slice(0, 3))
  await sleep(1000)
  // Near A's end (the store progress resumes from the element).
  await win.evaluate((d) => {
    window.__cp.player.getState().playerState.audioPlayerRef.currentTime = d
  }, A.duration - 4)
  const slot = activeSlot(await st())
  expect(await waitPlaying(B.id, 12000), 'B did not start')
  const gapless = await steppedGaplessly(t0, B.id, slot)
  await call('setMainDrawerState', true)
  await call('setLyricsState', true)
  await sleep(6000)
  const log = (await proxy.log()).recent
  const scrobblesA = log.filter((r) => r.endpoint === 'scrobble' && r.id === A.id && /submission=true/.test(r.url ?? r.query ?? '')).length
  const nowPlaying = (await api('getNowPlaying')).nowPlaying?.entry?.map((e) => e.id) ?? []
  const saves = log.filter((r) => r.endpoint === 'savePlayQueue')
  const queue = (await api('getPlayQueue')).playQueue
  const meta = await win.evaluate(() => navigator.mediaSession.metadata?.title ?? null)
  const lyrics = await api('getLyricsBySongId', { id: B.id })
  const firstLine = lyrics.lyricsList?.structuredLyrics?.[0]?.line?.find((l) => l.value?.trim())?.value
  const shown = await win.evaluate(() => document.body.innerText)
  await call('closeDrawer')
  await win.evaluate(() => window.__cp.settings.getState().set({ syncQueue: false }))
  expect(gapless, 'the step was not gapless')
  expect(nowPlaying.includes(B.id), `Now Playing: ${nowPlaying}`)
  expect(queue?.current === B.id, `saved queue current ${queue?.current} (saves: ${saves.length})`)
  expect(meta === B.title, `media session title ${meta}`)
  expect(!firstLine || shown.includes(firstLine), `lyrics line "${firstLine}" not shown`)
  return { scrobbleRequestsA: scrobblesA, nowPlaying, savedCurrent: queue?.current, meta, lyricsLine: firstLine ?? null }
})

// Scrobbles: Navidrome's play count of A went up by one (submission).
await test('after a gapless step: the first song is scrobbled once', async () => {
  const before = (await api('getSong', { id: G1.id })).song.playCount ?? 0
  await playList(flac.slice(0, 3))
  expect(await waitPlaying(G2.id, 12000), 'did not step')
  await sleep(1500)
  const after = (await api('getSong', { id: G1.id })).song.playCount ?? 0
  expect(after - before === 1, `play count ${before} → ${after}`)
  return { playCount: [before, after] }
})

// =================== keep awake ===================
const ours = () => probe.held().filter((e) => e.api === 'org.gnome.SessionManager')
const psb = () => app.evaluate(() => globalThis.__psb)
const holding = () => app.evaluate(() => globalThis.__rimelightKeepAwake?.() ?? null)

await test('keep awake: blocker on within 1 s of play (song)', async () => {
  await sleep(3000)
  expect(!(await holding()), 'held before playing')
  const t = Date.now()
  await win.evaluate((l) => window.__cp.player.getState().actions.setSongList(l, 0), flac.slice(0, 3))
  await call('setPlayingState', true)
  const on = await until(() => holding(), 3000, 50)
  const dbus = probe.since(t).find((e) => e.method === 'Inhibit')
  expect(on, 'not held')
  expect(dbus && dbus.t * 1000 - t <= 1000, `Inhibit after ${dbus ? Math.round(dbus.t * 1000 - t) : '∞'} ms`)
  return { ms: Math.round(dbus.t * 1000 - t), flags: dbus.args?.[3] }
})

await test('keep awake: no off/on across song changes, off within 3 s of the queue end', async () => {
  const t = Date.now()
  await win.evaluate((l) => window.__cp.player.getState().actions.setSongList(l, 0), flac.slice(0, 3))
  await call('setPlayingState', true)
  const end = await until(async () => {
    const x = await st()
    return x.index === 2 && !x.playing ? Date.now() : null
  }, 30000, 100)
  expect(end, 'did not reach the end')
  const off = await until(async () => ((await holding()) ? null : Date.now()), 5000, 100)
  const calls = (await psb()).filter((c) => c.t >= t)
  const stops = calls.filter((c) => c.call === 'stop')
  expect(off && off - end <= 3000, `released ${off ? off - end : '∞'} ms after the end`)
  expect(stops.length === 1 && stops[0].t >= end, `blocker calls during the album: ${JSON.stringify(calls.map((c) => c.call))}`)
  return { releasedAfterMs: off - end, calls: calls.map((c) => c.call) }
})

await test('keep awake: off within 3 s of pause', async () => {
  await playList(flac.slice(0, 3))
  expect(await until(() => holding(), 2000), 'not held while playing')
  const t = Date.now()
  await call('setPlayingState', false)
  const off = await until(async () => ((await holding()) ? null : Date.now()), 5000, 100)
  expect(off && off - t <= 3000, `released after ${off ? off - t : '∞'} ms`)
  return { ms: off - t }
})

await test('keep awake: off on "Can\'t reach"', async () => {
  await playList(flac.slice(0, 3))
  await proxy.setRules(['*:down'])
  // A seek makes the engine read again from the (now unreachable) server.
  await win.evaluate(() => {
    const el = window.__cp.player.getState().playerState.audioPlayerRef
    el.currentTime = 0.5
  })
  await call('playNextSong')
  const paused = await until(async () => {
    const x = await st()
    return !x.playing ? Date.now() : null
  }, 20000, 200)
  const off = await until(async () => ((await holding()) ? null : Date.now()), 5000, 100)
  await proxy.clear()
  expect(paused, 'did not pause')
  expect(off && off - paused <= 3000, `released ${off ? off - paused : '∞'} ms after the pause`)
})

await test('keep awake: setting off → never on', async () => {
  await win.evaluate(() => window.__cp.settings.getState().set({ keepAwake: false }))
  const t = Date.now()
  await playList(flac.slice(0, 3))
  await sleep(2500)
  const calls = (await psb()).filter((c) => c.t >= t && c.call === 'start')
  await win.evaluate(() => window.__cp.settings.getState().set({ keepAwake: true }))
  expect(calls.length === 0, `${calls.length} blocker starts with the setting off`)
})

const report2 = path.join(RIG, `e2e-gapless-${engine}-${Date.now()}.json`)
await test('keep awake: quitting releases it', async () => {
  await playList(flac.slice(0, 3))
  expect(await until(() => holding(), 2000), 'not held')
  const before = ours().length
  const t = Date.now()
  // Quit; the blocker must be given back right away (will-quit), whatever
  // the rest of the quit does (it is killed after 15 s; reported).
  const closing = closeApp(s)
  const released = await until(() => (probe.since(t).some((e) => e.method === 'Uninhibit') ? Date.now() : null), 5000, 50)
  const closed = await closing
  expect(before >= 1, 'nothing held before quitting')
  expect(released, 'not released when quitting')
  expect(ours().length === 0, `still held after quit: ${JSON.stringify(ours())}`)
  return { releasedAfterMs: released - t, appQuitWithin15s: closed }
}).catch(() => {})

// =================== music on this computer ===================
await test('music on this computer: gapless too', async () => {
  const dir = fs.mkdtempSync(path.join(RIG, 'gapless-local-'))
  const src = path.join(RIG, 'music', 'Rig Gapless', 'Rig Gapless')
  for (const f of fs.readdirSync(src)) if (/^0[123] /.test(f)) fs.copyFileSync(path.join(src, f), path.join(dir, f))
  await closeApp(s)
  s = await launchGapless({
    engine,
    userData: path.join(RIG, `userdata-gapless-local-${engine}`),
    mpvBin: process.env.MPV_BIN,
    pcm: false,
    signIn: false,
  })
  ;({ app, win } = s)
  await win.evaluate((d) => window.api.localLibrary.addPath(d), dir)
  const lib = await until(async () => {
    const x = await win.evaluate(() => window.api.localLibrary.state())
    return !x.scanning && x.tracks >= 3 ? x : null
  }, 30000)
  expect(lib, 'local folder not scanned')
  await win.locator('[data-testid=login-local]').click()
  await until(async () => (await win.locator('input[name="url"]').count()) === 0, 8000)
  const c = await win.evaluate(() => window.api.localLibrary.connect())
  const localApi = async (endpoint, params = {}) => {
    const salt = Math.random().toString(16).slice(2, 10)
    const { createHash } = await import('node:crypto')
    const t = createHash('md5').update(c.password + salt).digest('hex')
    const q = new URLSearchParams({ u: c.username, t, s: salt, v: '1.16.1', c: 'e2e', f: 'json', ...params })
    return (await (await fetch(`${c.url}/rest/${endpoint}?${q}`)).json())['subsonic-response']
  }
  const albums = (await localApi('getAlbumList2', { type: 'alphabeticalByName', size: 50 })).albumList2.album
  const album = await localApi('getAlbum', { id: albums.find((a) => a.name === 'Rig Gapless').id })
  const songs = album.album.song.sort((a, b) => a.track - b.track)
  const from = mpv ? 0 : ((await win.evaluate(() => window.__cp.levelProbe.now())) ?? 0)
  const t0 = await playList(songs)
  if (!mpv) await until(() => win.evaluate(() => window.__cp.levelProbe.start()), 5000)
  const slot = activeSlot(await st())
  expect(await waitPlaying(songs[1].id, 14000), 'second song did not start')
  const gapless = await steppedGaplessly(t0, songs[1].id, slot)
  const end = await until(async () => {
    const x = await st()
    return x.index === 2 && !x.playing ? x : null
  }, 20000, 200)
  expect(gapless, 'not gapless')
  expect(end, 'did not play to the end')
  if (!mpv) {
    const g = await analyseHtmlPass(win, from, [songs[1].id, songs[2].id])
    expect(g.every((x) => !x.missing && x.gapMs <= 50 && x.loudMs === 0), JSON.stringify(g))
    return { gapsMs: g.map((x) => x.gapMs), url: c.url }
  }
  return { url: c.url, replaces: replacesOf(t0).length, appends: appendsOf(t0).length }
})

fs.writeFileSync(report2, JSON.stringify(report, null, 2))
console.log(`${passed} passed, ${failed} failed`)
await closeApp(s).catch(() => {})
proxy.stop()
probe.stop()
process.exit(failed ? 1 : 0)
