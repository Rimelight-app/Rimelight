// The 0.7.1 scenario runner: plays the 8 speed scenarios of the 0.7.1 request
// on the built app, in Glass and Liquid Glass, at 100 % and 150 % scaling,
// and writes one JSON report.
//
// This rig has no GPU, so frame rates here say nothing about the glass. What
// it measures is main-thread work, per scenario:
//   loaf      long animation frames (over 50 ms, Long Animation Frames API):
//             count, worst, and where the longest script of each came from
//   frames    main-thread time per frame interval from Chromium's trace
//             (perf/trace-frames.mjs): work = script + style + layout + paint,
//             p99 / worst / total ms, each part on its own, and counters
//             (style recalcs and elements, layouts and objects, paints, rAF
//             callbacks, timers)
//   react     commits; components mounted; components that were already on
//             screen and rendered again ("rerenders"), by component
//   storage   localStorage writes (count, characters, by key)
//   maps      canvas.toDataURL calls (Liquid Glass lens maps encoded)
//
// Usage (from tools/dev-rig; build first with
//   RIMELIGHT_PERF_NAMES=1 pnpm electron:build   – keeps component names):
//   perf/xrun-scenarios.sh                         everything (≈20 min)
//   THEMES=liquid-glass SCALES=1 ONLY=1,2 perf/xrun-scenarios.sh
//   OUT=perf/baseline-0.7.0.json perf/xrun-scenarios.sh
// Env: THEMES=glass,liquid-glass  SCALES=1,1.5  ONLY=<scenario numbers>
//      REPEAT=N (runs each launch N times; the report keeps the median run
//      of each scenario by work.total)  OUT=<file>  LABEL=<text>
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {
  api,
  findAlbum,
  findPlaylist,
  launch,
  RIG,
  repo,
  sleep,
} from './lib.mjs'
import { framesFromTrace } from './trace-frames.mjs'
import { clickFullscreen } from '../lib/open-fullscreen.mjs'

const THEMES = (process.env.THEMES || 'glass,liquid-glass').split(',')
const SCALES = (process.env.SCALES || '1,1.5').split(',').map(Number)
const ONLY = process.env.ONLY ? process.env.ONLY.split(',').map(Number) : null
const REPEAT = Number(process.env.REPEAT || 1)
const DIP = [1600, 900]

const TRACE_CATEGORIES = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'blink.user_timing',
  'v8',
].join(',')

