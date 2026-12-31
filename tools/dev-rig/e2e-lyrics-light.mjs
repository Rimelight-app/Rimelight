// How bright the words of the current lyrics line are, picture by picture
// (0.8.3), against a Navidrome of the script's own (lib/words-songs.mjs).
//   light  a line becomes the current one: the words not sung yet go evenly
//          from the brightness they had (37 %) to 45 %, never darker; the
//          first word comes up together with its line; the line that is left
//          doesn't flash
//   start  a word begins to brighten within 45 ms of its time and is bright
//          140 ms later; before a quick next word after 60 to 85 ms. Nothing
//          is moved, scaled or masked for it
//   jumps  a seek, back or forward, playing or paused: the right words at
//          once, no word fades again; the same after a pause, at 1.5x, and
//          with less motion, also when that is switched on in the middle
//   away   a hidden window and the panel behind the fullscreen player: no
//          words on the page, nothing written
//   wrap   a line breaks as words where it breaks as text, at many widths.
//          Chromium rounds every word's width up to 1/64 px, so a row that
//          fits as text with less than that to spare may break as words: such
//          widths are counted, one or two in a thousand
// Usage (from tools/dev-rig, small library):
//   perf/xrun.sh node e2e-lyrics-light.mjs [shots dir]
// ONLY=<regex> runs some groups; THEME; ENGINE=mpv.
import fs from 'node:fs'
import path from 'node:path'
import { FULLSCREEN } from './lib/open-fullscreen.mjs'
import { HARD, LINE, WORDS, wordStrength, wordsServer } from './lib/words-songs.mjs'
import { launch, RIG, sleep } from './perf/lib.mjs'

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const MPV = process.env.ENGINE === 'mpv'
const shots = process.argv[2]
if (shots) fs.mkdirSync(shots, { recursive: true })
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`,
  )
  if (!ok) failed++
}
const DIM = 0.45
/** What a computed opacity may be off by. */
const EPS = 0.006

const nd = await wordsServer('lyrics-light', 4673)
const songs = (
  await nd.api('search3', { query: '', songCount: 20 })
).searchResult3.song.sort((a, b) => a.track - b.track)
/** The songs' words as [line's start, …[text, ms]]. */
const LINES = {
  Words: WORDS.map((ws, i) => [LINE(i), ...ws.map((w) => [w.text, w.ms])]),
  'Fast and slow': HARD,
  // Two singers: the second one's words begin between the first one's.
  Voices: [0, 1, 2].map((i) => [
    LINE(i),
    ...[
      ['Two ', 0],
      ['voices ', 500],
      ['(ooh ', 300],
      ['yeah)', 1500],
    ].map(([text, ms]) => [text, LINE(i) + ms]),
  ]),
}
/** Navidrome up to 0.64 adds the time of a TTML word to its line's. */
const TWO_SINGERS =
  Number(/^0\.(\d+)/.exec((await nd.api('ping')).serverVersion)?.[1]) >= 65

const s = await launch({
  size: [1440, 900],
  userData: path.join(RIG, 'userdata-lyrics-light'),
  login: false,
  fresh: true,
})
const { win } = s
await win.waitForFunction(() => window.__cp?.library)
await win.evaluate(
  async ([url, theme]) => {
    window.__cp.app.getState().update.setOpenDialog(false)
    if (theme) window.__cp.theme.getState().setTheme(theme)
    await window.__cp.app
      .getState()
      .actions.saveConfig({ url, username: 'admin', password: 'test1234' })
  },
  [nd.url, process.env.THEME],
)
await win.reload()
await win.waitForFunction(() => window.__cp?.library)
await wordStrength(win)
await win.evaluate(() => {
  window.__lines = () => {
    const full = window.__cp.player.getState().fullscreen.isFullscreen
    return [...document.querySelectorAll('p.origin-left')].filter(
      (p) => Boolean(p.closest('aside')) !== full,
    )
  }
  const said = { el: null, at: 0, time: 0 }
  window.__ms = () => {
    const el = window.__cp.player.getState().playerState.audioPlayerRef
    if (el instanceof HTMLMediaElement) return el.currentTime * 1000
    if (said.el !== el) {
      said.el = el
      const note = () =>
        Object.assign(said, { at: performance.now(), time: el.currentTime })
      note()
      for (const what of ['timeupdate', 'seeked', 'pause', 'playing'])
        el.addEventListener(what, note)
    }
    const since = el.paused ? 0 : (performance.now() - said.at) / 1000
    return (said.time + since * el.playbackRate) * 1000
  }
  /** Every picture for `ms`: the lines' size and strength, and their words'. */
  window.__film = async (ms) => {
    const out = []
    const t0 = performance.now()
    let now = t0
    while (now - t0 < ms) {
      now = await new Promise((r) => requestAnimationFrame(r))
      out.push({
        now,
        ms: window.__ms(),
        lines: window.__lines().map((p) => ({
          on: p.style.opacity === '1',
          p: Number(getComputedStyle(p).opacity),
          size: new DOMMatrix(getComputedStyle(p).transform).a,
          w: [...p.querySelectorAll('.cp-lyrics-word')].map((w) =>
            window.__strength(w),
          ),
          sung: [...p.querySelectorAll('.cp-lyrics-word')].map((w) =>
            w.hasAttribute('data-sung'),
          ),
        })),
      })
    }
    return out
  }
})
await sleep(2500)

const film = (ms) => win.evaluate((x) => window.__film(x), ms)
const jump = (ms) =>
  win.evaluate(
    (x) =>
      (window.__cp.player.getState().playerState.audioPlayerRef.currentTime =
        x / 1000),
    ms,
  )
/** mpv answers a little later. */
const seek = async (ms) => {
  await jump(ms)
  if (MPV) await sleep(350)
}
const playing = (on) =>
  win.evaluate(
    (x) => window.__cp.player.getState().actions.setPlayingState(x),
    on,
  )
const rate = (x) =>
  win.evaluate(
    (r) =>
      (window.__cp.player.getState().playerState.audioPlayerRef.playbackRate =
        r),
    x,
  )
const full = (on) =>
  win.evaluate(
    ([open, button]) => {
      const f = window.__cp.player.getState().fullscreen
      if (f.isFullscreen === open) return
      if (open) document.querySelector(button).click()
      else f.setIsFullscreen(false)
    },
    [on, FULLSCREEN],
  )
const play = async (title, at = 0) => {
  await win.evaluate(
    ([list, i]) => {
      const a = window.__cp.player.getState().actions
      a.setSongList(list, i)
      a.setPlayingState(true)
    },
    [songs, songs.findIndex((x) => x.title === title)],
  )
  await win.waitForFunction(
    (t) =>
      window.__cp.player.getState().songlist.currentSong.title === t &&
      window.__cp.player.getState().playerState.audioPlayerRef?.currentTime >
        0.1,
    title,
    { timeout: 15000 },
  )
  await win.waitForFunction(() => window.__lines().length > 2, null, {
    timeout: 8000,
  })
  if (at) await seek(at)
}
/** The panel, or the fullscreen player with its lyrics. */
const show = async (where) => {
  await full(where === 'fullscreen')
  await sleep(1300)
  if (where === 'fullscreen')
    await win.evaluate(() => {
      if (!window.__lines().length)
        document
          .querySelector(
            '[data-testid=fullscreen-lyrics-button], [data-testid=fullscreen-tab-lyrics]',
          )
          ?.click()
    })
}
const num = (x) => x.toFixed(3).replace(/^0/, '')

/**
 * Every change to another line in a film: what the eye gets of each word (the
 * line's strength times the word's) from the picture before until the word is
 * sung.
 */
function changes(shots, song) {
  const out = []
  for (let f = 1; f < shots.length; f++) {
    const line = shots[f].lines.findIndex((l) => l.on)
    const was = shots[f - 1].lines.findIndex((l) => l.on)
    if (line < 0 || line === was || was < 0) continue
    // Until the next change, or for a second.
    let to = f
    while (
      to < shots.length &&
      shots[to].lines[line].on &&
      shots[to].now - shots[f].now < 1000
    )
      to++
    const before = shots[f - 1].lines[line].p
    const small = shots[f - 1].lines[line].size
    out.push({
      line,
      was,
      start: song[line][0],
      before,
      small,
      list: shots.slice(f, to).map((x) => ({ t: x.now, ...x.lines[line] })),
      left: shots.slice(f - 1, to).map((x) => ({ t: x.now, ...x.lines[was] })),
    })
  }
  return out
}
function lightOf(c, song) {
  const words = song[c.line].slice(1)
  let drop = 0
  let uneven = 0
  let first = 0
  let end = null
  // The line grows on the same curve and as long: it tells how far it is.
  const way = (x) => (x.size - c.small) / (1 - c.small)
  for (const [i, [, ms]] of words.entries()) {
    let last = c.before
    for (const x of c.list) {
      const seen = x.p * (x.w[i] ?? 1)
      drop = Math.max(drop, last - seen)
      last = seen
      if (x.sung[i]) {
        // Sung with its line: as bright as the line itself.
        if (ms <= c.start)
          first = Math.max(first, c.before + (1 - c.before) * way(x) - seen)
        continue
      }
      uneven = Math.max(
        uneven,
        Math.abs(seen - (c.before + (DIM - c.before) * way(x))),
      )
      if (way(x) > 0.999) end = seen
    }
  }
  // The line that goes: its words may not come up again on their way.
  let flash = 0
  for (const x of c.left)
    for (const [i, w] of x.w.entries())
      if (!c.left[0].sung[i]) flash = Math.max(flash, x.p * w)
  return { drop, uneven, first, end, flash }
}

const groups = []
const group = (name, fn) => groups.push([name, fn])

for (const where of ['panel', 'fullscreen'])
  group(`light, ${where}`, async () => {
    await show(where)
    for (const title of ['Words', 'Fast and slow', 'Voices']) {
      if (title === 'Voices' && !TWO_SINGERS) continue
      const n = (x) => `${where}, ${title}: ${x}`
      const song = LINES[title]
      await play(title, song[0][0] - 700)
      const shots = await film(
        { Words: 13_500, 'Fast and slow': 22_500, Voices: 9500 }[title],
      )
      const all = changes(shots, song)
      const seen = all.map((c) => lightOf(c, song))
      const worst = (k) => Math.max(...seen.map((x) => x[k]))
      check(
        n('line changes seen'),
        all.length >= { Words: 3, 'Fast and slow': 6, Voices: 2 }[title],
        all.map((c) => c.line).join(','),
      )
      check(
        n('no word gets darker when its line comes'),
        worst('drop') <= EPS,
        `at most ${num(worst('drop'))} darker; each line: ${seen.map((x) => num(x.drop)).join(' ')}`,
      )
      check(
        n('the words not sung yet go evenly up to 45 %'),
        worst('uneven') <= 0.012 &&
          seen.every((x) => x.end === null || Math.abs(x.end - DIM) <= EPS),
        `at most ${num(worst('uneven'))} beside the way, at the end ${seen.map((x) => (x.end === null ? '–' : num(x.end))).join(' ')}`,
      )
      check(
        n('the first word comes up with its line'),
        worst('first') <= EPS,
        `at most ${num(worst('first'))} behind it`,
      )
      check(
        n('the line that goes does not flash'),
        worst('flash') <= 0.56,
        `at most ${num(worst('flash'))}`,
      )
    }
  })

/** The app's clock may be this far from the engine's (playback-clock-rules). */
const CLOCK = 30
/** How long a word takes (ms of the clock on the wall). */
const fadeFor = (words, i, until, speed = 1) => {
  const later = words.map(([, ms]) => ms).filter((ms) => ms > words[i][1])
  const gap = (Math.min(until, ...later) - words[i][1]) / speed
  return gap < 160 ? Math.min(85, Math.max(60, gap)) : 140
}
group('start', async () => {
  await show('panel')
  for (const [title, speed] of [
    ['Fast and slow', 1],
    ['Words', 1],
    ['Fast and slow', 1.5],
    ['Voices', 1],
  ]) {
    if (title === 'Voices' && !TWO_SINGERS) continue
    const n = (x) => `${title}${speed === 1 ? '' : `, ${speed}x`}: ${x}`
    const song = LINES[title]
    await play(title)
    await rate(speed)
    await seek(song[0][0] - 700)
    const shots = await film(
      { Words: 13_500, 'Fast and slow': 22_500, Voices: 11_500 }[title] / speed,
    )
    await rate(1)
    const late = []
    const wrong = []
    let odd = 0
    for (const [k, [start, ...words]] of song.entries()) {
      const until = song[k + 1]?.[0] ?? Number.POSITIVE_INFINITY
      const part = shots.filter((x) => x.lines[k].on && x.lines[k].w.length)
      for (const [i, [text, ms]] of words.entries()) {
        // The first one comes with its line (the group above).
        if (ms <= start) continue
        // Until it is sung it is never stronger than dim.
        const at = part.findIndex((x) => x.lines[k].w[i] > DIM + 0.004)
        // Not seen: the film ended before it.
        if (at < 0) {
          if (part.length && part.at(-1).ms > ms + 200) odd++
          continue
        }
        late.push((part[at].ms - ms) / speed)
        // The pictures around the moments that count: a slow picture (Liquid
        // Glass without a graphics chip) is not a late word.
        const when = (x) => (x.ms - ms) / speed
        const w = (x) => x.lines[k].w[i]
        const dim = DIM
        const fade = fadeFor(words, i, until, speed)
        const first = (from) => part.find((x) => when(x) >= from)
        const soon = part.findLast((x) => when(x) < -CLOCK)
        const begun = first(CLOCK + 15)
        const half = part.findLast((x) => when(x) < fade / 2 - CLOCK)
        const over = first(fade + CLOCK + 15)
        if (soon && w(soon) > dim + 0.004 && part.indexOf(soon) >= at)
          wrong.push(`${text} early`)
        if (begun && w(begun) <= dim + 0.004) wrong.push(`${text} late`)
        if (half && w(half) > 0.995) wrong.push(`${text} at once`)
        if (over && w(over) < 0.995)
          wrong.push(`${text} ${w(over).toFixed(2)} after ${Math.round(when(over))} of ${Math.round(fade)} ms`)
        // Up, and never down again while the line is there.
        for (let f = at + 1; f < part.length; f++)
          if (part[f].lines[k].w[i] < part[f - 1].lines[k].w[i] - 0.004) odd++
      }
    }
    check(
      n('a word begins at its time, is bright 140 ms later, 60 to 85 ms before a quick one'),
      late.length >= (title === 'Voices' ? 8 : 13) && !wrong.length,
      `${late.length} words, seen after ${Math.round(Math.min(...late))} to ${Math.round(Math.max(...late))} ms${wrong.length ? `; ${wrong.join(', ')}` : ''}`,
    )
    check(n('every word comes up once and stays'), odd === 0, odd)
  }
  // It fades where it stands.
  await play('Words', LINE(1) + 900)
  await sleep(700)
  const still = await win.evaluate(async () => {
    const p = window.__lines().find((x) => x.style.opacity === '1')
    const words = [...p.querySelectorAll('.cp-lyrics-word')]
    const box = (w) => {
      const b = w.getBoundingClientRect()
      return [b.x, b.y, b.width, b.height]
    }
    const from = words.map(box)
    const what = new Set()
    let off = 0
    for (const t0 = performance.now(); performance.now() - t0 < 1800; ) {
      await new Promise((r) => requestAnimationFrame(r))
      words.forEach((w, i) => {
        box(w).forEach((v, k) => {
          off = Math.max(off, Math.abs(v - from[i][k]))
        })
        const c = getComputedStyle(w)
        what.add(
          [
            c.transform,
            c.maskImage,
            c.backgroundImage,
            c.fontWeight,
            c.opacity,
            c.willChange,
          ].join(' '),
        )
        for (const a of w.getAnimations())
          for (const f of a.effect.getKeyframes())
            for (const k of Object.keys(f))
              if (!['offset', 'computedOffset', 'easing', 'composite', 'color'].includes(k))
                what.add(`moves ${k}`)
      })
    }
    return { off, what: [...what] }
  })
  check(
    'a word changes nothing but its brightness, and none moves',
    still.off < 0.02 && still.what.length === 1,
    `${still.off.toFixed(3)} px; ${still.what.join(' / ')}`,
  )
})

group('jumps', async () => {
  await show('panel')
  const song = LINES.Words
  /** The pictures after a jump, once the page has taken notice. */
  const after = async (to, ms = 450) => {
    const got = film(ms + (MPV ? 400 : 0))
    await sleep(30)
    await jump(to)
    return got
  }
  const [, ...words] = song[1]
  const judge = (shots, to) => {
    // From the first picture at the new place on.
    const from = shots.findIndex(
      (x) => Math.abs(x.ms - to) < 300 && x.lines[1].on && x.lines[1].w.length,
    )
    let wrong = 0
    let half = 0
    for (const x of shots.slice(from + 2))
      for (const [i, [, ms]] of words.entries()) {
        const w = x.lines[1].w[i]
        if (Math.abs(x.ms - ms) < 60) continue
        // Bright, dim, or on its way because it has just been sung.
        const since = x.ms - ms
        const sung = since >= 0
        if (x.lines[1].sung[i] !== sung) wrong++
        // With its line, if that has only just come.
        if (sung && since > 200 && x.lines[1].size > 0.999 && w < 0.99) half++
        if (!sung && x.lines[1].size > 0.999 && Math.abs(w - DIM) > EPS) half++
      }
    return { ok: from >= 0 && !wrong && !half, detail: `${wrong} wrong, ${half} on their way` }
  }
  await play('Words', LINE(1) + 300)
  await sleep(800)
  for (const [name, to] of [
    ['forward in the line', LINE(1) + 2300],
    ['back in the line', LINE(1) + 1020],
  ]) {
    const r = judge(await after(to), to)
    check(`a seek ${name}: right at once, nothing fades again`, r.ok, r.detail)
  }
  await seek(LINE(4) + 900)
  await sleep(700)
  let r = judge(await after(LINE(1) + 1820), LINE(1) + 1820)
  check('a seek from another line: right at once', r.ok, r.detail)
  await playing(false)
  await sleep(400)
  for (const to of [LINE(1) + 2620, LINE(1) + 620]) {
    r = judge(await after(to), to)
    check(`a seek while paused, to ${to} ms`, r.ok, r.detail)
  }
  await playing(true)
  await sleep(100)
  const on = await film(700)
  const down = on.some((x, f) =>
    x.lines[1].w.some((w, i) => f && w < on[f - 1].lines[1].w[i] - 0.004),
  )
  check('playing again: no word goes back', !down)

  // Less motion: dim or bright, nothing between.
  const between = (shots) => {
    const seen = new Set()
    for (const x of shots)
      for (const l of x.lines) for (const w of l.w) seen.add(w)
    return [...seen].filter((w) => w !== 1 && Math.abs(w - DIM) > 0.001)
  }
  const effects = (on) =>
    win.evaluate((v) => window.__cp.effects.getState().setReduceEffects(v), on)
  for (const [name, turn] of [
    [
      'reduced motion',
      (v) => win.emulateMedia({ reducedMotion: v ? 'reduce' : null }),
    ],
    ['Reduce visual effects', effects],
  ]) {
    await seek(LINE(1) + 2900)
    await turn(true)
    await sleep(250)
    const shots = await film(3000)
    const odd = between(shots)
    check(
      `${name}: straight from dim to bright`,
      odd.length === 0 && shots.at(-1).lines[2].sung.filter(Boolean).length > 2,
      odd.slice(0, 5).join(', '),
    )
    await turn(false)
    // Switched on while words are on their way.
    await seek(LINE(1) + 700)
    await sleep(700)
    const stops = await win.evaluate(
      () =>
        new Promise((res) => {
          const look = () => {
            const w = [...document.querySelectorAll('.cp-lyrics-word')].find(
              (x) => {
                const o = window.__strength(x)
                return o > 0.47 && o < 0.9
              },
            )
            if (!w) return requestAnimationFrame(look)
            window.__half = w
            res(window.__strength(w))
          }
          look()
          setTimeout(() => res(null), 3000)
        }),
    )
    await turn(true)
    // The system's setting reaches the page with its next picture.
    const then = await win.evaluate(async () => {
      for (let i = 0; i < 2; i++)
        await new Promise((r) => requestAnimationFrame(r))
      return window.__half
        ? window.__strength(window.__half)
        : null
    })
    check(
      `${name}: switched on, a word that fades is bright at once`,
      stops !== null && then === 1,
      `${stops} → ${then}`,
    )
    await turn(false)
    await win.evaluate(() => delete window.__half)
  }
})

group('away', async () => {
  // What is written for words, and the words there are, during `ms`.
  const work = (ms) =>
    win.evaluate(async (ms) => {
      let n = 0
      const isWord = (x) =>
        x instanceof Element &&
        (x.matches('.cp-lyrics-word') || x.querySelector('.cp-lyrics-word'))
      const mo = new MutationObserver((list) => {
        for (const m of list)
          if (
            (m.type === 'attributes' && isWord(m.target)) ||
            [...m.addedNodes].some(isWord)
          )
            n++
      })
      mo.observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ['data-sung', 'style'],
        childList: true,
      })
      await new Promise((r) => setTimeout(r, ms))
      mo.disconnect()
      return { n, words: document.querySelectorAll('.cp-lyrics-word').length }
    }, ms)
  const tell = (state) =>
    win.evaluate((v) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => v,
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)
  await show('panel')
  await play('Words', LINE(1) + 1000)
  await sleep(900)
  await tell('hidden')
  await sleep(100)
  // Two line changes.
  const hidden = await work(8000)
  check(
    'window hidden: no words, nothing written for them in 8 s',
    hidden.n === 0 && hidden.words === 0,
    `${hidden.n} writes, ${hidden.words} words`,
  )
  // Back: the very first picture is right.
  const back = await win.evaluate(async () => {
    delete document.visibilityState
    const got = window.__film(120)
    document.dispatchEvent(new Event('visibilitychange'))
    return got
  })
  const x = back[0]
  const line = LINES.Words.findIndex(
    ([start], i) => start <= x.ms && x.ms < (LINES.Words[i + 1]?.[0] ?? 1e9),
  )
  const want = LINES.Words[line].slice(1).map(([, ms]) => ms <= x.ms)
  const near = LINES.Words[line].slice(1).some(([, ms]) => Math.abs(ms - x.ms) < 40)
  check(
    'back again: the first picture has the right words',
    x.lines[line].on &&
      (near || JSON.stringify(x.lines[line].sung) === JSON.stringify(want)) &&
      x.lines[line].w.every((w, i) => x.lines[line].sung[i] || Math.abs(w - DIM) < EPS),
    `line ${line} at ${Math.round(x.ms)} ms: ${x.lines[line].sung.map(Number).join('')}`,
  )

  await show('fullscreen')
  await sleep(600)
  const behind = await win.evaluate(async () => {
    const panel = document.querySelector('aside p.origin-left')?.parentElement
    if (!panel) return { panel: false }
    let n = 0
    const mo = new MutationObserver((list) => {
      for (const m of list)
        if (m.target.closest?.('.cp-lyrics-word')) n++
        else for (const a of m.addedNodes)
          if (a.querySelector?.('.cp-lyrics-word') || a.className === 'cp-lyrics-word') n++
    })
    mo.observe(panel, { subtree: true, attributes: true, childList: true })
    await new Promise((r) => setTimeout(r, 5000))
    mo.disconnect()
    return { panel: true, n, words: panel.querySelectorAll('.cp-lyrics-word').length }
  })
  check(
    'the panel behind the fullscreen player: no words',
    behind.panel && behind.n === 0 && behind.words === 0,
    JSON.stringify(behind),
  )
})

group('wrap', async () => {
  // Real rows of the page, as words and as text, side by side at many widths.
  for (const where of ['panel', 'fullscreen']) {
    await show(where)
    const seen = []
    for (const title of ['Words', 'Fast and slow'])
      for (const [k, [start, ...words]] of LINES[title].entries()) {
        await play(title, start + 100)
        await playing(false)
        await win.waitForFunction(
          (k) => window.__lines()[k]?.querySelector('.cp-lyrics-word'),
          k,
          { timeout: 5000 },
        )
        const text = words.map((w) => w[0]).join('').trim()
        seen.push({
          text,
          ...(await win.evaluate(
            ([k, wide]) => {
              const p = window.__lines()[k]
              const make = (plain) => {
                const c = p.cloneNode(true)
                if (plain) c.textContent = p.textContent
                c.style.cssText =
                  'position:absolute;left:0;top:0;visibility:hidden;transform:none;transition:none'
                p.parentElement.append(c)
                return c
              }
              const [a, b] = [make(false), make(true)]
              const letters = (el) => {
                const out = []
                const it = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
                const range = document.createRange()
                while (it.nextNode())
                  for (let c = 0; c < it.currentNode.length; c++) {
                    if (!it.currentNode.data[c].trim()) continue
                    range.setStart(it.currentNode, c)
                    range.setEnd(it.currentNode, c + 1)
                    const r = range.getBoundingClientRect()
                    out.push([r.x, r.y])
                  }
                return out
              }
              let widths = 0
              let other = 0
              let off = 0
              const at = []
              let close = 0
              const elsewhere = (x, y) =>
                x.some((q, i) => Math.abs(q[1] - y[i][1]) > 2)
              const room = p.querySelectorAll('.cp-lyrics-word').length / 64
              for (let w = wide[0]; w <= wide[1]; w += wide[2]) {
                a.style.width = `${w}px`
                b.style.width = `${w}px`
                const [x, y] = [letters(a), letters(b)]
                widths++
                // Another row for a letter: the line broke somewhere else.
                if (elsewhere(x, y)) {
                  a.style.width = `${w + room}px`
                  if (elsewhere(letters(a), y)) {
                    other++
                    at.push(w)
                  } else close++
                } else
                  for (const [i, q] of x.entries())
                    off = Math.max(off, Math.abs(q[0] - y[i][0]))
              }
              a.remove()
              b.remove()
              return { widths, other, off, at, close }
            },
            [k, where === 'panel' ? [150, 342, 1] : [300, 900, 3]],
          )),
        })
        await playing(true)
      }
    const widths = seen.reduce((n, x) => n + x.widths, 0)
    const other = seen.filter((x) => x.other)
    const close = seen.reduce((n, x) => n + x.close, 0)
    check(
      `${where}: ${seen.length} lines at ${widths} widths break where they break as text`,
      other.length === 0 && close <= widths * 0.002,
      [
        `${close} too close to call`,
        ...other.map(
          (x) => `"${x.text.slice(0, 24)}" at ${x.at.join(' ')} px`,
        ),
      ].join('; '),
    )
    const off = Math.max(...seen.map((x) => x.off))
    check(
      `${where}: every letter stands where it stands as text`,
      off < 0.6,
      `at most ${off.toFixed(2)} px beside`,
    )
  }
})

try {
  await win.evaluate(() =>
    window.__cp.player.getState().actions.toggleLyricsAction(),
  )
  for (const [name, fn] of groups) {
    if (ONLY && !ONLY.test(name)) continue
    console.log(`\n${name}`)
    await fn()
    if (shots)
      await win.screenshot({
        path: path.join(shots, `${name.replace(/\W+/g, '-')}.png`),
      })
    await playing(true)
  }
  check('no page errors', s.errors.length === 0, s.errors.join(' | '))
} catch (e) {
  check('ran to the end', false, String(e.stack ?? e).slice(0, 600))
  if (shots)
    await win
      .screenshot({ path: path.join(shots, 'failed.png') })
      .catch(() => {})
} finally {
  await s.close()
  await nd.stop()
}
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
