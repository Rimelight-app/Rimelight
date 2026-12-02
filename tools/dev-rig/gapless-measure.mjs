// Measures the gapless tone albums, keep-awake and playback CPU on the built
// app (pnpm electron:build first). Run through gapless-measure.sh (Xvfb and a
// private session bus).
//   ENGINE=mpv|html  node gapless-measure.mjs gaps [passes]   (default 5 passes
//                    per album = 10 measured cuts; FLAC also has a 44.1 -> 96
//                    kHz step per pass)
//   ENGINE=...       node gapless-measure.mjs keepawake [gnome|kde]
//   ENGINE=html      node gapless-measure.mjs cpu [seconds]
// MPV_BIN=<mpv>: another mpv for the mpv engine (e.g. a 0.41 build).
// RIMELIGHT_APP=<dir>: measure another build (e.g. a worktree of v0.6.3).
import { cpuByType, ENGINE, heapMB, processMetrics, sleep, writeResult } from './perf/lib.mjs'
import {
  ALBUMS,
  albumSongIds,
  analyseHtmlPass,
  analyseMpvPass,
  launchGapless,
  mpvIdleBetweenFiles,
  playFrom,
  state,
  until,
  waitForEnd,
} from './lib/gapless-rig.mjs'
import { median } from './lib/gap-analysis.mjs'
import { startInhibitProbe } from './lib/inhibit-probe.mjs'

const mode = process.argv[2] || 'gaps'
const engine = ENGINE

async function gaps(passes) {
  const s = await launchGapless({ engine, mpvBin: process.env.MPV_BIN })
  const out = { engine, mpv: null, albums: {} }
  try {
    if (engine === 'mpv') out.mpv = await s.win.evaluate(() => window.__cp.mpv.getState().status?.version)
    for (const key of ['flac', 'mp3']) {
      const a = ALBUMS[key]
      const ids = await albumSongIds(a.name)
      const runs = []
      for (let p = 0; p < passes; p++) {
        s.sink?.reset()
        const passStart = Date.now()
        let from = 0
        if (engine === 'html') {
          from = (await s.win.evaluate(() => window.__cp.levelProbe.now())) ?? 0
          await s.win.evaluate(() => window.__cp.levelProbe.clear())
        }
        await playFrom(s.win, a.name, a.tracks[0])
        if (engine === 'html') {
          const ok = await until(() => s.win.evaluate(() => window.__cp.levelProbe.start()), 5000)
          if (!ok) throw new Error('level probe could not attach')
        }
        const end = await waitForEnd(s.win, 70000)
        if (!end) throw new Error(`pass ${p + 1}: the album did not play to its end`)
        await sleep(800)
        const r = engine === 'mpv' ? analyseMpvPass(s.sink, key) : await analyseHtmlPass(s.win, from, ids.slice(1))
        if (engine === 'mpv') {
          const trace = s.trace(passStart)
          r.idleMs = mpvIdleBetweenFiles(trace)
          r.replaces = trace.filter((e) => e.cmd?.[0] === 'loadfile' && (e.cmd[2] ?? 'replace') === 'replace').length
          r.appends = trace.filter((e) => e.cmd?.[0] === 'loadfile' && e.cmd[2] === 'append').length
        }
        runs.push(r)
        console.log(`${key} pass ${p + 1}: ${JSON.stringify(engine === 'mpv' ? r.gaps.map((g) => g.shiftSamples).concat(r.rateStep ? [`step ${r.rateStep.ms} ms`] : [], [`idle ${r.idleMs?.join('/')} ms`]) : r.map((g) => g.gapMs ?? 'missing'))}`)
      }
      out.albums[key] = summarise(runs, key)
    }
  } finally {
    await s.close()
  }
  console.log(JSON.stringify(out, null, 2))
  writeResult(`gapless-${mode}`, out)
}

