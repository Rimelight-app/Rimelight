// 0.7.1 step 5: the progress bars glide, and synced lyrics change on time.
// Checks, with the engine set by ENGINE=html|mpv (both, by default):
//   progress  glides while playing (moves a whole device pixel at a time,
//             as often as its speed asks, never backwards or by more); stops exactly on pause; jumps to the right place on
//             a click seek and after a drag; on a song change and a gapless
//             one; right at 1.5x; the time text matches the bar
//   lyrics    each line becomes the current one within 50 ms of its LRC time
//             (the "Perf Colours" songs: a line every 2.5 s), also after
//             seeking back and forward and after a pause
// Usage (from tools/dev-rig, built app): perf/xrun.sh node e2e-progress-lyrics.mjs
//   ENGINES=html,mpv ONLY=progress,lyrics
import assert from 'node:assert/strict'
import path from 'node:path'
import { api, findAlbum, launch, RIG, setWindowSize, sleep } from './perf/lib.mjs'

const ENGINES = (process.env.ENGINES || 'html,mpv').split(',')
const ONLY = process.env.ONLY?.split(',')
let passed = 0
let failed = 0
const t = async (name, fn) => {
  try {
    await fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(
      `FAIL  ${name}: ${String(e.message ?? e)
        .split('\n')
        .slice(0, 3)
        .join(' ')}`,
    )
    process.exitCode = 1
  }
}

const perf = (
  await api('search3', {
    query: 'Perf Song',
    songCount: 10,
    albumCount: 0,
    artistCount: 0,
  })
).searchResult3.song
  .filter((x) => x.artist === 'Perf Rig')
  .sort((a, b) => a.title.localeCompare(b.title))
const fault = (
  await api('getAlbum', { id: (await findAlbum('Fault Test')).id })
).album.song // 5 × 20 s