// Installed before the app's scripts run: a React DevTools-style hook that
// counts what each commit rendered, localStorage writes, lens map encodes
// and long animation frames.
const INIT = () => {
  if (window.__perf) return
  const S = (window.__perf = {
    commits: 0,
    mounts: 0,
    rerenders: 0,
    byName: {},
    ls: 0,
    lsChars: 0,
    lsKeys: {},
    maps: 0,
    loafs: [],
    // Components that were on screen when the scenario began, and how often
    // they rendered again (the 0.7.1 pass rule for scrolling).
    roots: new Set(),
    old: new WeakSet(),
    oldRerenders: 0,
    oldByName: {},
  })
  S.markOld = () => {
    S.old = new WeakSet()
    S.oldRerenders = 0
    S.oldByName = {}
    for (const root of S.roots) {
      const stack = [root.current]
      while (stack.length) {
        const f = stack.pop()
        S.old.add(f)
        if (f.alternate) S.old.add(f.alternate)
        let c = f.child
        while (c) {
          stack.push(c)
          c = c.sibling
        }
      }
    }
  }
  const PERFORMED_WORK = 1
  // Function, class, forwardRef, memo, simple memo components.
  const COMPONENT = new Set([0, 1, 11, 14, 15])
  const nameOf = (f) => {
    const t = f.type
    if (!t) return '?'
    const inner = t.render || t.type || t
    return (
      t.displayName || inner.displayName || inner.name || t.name || 'anonymous'
    )
  }
  const walk = (rootFiber) => {
    const stack = [rootFiber]
    while (stack.length) {
      const f = stack.pop()
      const alt = f.alternate
      if (COMPONENT.has(f.tag)) {
        if (!alt) S.mounts++
        else if (f.flags & PERFORMED_WORK) {
          S.rerenders++
          const n = nameOf(f)
          S.byName[n] = (S.byName[n] || 0) + 1
          if (S.old.has(f) || S.old.has(alt)) {
            S.oldRerenders++
            S.oldByName[n] = (S.oldByName[n] || 0) + 1
          }
        }
      }
      // A subtree that bailed out keeps its old child list: nothing in it ran.
      if (!alt || f.child !== alt.child) {
        let c = f.child
        while (c) {
          stack.push(c)
          c = c.sibling
        }
      }
    }
  }
  const renderers = new Map()
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers,
    supportsFiber: true,
    inject(r) {
      const id = renderers.size + 1
      renderers.set(id, r)
      return id
    },
    onCommitFiberRoot(_id, root) {
      S.commits++
      S.roots.add(root)
      try {
        walk(root.current)
      } catch {}
    },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onScheduleFiberRoot() {},
    checkDCE() {},
  }
  const setItem = Storage.prototype.setItem
  Storage.prototype.setItem = function (k, v) {
    if (this === window.localStorage) {
      S.ls++
      S.lsChars += String(v).length
      S.lsKeys[k] = (S.lsKeys[k] || 0) + 1
    }
    return setItem.call(this, k, v)
  }
  const toDataURL = HTMLCanvasElement.prototype.toDataURL
  HTMLCanvasElement.prototype.toDataURL = function (...a) {
    S.maps++
    return toDataURL.apply(this, a)
  }
  if (
    typeof OffscreenCanvas !== 'undefined' &&
    OffscreenCanvas.prototype.convertToBlob
  ) {
    const toBlob = OffscreenCanvas.prototype.convertToBlob
    OffscreenCanvas.prototype.convertToBlob = function (...a) {
      S.maps++
      return toBlob.apply(this, a)
    }
  }
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        S.loafs.push({
          t: e.startTime,
          d: Math.round(e.duration),
          b: Math.round(e.blockingDuration),
          s: (e.scripts || [])
            .map((x) => ({
              d: Math.round(x.duration),
              f: x.sourceFunctionName || x.invoker || '',
              u: (x.sourceURL || '').split('/').pop(),
              p: x.sourceCharPosition,
            }))
            .sort((a, b) => b.d - a.d)
            .slice(0, 3),
        })
    }).observe({ type: 'long-animation-frame', buffered: true })
  } catch {}
}

function gitDescribe() {
  try {
    return (
      execSync('git rev-parse --short HEAD', { cwd: repo }).toString().trim() +
      (execSync('git status --porcelain -- src electron', { cwd: repo })
        .toString()
        .trim()
        ? '+dirty'
        : '')
    )
  } catch {
    return 'unknown'
  }
}