function summarise(runs, key) {
  if (engine === 'mpv') {
    const cuts = runs.flatMap((r) => r.gaps ?? [])
    const samples = cuts.map((g) => g.shiftSamples)
    const res = {
      cuts: cuts.length,
      medianSamples: median(samples),
      worstSamples: Math.max(...samples.map(Math.abs)),
      medianMs: median(cuts.map((g) => g.ms)),
      worstMs: Math.max(...cuts.map((g) => Math.abs(g.ms))),
      glitches: cuts.reduce((a, g) => a + g.glitches, 0),
      lost: cuts.filter((g) => g.lost).length,
      silenceElsewhere: runs.reduce((a, r) => a + (r.silenceElsewhere ?? 0), 0),
      dataShifts: cuts.filter((g) => g.dataShift).length,
      reopens: runs.map((r) => r.reopens),
      replaces: runs.map((r) => r.replaces),
      appends: runs.map((r) => r.appends),
      idleBetweenFilesMs: { median: median(runs.flatMap((r) => r.idleMs ?? [])), worst: Math.max(...runs.flatMap((r) => r.idleMs ?? [])) },
      complete: runs.map((r) => r.complete),
    }
    if (ALBUMS[key].rateStep) {
      const steps = runs.map((r) => r.rateStep?.ms).filter((x) => x !== undefined && x !== null)
      res.rateStep = { passes: steps.length, medianMs: median(steps), worstMs: Math.max(...steps) }
    }
    return res
  }
  const n = ALBUMS[key].tracks.length - 1
  const cuts = runs.flatMap((r) => r.slice(0, n))
  const gaps = cuts.map((c) => c.gapMs ?? Number.NaN)
  const res = {
    cuts: cuts.length,
    missing: cuts.filter((c) => c.missing).length,
    medianMs: median(gaps),
    worstMs: Math.max(...gaps),
    loudMs: Math.max(...cuts.map((c) => c.loudMs ?? 0)),
  }
  if (ALBUMS[key].rateStep) {
    const steps = runs.map((r) => r[n]?.gapMs).filter((x) => x !== undefined)
    res.rateStep = { passes: steps.length, medianMs: median(steps), worstMs: Math.max(...steps) }
  }
  return res
}

async function keepAwake(desktop) {
  const probe = await startInhibitProbe(desktop)
  const s = await launchGapless({ engine, mpvBin: process.env.MPV_BIN })
  // Electron's own blocker calls (none before 0.6.4).
  await s.app.evaluate(({ powerSaveBlocker }) => {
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
  const out = { engine, desktop }
  try {
    await playFrom(s.win, 'Neon Tides', 'Opening')
    await sleep(4000)
    out.playing = { held: probe.held(), sleepHeld: probe.sleepHeld().length }
    await s.win.evaluate(() => window.__cp.player.getState().actions.togglePlayPause())
    await sleep(4000)
    out.paused = { held: probe.held(), sleepHeld: probe.sleepHeld().length }
    out.electronBlocker = await s.app.evaluate(() => globalThis.__psb)
    out.log = probe.entries().map((e) => ({ api: e.api, method: e.method, args: e.args, cookie: e.cookie }))
  } finally {
    await s.close()
    probe.stop()
  }
  console.log(JSON.stringify(out, null, 2))
  writeResult(`keepawake-${desktop}`, out)
}

async function cpu(seconds) {
  const s = await launchGapless({ engine })
  const out = { engine, seconds }
  try {
    await playFrom(s.win, 'Neon Tides', 'Opening')
    await sleep(3000)
    out.cpu = await cpuByType(s.app, seconds * 1000)
    out.memMB = (await processMetrics(s.app)).filter((m) => m.type === 'Tab' || m.type === 'Renderer')
    out.heapMB = await heapMB(s.cdp)
    out.stillPlaying = (await state(s.win)).playing
  } finally {
    await s.close()
  }
  console.log(JSON.stringify(out, null, 2))
  writeResult('gapless-cpu', out)
}

if (mode === 'gaps') await gaps(Number(process.argv[3] || 5))
else if (mode === 'keepawake') await keepAwake(process.argv[3] || 'gnome')
else if (mode === 'cpu') await cpu(Number(process.argv[3] || 60))
else throw new Error(`unknown mode ${mode}`)
process.exit(0)