for (const engine of ENGINES) {
  const s = await launch({
    userData: path.join(RIG, `userdata-progress-${engine}`),
    size: [1440, 900],
    engine,
    fresh: true,
  })
  const { win } = s
  await sleep(1500)
  await win
    .evaluate(() => window.__cp.app.getState().update.setOpenDialog(false))
    .catch(() => {})
  const E = `[${engine}]`

  const play = async (list, i = 0) => {
    await win.evaluate(
      ([l, k]) => {
        const a = window.__cp.player.getState().actions
        a.setSongList(l, k)
        a.setPlayingState(true)
      },
      [list, i],
    )
    await sleep(2500)
  }
  // The player bar's fill: fraction of the song, from its transform.
  const fill = () =>
    win.evaluate(() => {
      const el = document.querySelector(
        '[data-testid="player-progress-slider"] [data-testid="live-progress-fill"]',
      )
      if (!el) return null
      const m = new DOMMatrix(getComputedStyle(el).transform)
      return 1 + m.m41 / el.offsetWidth
    })
  const media = () =>
    win.evaluate(() => {
      const st = window.__cp.player.getState()
      const el = st.playerState.audioPlayerRef
      return {
        time: el?.currentTime ?? 0,
        duration: st.playerState.currentDuration,
        paused: el?.paused,
        text: document.querySelector('[data-testid="player-current-time"]')
          ?.textContent,
      }
    })
  // Fill fractions on every animation frame for `ms`.
  const frames = (ms) =>
    win.evaluate(
      (dur) =>
        new Promise((res) => {
          const el = document.querySelector(
            '[data-testid="player-progress-slider"] [data-testid="live-progress-fill"]',
          )
          const out = []
          const t0 = performance.now()
          const tick = (now) => {
            const m = new DOMMatrix(getComputedStyle(el).transform)
            out.push(1 + m.m41 / el.offsetWidth)
            if (now - t0 < dur) requestAnimationFrame(tick)
            else res(out)
          }
          requestAnimationFrame(tick)
        }),
      ms,
    )

  // Twice (0.8.0): a bar that runs, more than 8 pixels a second, is moved by
  // an animation; a slower one, as on nearly every song, by a timer. Here the
  // songs last a minute, so the window's width decides.
  for (const [width, by] of [[1440, 'animation'], [1000, 'timer']]) {
    if (ONLY && !ONLY.includes('progress')) break
    const E = `[${engine}, ${by}]`
    await setWindowSize(s.app, [width, 900])
    await play(perf, 0)
    await t(`${E} progress: the bar is moved by ${by === 'timer' ? 'a timer; the compositor sleeps' : 'an animation'}`, async () => {
      const n = await win.evaluate(() => document.querySelector('[data-testid="player-progress-slider"]').getAnimations({ subtree: true }).length)
      assert.equal(n > 0, by === 'animation', `${n} animations`)
    })
    await t(
      `${E} progress: glides while playing (pixel by pixel, never back, never a jump)`,
      async () => {
        const r = await win.evaluate(() => {
          const el = document.querySelector(
            '[data-testid="player-progress-slider"] [data-testid="live-progress-fill"]',
          )
          return {
            px: el.offsetWidth * devicePixelRatio,
            dur: window.__cp.player.getState().playerState.currentDuration,
          }
        })
        const ms = 1500
        const xs = await frames(ms)
        const steps = xs
          .map((x, i) => (i ? (x - xs[i - 1]) * r.px : 0))
          .filter((d, i) => i && Math.abs(d) > 1e-3)
        const back = steps.filter((d) => d < 0).length
        const big = steps.filter((d) => d > 1.5).length
        const want = (ms / 1000 / r.dur) * r.px
        console.log(
          `       ${xs.length} frames, ${steps.length} moves (expected ~${want.toFixed(1)} px), ${back} backwards, ${big} bigger than 1.5 px`,
        )
        assert.equal(back, 0)
        assert.equal(big, 0)
        assert.ok(
          Math.abs(steps.length - want) <= 2,
          `${steps.length} vs ${want}`,
        )
      },
    )
    await t(
      `${E} progress: the bar is where the song is, the time text matches`,
      async () => {
        const [f, m] = await Promise.all([fill(), media()])
        const at = f * m.duration
        console.log(
          `       bar ${at.toFixed(2)} s, element ${m.time.toFixed(2)} s, text ${m.text}`,
        )
        // It moves in whole pixels, so it may be one behind: that much time,
        // and what passes between the two questions (0.15 s in all with the
        // wide bar, 0.35 with mpv, as ever).
        const px = await win.evaluate(() => document.querySelector('[data-testid="player-progress-slider"] [data-testid="live-progress-fill"]').offsetWidth * devicePixelRatio)
        const limit = (engine === 'mpv' ? 0.285 : 0.085) + m.duration / px
        assert.ok(Math.abs(at - m.time) < limit, `${at} vs ${m.time}, limit ${limit.toFixed(3)}`)
        const [mm, ss] = m.text.split(':').map(Number)
        assert.ok(Math.abs(mm * 60 + ss - at) <= 1.05, `${m.text} vs ${at}`)
      },
    )
    await t(`${E} progress: stops exactly on pause, and stays`, async () => {
      await win.evaluate(() =>
        window.__cp.player.getState().actions.setPlayingState(false),
      )
      await sleep(400)
      const a = await fill()
      const m = await media()
      await sleep(1200)
      const b = await fill()
      console.log(
        `       paused at ${(a * m.duration).toFixed(3)} s, element ${m.time.toFixed(3)} s`,
      )
      assert.equal(a, b)
      assert.ok(
        Math.abs(a * m.duration - m.time) < 0.25,
        `${a * m.duration} vs ${m.time}`,
      )
      await win.evaluate(() =>
        window.__cp.player.getState().actions.setPlayingState(true),
      )
      await sleep(800)
    })
    await t(
      `${E} progress: a click on the bar jumps there at once`,
      async () => {
        const box = await win
          .locator('[data-testid="player-progress-slider"]')
          .boundingBox()
        await win.mouse.click(box.x + box.width * 0.7, box.y + box.height / 2)
        await sleep(120)
        const f = await fill()
        console.log(`       clicked at 70 %: bar at ${(f * 100).toFixed(1)} %`)
        assert.ok(Math.abs(f - 0.7) < 0.02, String(f))
        await sleep(1200)
        const m = await media()
        assert.ok(Math.abs((await fill()) * m.duration - m.time) < 0.4)
      },
    )
    await t(
      `${E} progress: dragging follows the pointer, release lands there`,
      async () => {
        const box = await win
          .locator('[data-testid="player-progress-slider"]')
          .boundingBox()
        const y = box.y + box.height / 2
        await win.mouse.move(box.x + box.width * 0.3, y)
        await win.mouse.down()
        await win.mouse.move(box.x + box.width * 0.45, y, { steps: 6 })
        await sleep(150)
        // While dragging, the slider's own fill shows (the gliding one hides).
        const during = await win.evaluate(() => {
          const live = document.querySelector(
            '[data-testid="player-progress-slider"] [data-testid="live-progress-fill"]',
          )
          return getComputedStyle(live).visibility
        })
        await win.mouse.move(box.x + box.width * 0.5, y, { steps: 3 })
        await win.mouse.up()
        await sleep(150)
        const f = await fill()
        console.log(
          `       released at 50 %: bar at ${(f * 100).toFixed(1)} % (gliding fill ${during} while dragging)`,
        )
        assert.equal(during, 'hidden')
        assert.ok(Math.abs(f - 0.5) < 0.025, String(f))
      },
    )
    await t(
      `${E} progress: next song → the bar starts again at once`,
      async () => {
        await win.locator('[data-testid="player-button-next"]').click()
        await sleep(600)
        const f = await fill()
        const m = await media()
        console.log(
          `       after next: bar ${(f * m.duration).toFixed(2)} s, element ${m.time.toFixed(2)} s`,
        )
        assert.ok(f * m.duration < 1.2, String(f * m.duration))
      },
    )
    await t(`${E} progress: at 1.5x the bar moves 1.5 s a second`, async () => {
      await win.evaluate(() => {
        window.__cp.player.getState().playerState.audioPlayerRef.playbackRate = 1.5
      })
      await sleep(800)
      const a = (await fill()) * (await media()).duration
      await sleep(2000)
      const m = await media()
      const b = (await fill()) * m.duration
      await win.evaluate(() => {
        window.__cp.player.getState().playerState.audioPlayerRef.playbackRate = 1
      })
      console.log(
        `       2 s at 1.5x: bar +${(b - a).toFixed(2)} s, element at ${m.time.toFixed(2)} s, bar ${b.toFixed(2)} s`,
      )
      assert.ok(Math.abs(b - a - 3) < 0.35, String(b - a))
      assert.ok(Math.abs(b - m.time) < 0.4)
    })
    await t(
      `${E} progress: gapless change (a song that ends) → the bar starts again`,
      async () => {
        await play(fault, 0)
        await win.evaluate(() => {
          const el = window.__cp.player.getState().playerState.audioPlayerRef
          el.currentTime = el.duration - 2.5
        })
        await sleep(4000)
        const m = await media()
        const idx = await win.evaluate(
          () => window.__cp.player.getState().songlist.currentSongIndex,
        )
        const f = await fill()
        console.log(
          `       now song ${idx + 1}: bar ${(f * m.duration).toFixed(2)} s, element ${m.time.toFixed(2)} s`,
        )
        assert.equal(idx, 1)
        assert.ok(Math.abs(f * m.duration - m.time) < 0.4)
      },
    )
  }
  await setWindowSize(s.app, [1440, 900])

  if (!ONLY || ONLY.includes('lyrics')) {
    // Line n of the Perf songs' .lrc is at 1.0 + (n - 1) × 2.5 s.
    await play(perf, 2)
    if (
      !(await win.evaluate(
        () => window.__cp.player.getState().playerState.lyricsState,
      ))
    )
      await win.locator('[data-testid="player-lyrics-button"]').click()
    await sleep(1500)
    // Records each change of the current line: the line, and where playback
    // really was at that moment (the built-in engine's element time is exact;
    // mpv's is its last report, so its reports are fitted to a line).
    await win.evaluate(() => {
      window.__lines = []
      window.__reports = []
      const el = window.__cp.player.getState().playerState.audioPlayerRef
      el.addEventListener('timeupdate', () =>
        window.__reports.push([performance.now(), el.currentTime]),
      )
      const box = document.querySelector('aside')
      let last = -1
      const check = () => {
        const ps = [...box.querySelectorAll('p')]
        const i = ps.findIndex((p) => p.style.opacity === '1')
        if (i !== last && i >= 0) {
          last = i
          window.__lines.push([performance.now(), i, el.currentTime])
        }
      }
      new MutationObserver(check).observe(box, {
        subtree: true,
        attributes: true,
        attributeFilter: ['style'],
      })
    })
    const measure = async (label, ms) => {
      await win.evaluate(() => {
        window.__lines = []
        window.__reports = []
      })
      await sleep(ms)
      const { lines, reports } = await win.evaluate(() => ({
        lines: window.__lines,
        reports: window.__reports,
      }))
      // Where playback was at wall time w: from the newest report before it.
      const at = (w) => {
        let r = null
        for (const x of reports) if (x[0] <= w) r = x
        return r ? r[1] + (w - r[0]) / 1000 : null
      }
      // Only lines reached by playing on (the next line after the last one);
      // a seek's jump to a line isn't a line change on time.
      const errs = lines
        .filter(([, i], k) => k > 0 && i === lines[k - 1][1] + 1)
        .map(([w, i, elTime]) => {
          const truth = engine === 'html' ? elTime : at(w)
          return truth == null
            ? null
            : Math.round((truth - (1 + i * 2.5)) * 1000)
        })
        .filter((x) => x != null)
      console.log(`       ${label}: line changes late by ${errs.join(', ')} ms`)
      return errs
    }
    await t(`${E} lyrics: every line within 50 ms of its time`, async () => {
      const errs = await measure('playing', 12000)
      assert.ok(errs.length >= 3, 'too few lines')
      for (const e of errs) assert.ok(Math.abs(e) <= 50, `${e} ms`)
    })
    await t(`${E} lyrics: after seeking back and forward`, async () => {
      await win.evaluate(() => {
        window.__cp.player.getState().playerState.audioPlayerRef.currentTime = 4.2
      })
      const back = await measure('after seeking back', 8000)
      await win.evaluate(() => {
        window.__cp.player.getState().playerState.audioPlayerRef.currentTime = 30.4
      })
      const fwd = await measure('after seeking forward', 6000)
      for (const e of [...back, ...fwd]) assert.ok(Math.abs(e) <= 50, `${e} ms`)
      assert.ok(back.length && fwd.length)
    })
    await t(`${E} lyrics: after a pause`, async () => {
      await win.evaluate(() =>
        window.__cp.player.getState().actions.setPlayingState(false),
      )
      await sleep(1700)
      await win.evaluate(() =>
        window.__cp.player.getState().actions.setPlayingState(true),
      )
      const errs = await measure('after a pause', 8000)
      assert.ok(errs.length >= 2)
      for (const e of errs) assert.ok(Math.abs(e) <= 50, `${e} ms`)
    })
  }

  await t(`${E} no page errors`, async () =>
    assert.equal(s.errors.length, 0, s.errors.join(' | ')),
  )
  await s.close()
}
console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