async function runLaunch(theme, scale) {
  const s = await launch({
    userData: `${RIG}/userdata-scen-${theme}-${scale}`,
    size: DIP,
    args: [`--force-device-scale-factor=${scale}`],
    // 0.7.0 needs this for the real (bending) Liquid Glass on a computer
    // without a GPU; 0.7.1 has no such switch and always bends.
    env: { RIMELIGHT_GPU: 'on' },
  })
  const { win, app } = s
  await win.context().addInitScript(INIT)
  await win.reload()
  await win.waitForLoadState('domcontentloaded')
  await sleep(3000)
  await win
    .evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
    .catch(() => {})
  await win.evaluate((t) => window.__cp.theme.getState().setTheme(t), theme)
  await sleep(800)
  const scen = {}

  const go = async (h, wait = 2500) => {
    await win.evaluate((x) => (window.location.hash = x), h)
    await sleep(wait)
  }
  const perfColours = (
    await api('search3', {
      query: 'Perf Song',
      songCount: 10,
      albumCount: 0,
      artistCount: 0,
    })
  ).searchResult3.song
    .filter((x) => x.artist === 'Perf Rig')
    .sort((a, b) => a.title.localeCompare(b.title))
  const threeHours = (
    await api('getAlbum', { id: (await findAlbum('Three Hours')).id })
  ).album.song
  const p10k = await findPlaylist('Big Playlist 10000')
  const faultAlbum = await findAlbum('Fault Test')

  const play = async (songs, index = 0) => {
    await win.evaluate(
      ([list, i]) => {
        const a = window.__cp.player.getState().actions
        a.setSongList(list, i)
        a.setPlayingState(true)
      },
      [songs, index],
    )
    await sleep(1500)
  }
  // A song playing from the start: the player bar, backdrop and progress
  // are as in use. (The fake audio output plays in real time.)
  await play(threeHours)
  const cdp = await win.context().newCDPSession(win)
  const measure = async (name, fn) => {
    if (ONLY && !ONLY.includes(Number.parseInt(name, 10))) return
    // Settle, then take counters.
    await win.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        ),
    )
    await sleep(500)
    await win.evaluate(() => window.__perf.markOld())
    let before = await win.evaluate(() => ({
      ...window.__perf,
      roots: undefined,
      old: undefined,
      markOld: undefined,
      byName: { ...window.__perf.byName },
      lsKeys: { ...window.__perf.lsKeys },
      loafN: window.__perf.loafs.length,
      now: performance.now(),
    }))
    const events = []
    const onData = (e) => events.push(...e.value)
    cdp.on('Tracing.dataCollected', onData)
    await cdp.send('Tracing.start', {
      categories: TRACE_CATEGORIES,
      transferMode: 'ReportEvents',
    })
    const t0 = Date.now()
    let failure = null
    try {
      await fn()
    } catch (e) {
      failure = String(e.message ?? e)
        .split('\n')[0]
        .slice(0, 200)
      console.log(`${theme} ${scale}x | ${name} FAILED: ${failure}`)
      await win.keyboard.press('Escape').catch(() => {})
    }
    const ms = Date.now() - t0
    // Let the last frames land in the trace.
    await sleep(300)
    const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
    await cdp.send('Tracing.end')
    await done
    cdp.off('Tracing.dataCollected', onData)
    const after = await win.evaluate(() => ({
      ...window.__perf,
      roots: undefined,
      old: undefined,
      markOld: undefined,
    }))
    // The page loaded again during the scenario (13): its counts began at 0.
    if (after.commits < before.commits)
      before = {
        ...before,
        commits: 0,
        mounts: 0,
        rerenders: 0,
        ls: 0,
        lsChars: 0,
        maps: 0,
        loafN: 0,
        byName: {},
        lsKeys: {},
      }
    const loafs = after.loafs.slice(before.loafN)
    const byName = {}
    for (const [k, v] of Object.entries(after.byName)) {
      const d = v - (before.byName[k] || 0)
      if (d) byName[k] = d
    }
    const lsKeys = {}
    for (const [k, v] of Object.entries(after.lsKeys)) {
      const d = v - (before.lsKeys[k] || 0)
      if (d) lsKeys[k] = d
    }
    const top = Object.fromEntries(
      Object.entries(byName)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15),
    )
    scen[name] = {
      ms,
      ...(failure ? { failure } : {}),
      loaf: {
        count: loafs.length,
        worst: Math.max(0, ...loafs.map((l) => l.d)),
        list: loafs
          .slice(0, 12)
          .map(
            (l) =>
              `${l.d} ms: ${l.s.map((x) => `${x.f}@${x.u}:${x.p} ${x.d}ms`).join(', ') || 'no script'}`,
          ),
      },
      frames: framesFromTrace(events),
      react: {
        commits: after.commits - before.commits,
        mounts: after.mounts - before.mounts,
        rerenders: after.rerenders - before.rerenders,
        top,
        // Of those: components that were already on screen when it began.
        onScreen: after.oldRerenders,
        onScreenTop: Object.fromEntries(
          Object.entries(after.oldByName)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 12),
        ),
      },
      storage: {
        writes: after.ls - before.ls,
        chars: after.lsChars - before.lsChars,
        keys: lsKeys,
      },
      maps: after.maps - before.maps,
    }
    const r = scen[name]
    console.log(
      `${theme} ${scale}x | ${name.padEnd(22)} loaf ${r.loaf.count} (worst ${r.loaf.worst}) | work p99 ${r.frames?.work.p99} worst ${r.frames?.work.worst} total ${r.frames?.work.total} | style el ${r.frames?.counters.styleElements} | rerenders ${r.react.rerenders} (on screen ${r.react.onScreen}) | ls ${r.storage.writes} | maps ${r.maps}`,
    )
  }

  const main = async () => {
    const box = await win.locator('#main-scroll-area').boundingBox()
    return box ?? { x: 300, y: 200, width: 900, height: 500 }
  }
  const wheel = async (steps, dy, gap) => {
    const b = await main()
    await win.mouse.move(b.x + b.width / 2, b.y + Math.min(b.height / 2, 300))
    for (let i = 0; i < steps; i++) {
      await win.mouse.wheel(0, dy)
      await sleep(gap)
    }
  }

  // 1. The Albums grid, wheel steps down (5 006 albums; 80 steps of 240 px).
  await go('/library/albums', 3500)
  await measure('1 albums-scroll', () => wheel(80, 240, 50))

  // 2. The 10 000-song playlist as a table.
  await go(`/library/playlists/${p10k.id}`, 4000)
  await measure('2 playlist-scroll', () => wheel(80, 240, 50))

  // 3. Queue panel 5× then Lyrics 5× on Albums, the big playlist and Home.
  const toggle = async (testId) => {
    await win.locator(`[data-testid="${testId}"]`).first().click()
    await sleep(700)
  }
  await play(perfColours, 0)
  for (const [i, page] of [
    ['a', '/library/albums'],
    ['b', `/library/playlists/${p10k.id}`],
    ['c', '/'],
  ]) {
    await go(page, 3000)
    await measure(`3${i} panels`, async () => {
      for (let k = 0; k < 5; k++) {
        await toggle('player-queue-button')
        await toggle('player-queue-button')
      }
      for (let k = 0; k < 5; k++) {
        await toggle('player-lyrics-button')
        await toggle('player-lyrics-button')
      }
    })
  }

  // 4. The fullscreen player 3×.
  await go('/', 2500)
  await measure('4 fullscreen', async () => {
    for (let k = 0; k < 3; k++) {
      await clickFullscreen(win)
      await sleep(1600)
      await win.evaluate(() =>
        window.__cp.player.getState().fullscreen.setIsFullscreen(false),
      )
      await sleep(1200)
    }
  })

  // 5. Five songs with very different covers (white, black, red, blue, green).
  await go('/library/albums', 3000)
  await play(perfColours, 0)
  await sleep(1500)
  await measure('5 song-changes', async () => {
    for (let k = 0; k < 4; k++) {
      await win.locator('[data-testid="player-button-next"]').first().click()
      await sleep(2200)
    }
  })

  // 6. 10 tooltips in the player bar, then 3 menus: right-click on a song,
  //    the album's "more" menu, the right-click menu on an album card.
  await go(`/library/albums/${faultAlbum.id}`, 3000)
  await measure('6 tooltips-menus', async () => {
    const ids = [
      'player-button-shuffle',
      'player-button-prev',
      'player-button-pause',
      'player-button-next',
      'player-button-loop',
      'player-like-button',
      'player-lyrics-button',
      'player-queue-button',
      'player-volume-popover-button',
      // Until 0.8.0 this place held the button for the fullscreen player.
      (await win.locator('[data-testid="track-fullscreen-button"]').count())
        ? 'track-fullscreen-button'
        : 'player-mini-button',
    ]
    for (const id of ids) {
      // The mouse itself, as a user would (a disabled button too).
      const b = await win
        .locator(`[data-testid="${id}"]`)
        .first()
        .boundingBox()
        .catch(() => null)
      if (b) {
        await win.mouse.move(b.x + b.width / 2, b.y + b.height / 2, {
          steps: 4,
        })
        await sleep(900)
      }
      await win.mouse.move(5, 5)
      await sleep(150)
    }
    await win
      .locator('[data-test-id="table-row"]')
      .nth(1)
      .click({ button: 'right', timeout: 5000 })
    await sleep(700)
    await win.keyboard.press('Escape')
    await sleep(400)
    const more = win
      .locator('[data-testid="album-more-button"], button[aria-label*="ore"]')
      .first()
    if (await more.count()) {
      await more.click()
      await sleep(700)
      await win.keyboard.press('Escape')
      await sleep(400)
    }
    await go('/library/albums', 2500)
    await win
      .locator('[data-testid="card-image-link"]')
      .first()
      .click({ button: 'right', timeout: 5000 })
    await sleep(700)
    await win.keyboard.press('Escape')
    await sleep(400)
  })

  // 7. Resizing the window by its edge for 3 s (width 1600 → 1300 → 1600).
  await go('/library/albums', 3000)
  await measure('7 resize', async () => {
    await app.evaluate(async ({ BrowserWindow, webContents }, [w, h]) => {
      const bw = webContents
        .getAllWebContents()
        .map((c) => BrowserWindow.fromWebContents(c))
        .find(Boolean)
      const t0 = Date.now()
      while (Date.now() - t0 < 3000) {
        const p = (Date.now() - t0) / 3000
        const k = p < 0.5 ? p * 2 : 2 - p * 2
        bw.setSize(Math.round(w - 300 * k), h)
        await new Promise((r) => setTimeout(r, 16))
      }
      bw.setSize(w, h)
    }, DIP)
    await sleep(500)
  })

  // 8. 30 s on Home, playing, nothing touched.
  await play(threeHours)
  await go('/', 4000)
  await measure('8 idle', () => sleep(30_000))

  // 9. Fast direction changes: 3 wheel steps down, 2 up, 20 times, on the
  //    Albums grid and on the big playlist (0.7.1 follow-up §15).
  const zigzag = async () => {
    for (let k = 0; k < 20; k++) {
      await wheel(3, 360, 25)
      await wheel(2, -360, 25)
    }
  }
  await go('/library/albums', 3500)
  await measure('9a direction-changes', zigzag)
  await go(`/library/playlists/${p10k.id}`, 4000)
  await measure('9b direction-changes', zigzag)

  // 10. Nine skips 90 ms apart in fullscreen (covers, colours, lyrics);
  //     measured until 2.5 s after the last.
  await play(perfColours, 0)
  await win.evaluate(() =>
    window.__cp.player.getState().fullscreen.setIsFullscreen(true),
  )
  await sleep(1500)
  await measure('10 rapid-skips', async () => {
    for (let k = 0; k < 9; k++) {
      await win.evaluate(() =>
        window.__cp.player.getState().actions.playNextSong?.(),
      )
      await sleep(90)
    }
    await sleep(2500)
  })
  await win.evaluate(() =>
    window.__cp.player.getState().fullscreen.setIsFullscreen(false),
  )
  await sleep(800)

  // 13. First use after start-up: the page loads again, then at once Albums,
  //     the Queue panel and a song (11, 12 and 14 have their own tools:
  //     e2e-panel-interrupt.mjs, perf/background.mjs, soak.mjs).
  await measure('13 first-use', async () => {
    await win.reload()
    await win.waitForLoadState('domcontentloaded')
    await win.waitForSelector('[data-testid="player-queue-button"]', {
      timeout: 15_000,
    })
    await go('/library/albums', 1200)
    await win.locator('[data-testid="player-queue-button"]').click()
    await sleep(900)
    await play(perfColours, 2)
    await sleep(1000)
  })

  const errors = s.errors.slice(0, 10)
  await s.close()
  return { scen, errors }
}

const report = {
  meta: {
    label: process.env.LABEL || '',
    commit: gitDescribe(),
    date: new Date().toISOString(),
    dip: DIP,
    note: 'Main-thread work on a rig without a GPU (2 cores, Xvfb). ms are noisy; counts are not.',
  },
  runs: {},
}
for (const theme of THEMES)
  for (const scale of SCALES) {
    const key = `${theme}@${scale}`
    const runs = []
    for (let i = 0; i < REPEAT; i++) runs.push(await runLaunch(theme, scale))
    // Median run of each scenario by main-thread work.
    const scen = {}
    for (const name of Object.keys(runs[0].scen)) {
      const all = runs.map((r) => r.scen[name]).filter(Boolean)
      all.sort(
        (a, b) => (a.frames?.work.total ?? 0) - (b.frames?.work.total ?? 0),
      )
      scen[name] = {
        ...all[Math.floor((all.length - 1) / 2)],
        runs: all.length,
      }
    }
    report.runs[key] = {
      scenarios: scen,
      errors: runs.flatMap((r) => r.errors),
    }
  }
const out = process.env.OUT
  ? path.resolve(process.env.OUT)
  : path.join(RIG, 'perf-results', `scenarios-${Date.now()}.json`)
fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, `${JSON.stringify(report, null, 1)}\n`)
console.log(`-> ${out}`)
process.exit(0)
