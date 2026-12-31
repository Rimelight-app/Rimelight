// Word-by-word lyrics (0.8.2), against a Navidrome of the script's own with
// songs made for it: an .lrc and a TTML file with word times, one with
// damaged times, one without any.
//   - each word lights up within 50 ms of its time: playing, after a seek
//     (forward, back, while paused), after a pause, at another speed, and when
//     the window was away;
//   - only the current line is drawn as words (and the one just left, until
//     the next one comes), and it breaks where it breaks as text;
//   - a seek doesn't make words flash, a click goes to the line's start,
//     reduced motion has no fade;
//   - lyrics without word times, or with damaged ones, are drawn as before;
//   - lyrics that 0.8.1 kept on this computer without words get theirs.
// Usage (from tools/dev-rig, small library): perf/xrun.sh node e2e-lyrics-words.mjs [shots dir]
// ONLY=<regex> runs some groups; THEME; ENGINE=mpv.
import fs from 'node:fs'
import path from 'node:path'
import { FULLSCREEN } from './lib/open-fullscreen.mjs'
import {
  LINE,
  plain,
  stamp,
  TEXT,
  WORDS,
  wordStrength,
  wordsServer,
} from './lib/words-songs.mjs'
import { launch, RIG, sleep } from './perf/lib.mjs'

const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null
const shots = process.argv[2]
if (shots) fs.mkdirSync(shots, { recursive: true })
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`,
  )
  if (!ok) failed++
}

const nd = await wordsServer('lyrics-words', 4671)
const version = (await nd.api('ping')).serverVersion
const old = Number(/^0\.(\d+)/.exec(version)?.[1]) < 65
console.log(`Navidrome ${version}`)
const songs = (
  await nd.api('search3', { query: '', songCount: 20 })
).searchResult3.song.sort((a, b) => a.track - b.track)

// ---------------------------------------------------------------- the app
const s = await launch({
  size: [1440, 900],
  userData: path.join(RIG, 'userdata-lyrics-words'),
  login: false,
  fresh: true,
})
const { win } = s
await win.waitForFunction(() => window.__cp?.library)
await win.evaluate((theme) => {
  window.__cp.app.getState().update.setOpenDialog(false)
  if (theme) window.__cp.theme.getState().setTheme(theme)
}, process.env.THEME)
await win.evaluate(async (url) => {
  await window.__cp.app
    .getState()
    .actions.saveConfig({ url, username: 'admin', password: 'test1234' })
}, nd.url)
// What 0.8.1 kept of the first song: its lines without words (in the place it
// has since 0.8.3, lyrics-move.ts).
const first = songs.find((x) => x.title === 'Words')
await win.evaluate(
  ([text, key]) =>
    new Promise((res, rej) => {
      const open = indexedDB.open('keyval-store')
      open.onupgradeneeded = () => open.result.createObjectStore('keyval')
      open.onerror = () => rej(open.error)
      open.onsuccess = () => {
        const tx = open.result.transaction('keyval', 'readwrite')
        tx.objectStore('keyval').put(
          {
            artist: 'Rig Words',
            title: 'Words',
            lang: 'xxx',
            value: text,
            source: 'server-synced',
          },
          key,
        )
        tx.oncomplete = () => res(open.result.close())
      }
    }),
  [
    TEXT.map((l, i) => `[${stamp(LINE(i))}] ${plain(l)}`).join('\n'),
    `lyrics:v4:${first.id}:${first.duration}:Rig Words:Words:synced:internal`,
  ],
)
await win.reload()
await win.waitForFunction(() => window.__cp?.library)
await wordStrength(win)
/** The lines on screen: the panel's stay behind the fullscreen player. */
await win.evaluate(() => {
  window.__lines = () => {
    const full = window.__cp.player.getState().fullscreen.isFullscreen
    return [...document.querySelectorAll('p.origin-left')].filter(
      (p) => Boolean(p.closest('aside')) !== full,
    )
  }
  // Where the song is (ms). The built-in engine always knows. mpv says it a
  // few times a second: its last word, and the time since then.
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
})
await sleep(2500)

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
  if (at) await seek(at)
}
/** mpv answers a little later. */
const ANSWER = process.env.ENGINE === 'mpv' ? 350 : 0
const seek = async (ms) => {
  await jump(ms)
  if (ANSWER) await sleep(ANSWER)
}
const jump = (ms) =>
  win.evaluate(
    (x) =>
      (window.__cp.player.getState().playerState.audioPlayerRef.currentTime =
        x / 1000),
    ms,
  )
const playing = (on) =>
  win.evaluate(
    (x) => window.__cp.player.getState().actions.setPlayingState(x),
    on,
  )
/** What the current line shows, and where the song is. */
const look = () =>
  win.evaluate(() => {
    const lines = window.__lines()
    const at = lines.findIndex((p) => p.style.opacity === '1')
    const words =
      at < 0 ? [] : [...lines[at].querySelectorAll('.cp-lyrics-word')]
    return {
      line: at,
      text: lines[at]?.textContent,
      words: words.length,
      sung: words.map((w) => (w.hasAttribute('data-sung') ? 1 : 0)).join(''),
      asWords: lines
        .map((p, i) => (p.querySelector('.cp-lyrics-word') ? i : -1))
        .filter((i) => i >= 0),
      ms: window.__ms(),
    }
  })
/** What should be lit at that place. */
const wanted = (ms) => {
  let line = -1
  WORDS.forEach((_, i) => {
    if (LINE(i) <= ms) line = i
  })
  return {
    line,
    sung: line < 0 ? '' : WORDS[line].map((w) => (w.ms <= ms ? 1 : 0)).join(''),
  }
}
/** Both, but not in the 60 ms in which a word is about to change. */
const right = async () => {
  for (let i = 0; i < 20; i++) {
    const now = await look()
    const near = WORDS.flat().some((w) => Math.abs(w.ms - now.ms) < 60)
    const want = wanted(now.ms)
    if (!near || i === 19)
      return {
        ok: now.line === want.line && now.sung === want.sung,
        detail: `at ${Math.round(now.ms)} ms: line ${now.line} ${now.sung}, wanted ${want.line} ${want.sung}`,
      }
    await sleep(35)
  }
}
/** Every word that lights up during `ms`, and how late (ms). */
const watch = async (ms) => {
  const seen = await win.evaluate(async (ms) => {
    const box = window.__lines()[0].parentElement
    const out = []
    let other = 0
    const mo = new MutationObserver((list) => {
      for (const m of list) {
        if (m.attributeName !== 'data-sung') {
          other++
          continue
        }
        const p = m.target.closest('p')
        // A line that is left has its last words lit: not sung.
        if (p?.style.opacity === '1' && m.target.hasAttribute('data-sung'))
          out.push({
            line: [...box.children].indexOf(p),
            word: [...m.target.parentElement.children].indexOf(m.target),
            at: window.__ms(),
          })
      }
    })
    mo.observe(box, { subtree: true, attributes: true, childList: true })
    await new Promise((r) => setTimeout(r, ms))
    mo.disconnect()
    return { out, other }
  }, ms)
  return {
    late: seen.out.map((x) => Math.round(x.at - WORDS[x.line][x.word].ms)),
    words: seen.out,
    other: seen.other,
  }
}
const lateText = (l) =>
  `${l.length} words, late by ${Math.min(...l)} to ${Math.max(...l)} ms`
const onTime = (l) => l.every((x) => Math.abs(x) <= 50)

const groups = []
const group = (name, fn) => groups.push([name, fn])

group('panel', () => inPlace('panel'))
group('fullscreen', () => inPlace('fullscreen'))

async function inPlace(where) {
  const n = (x) => `${where}: ${x}`
  await play('Words')
  if (where === 'fullscreen') {
    await win.evaluate((b) => document.querySelector(b).click(), FULLSCREEN)
    await sleep(1500)
    await win.evaluate(() => {
      if (!window.__lines().length)
        document
          .querySelector(
            '[data-testid=fullscreen-lyrics-button], [data-testid=fullscreen-tab-lyrics]',
          )
          ?.click()
    })
  }
  await win.waitForFunction(() => window.__lines().length, null, {
    timeout: 8000,
  })
  await seek(2100)
  if (where === 'panel') {
    const got = await win
      .waitForFunction(() => document.querySelector('.cp-lyrics-word'), null, {
        timeout: 8000,
      })
      .then(
        () => true,
        () => false,
      )
    check('lyrics that 0.8.1 kept without words are replaced', got)
  }
  await sleep(200)
  let r = await right()
  check(n('after the start'), r.ok, r.detail)
  let w = await watch(9000)
  check(
    n('playing: every word within 50 ms of its time'),
    w.late.length >= 12 && onTime(w.late),
    lateText(w.late),
  )
  if (where === 'fullscreen') {
    const behind = await win.evaluate(() => {
      const panel = document.querySelector('aside p.origin-left')?.parentElement
      return panel
        ? panel.querySelectorAll('.cp-lyrics-word').length
        : 'no panel'
    })
    check(n('no words in the panel behind it'), behind === 0, behind)
  }
  const now = await look()
  check(
    n('at most the current line and the one before are drawn as words'),
    now.asWords.length <= 2 && now.asWords.includes(now.line),
    now.asWords.join(','),
  )
  check(n('its text is the line'), now.text === plain(TEXT[now.line]), now.text)
  if (shots)
    await win.screenshot({ path: path.join(shots, `${where}-playing.png`) })

  // Within one line nothing but the words' own mark changes on the page.
  await seek(LINE(2) + 100)
  await sleep(700)
  w = await watch(2000)
  check(
    n('a word changes nothing but itself'),
    w.other === 0 && w.late.length >= 4,
    `${w.other} others, ${w.late.length} words`,
  )

  for (const [name, ms] of [
    ['forward', LINE(5) + 900],
    ['back', LINE(1) + 1700],
    ['back in the same line', LINE(1) + 500],
    ['forward in the same line', LINE(1) + 2300],
    ['before the first line', 500],
  ]) {
    await seek(ms)
    await sleep(120)
    r = await right()
    check(n(`a seek ${name}`), r.ok, r.detail)
  }
  await seek(LINE(1) + 100)
  await sleep(300)
  w = await watch(3000)
  check(
    n('and it goes on in time'),
    w.late.length >= 5 && onTime(w.late),
    lateText(w.late),
  )

  await playing(false)
  await sleep(300)
  w = await watch(1500)
  check(n('paused: nothing moves'), w.words.length === 0 && w.other === 0)
  r = await right()
  check(n('paused: the right words'), r.ok, r.detail)
  await seek(LINE(4) + 1000)
  await sleep(200)
  r = await right()
  check(n('a seek while paused'), r.ok, r.detail)
  await playing(true)
  await sleep(300)
  w = await watch(3500)
  check(
    n('goes on after the pause'),
    w.late.length >= 3 && onTime(w.late),
    lateText(w.late),
  )

  await win.evaluate(
    () =>
      (window.__cp.player.getState().playerState.audioPlayerRef.playbackRate = 1.5),
  )
  await seek(LINE(1) + 100)
  await sleep(500)
  w = await watch(4000)
  check(
    n('at 1.5x'),
    w.late.length >= 10 && w.late.every((x) => Math.abs(x) <= 75),
    lateText(w.late),
  )
  await win.evaluate(
    () =>
      (window.__cp.player.getState().playerState.audioPlayerRef.playbackRate = 1),
  )

  // Click on a word: the line begins again.
  await seek(LINE(1) + 2500)
  await sleep(500)
  const place = await win.evaluate(() => {
    const p = window.__lines().find((x) => x.style.opacity === '1')
    const b = p.querySelectorAll('.cp-lyrics-word')[3].getBoundingClientRect()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  })
  await win.mouse.click(place.x, place.y)
  await sleep(150)
  const c = await look()
  check(
    n('a click on a word goes to the start of its line'),
    c.line === 1 &&
      c.ms - LINE(1) < 700 &&
      c.sung.startsWith('1') &&
      c.sung.endsWith('0'),
    `line ${c.line}, ${Math.round(c.ms - LINE(1))} ms, ${c.sung}`,
  )

  // The line breaks as words where it breaks as text.
  await playing(false)
  const breaks = []
  for (const i of TEXT.keys()) {
    const rects = async () => {
      await sleep(700)
      return win.evaluate((i) => {
        const p = window.__lines()[i]
        const box = p.getBoundingClientRect()
        const k = p.offsetWidth / box.width
        const out = []
        const it = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
        while (it.nextNode())
          for (let c = 0; c < it.currentNode.length; c++) {
            const range = document.createRange()
            range.setStart(it.currentNode, c)
            range.setEnd(it.currentNode, c + 1)
            const b = range.getBoundingClientRect()
            if (it.currentNode.data[c].trim())
              out.push([(b.x - box.x) * k, (b.y - box.y) * k])
          }
        return {
          out,
          words: p.querySelectorAll('.cp-lyrics-word').length,
          high: p.offsetHeight,
        }
      }, i)
    }
    await seek(LINE(i) + 1000)
    const words = await rects()
    // Two lines on: nothing of it is drawn as words any more.
    await seek(LINE((i + 2) % 7) + 1000)
    await sleep(100)
    await seek(LINE((i + 4) % 7) + 1000)
    const text = await rects()
    const off = Math.max(
      ...words.out.map((p, k) =>
        Math.max(
          Math.abs(p[0] - text.out[k][0]),
          Math.abs(p[1] - text.out[k][1]),
        ),
      ),
    )
    breaks.push({
      off,
      ok:
        words.words > 0 &&
        text.words === 0 &&
        words.high === text.high &&
        words.out.length === text.out.length &&
        off < 0.6,
      rows: new Set(text.out.map((p) => Math.round(p[1]))).size,
    })
  }
  check(
    n('every letter stands where it stands as text'),
    breaks.every((b) => b.ok),
    breaks.map((b) => `${b.off.toFixed(2)} px in ${b.rows}`).join(', '),
  )
  check(
    n('one of them has several rows'),
    breaks.some((b) => b.rows > 1),
  )
  if (shots) {
    await seek(LINE(2) + 2200)
    await sleep(900)
    await win.screenshot({ path: path.join(shots, `${where}-long.png`) })
  }

  // A seek away in the middle of a line: its dim words don't flash.
  await playing(true)
  await seek(LINE(1) + 1000)
  await sleep(500)
  const flash = await win.evaluate(async (to) => {
    const p = window.__lines().find((x) => x.style.opacity === '1')
    const last = p.querySelector('.cp-lyrics-word:last-child')
    const el = window.__cp.player.getState().playerState.audioPlayerRef
    const out = []
    el.currentTime = to / 1000
    const t0 = performance.now()
    while (performance.now() - t0 < 500) {
      await new Promise((r) => requestAnimationFrame(r))
      const w = last.isConnected ? window.__strength(last) : 1
      out.push(Number(getComputedStyle(p).opacity) * w)
    }
    return out
  }, LINE(5) + 300)
  check(
    n("a seek away: dim words don't flash"),
    Math.max(...flash) < 0.56,
    `at most ${Math.max(...flash).toFixed(2)}, at the end ${flash.at(-1).toFixed(2)}`,
  )

  // Lyrics without word times.
  for (const title of ['Whole lines', 'Damaged']) {
    await play(title)
    await sleep(700)
    await seek(LINE(1) + 1000)
    await sleep(600)
    const l = await look()
    check(
      n(`${title}: drawn as lines`),
      l.line === 1 &&
        l.words === 0 &&
        l.asWords.length === 0 &&
        l.text === plain(TEXT[1]),
      JSON.stringify([l.line, l.words, l.text]),
    )
    if (shots)
      await win.screenshot({
        path: path.join(
          shots,
          `${where}-${title.toLowerCase().replace(' ', '-')}.png`,
        ),
      })
  }
  // TTML: the server cuts the words out, a second voice is part of the line.
  await play('Voices')
  await sleep(700)
  await playing(false)
  const v = await win.evaluate(async () => {
    const lines = window.__lines()
    return lines.map((p) => p.textContent)
  })
  check(
    n("TTML: the song's own text, not the translation"),
    v.length === 3 && v.every((x) => x === 'Two voices (ooh yeah)'),
    v.join(' / '),
  )
  if (!old) {
    // Up to 0.64 the server adds a TTML word's time to its line's.
    // The bit-perfect engine takes no notice of a seek under a quarter second.
    for (const ms of [200, 460, 800, 1700]) {
      await seek(LINE(1) + ms)
      await sleep(150)
      const l = await look()
      // Where the song really is: mpv goes to the nearest piece of the file.
      const into = l.ms - LINE(1)
      const sung = [0, 500, 300, 1500].map((x) => (x <= into ? 1 : 0)).join('')
      check(
        n(`TTML: both voices ${ms} ms into the line`),
        l.line === 1 && l.sung === sung && Math.abs(into - ms) < 200,
        `at ${Math.round(into)} ms: line ${l.line} ${l.sung}, wanted ${sung}`,
      )
    }
  }
}

group('away', async () => {
  // The window away and back. Playwright keeps every page visible, so the page
  // is told what the window would tell it.
  await play('Words', LINE(2) + 100)
  await sleep(900)
  const tell = (state) =>
    win.evaluate((v) => {
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => v,
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }, state)
  await tell('hidden')
  await sleep(500)
  const w = await watch(2000)
  check('away: no word wakes the page', w.words.length === 0, w.words.length)
  await tell('visible')
  await sleep(60)
  const r = await right()
  check('away: the right words when it is back', r.ok, r.detail)
  const on = await watch(2500)
  check(
    'away: and it goes on',
    on.late.length >= 4 && onTime(on.late),
    lateText(on.late),
  )
  await win.evaluate(() => delete document.visibilityState)
})

group('panel closed', async () => {
  // Back from the fullscreen player the panel has its words again; closed,
  // nothing of it goes on.
  const full = (on) =>
    win.evaluate(
      (x) => window.__cp.player.getState().fullscreen.setIsFullscreen(x),
      on,
    )
  await play('Words', LINE(1) + 100)
  await sleep(400)
  await full(true)
  await sleep(900)
  await seek(LINE(2) + 1300)
  await sleep(300)
  await full(false)
  await sleep(60)
  const r = await right()
  check('back from the fullscreen player: the right words', r.ok, r.detail)
  await sleep(500)
  await win.evaluate(() =>
    window.__cp.player.getState().actions.toggleLyricsAction(),
  )
  await sleep(900)
  const n = await win.evaluate(
    () => document.querySelectorAll('.cp-lyrics-word').length,
  )
  check('the panel closed: no words left', n === 0, n)
  await win.evaluate(() =>
    window.__cp.player.getState().actions.toggleLyricsAction(),
  )
  await sleep(900)
})

group('reduced motion', async () => {
  await play('Words', LINE(2) + 100)
  await win.emulateMedia({ reducedMotion: 'reduce' })
  await sleep(300)
  const seen = await win.evaluate(async () => {
    const out = new Set()
    const t0 = performance.now()
    while (performance.now() - t0 < 2500) {
      await new Promise((r) => requestAnimationFrame(r))
      for (const w of document.querySelectorAll('.cp-lyrics-word'))
        out.add(String(window.__strength(w)))
    }
    return [...out]
  })
  check(
    'reduced motion: a word is dim or bright, nothing between',
    seen.length === 2 && seen.includes('1') && seen.includes('0.45'),
    seen.join(', '),
  )
  await win.emulateMedia({ reducedMotion: null })
})

group('screen reader', async () => {
  await play('Words', LINE(4) + 100)
  await sleep(400)
  await playing(false)
  await s.cdp.send('Accessibility.enable')
  const { nodes } = await s.cdp.send('Accessibility.getFullAXTree')
  const by = new Map(nodes.map((x) => [x.nodeId, x]))
  const textOf = (x) =>
    x.role?.value === 'StaticText'
      ? x.name?.value
      : (x.childIds ?? []).map((i) => textOf(by.get(i))).join('')
  const lines = nodes.filter((x) => x.role?.value === 'paragraph').map(textOf)
  const want = plain(TEXT[4])
  check(
    'screen readers get the whole line in one paragraph',
    lines.includes(want),
    lines.find((x) => x?.startsWith('Won')) ?? 'not there',
  )
})

try {
  await win.evaluate(() =>
    window.__cp.player.getState().actions.toggleLyricsAction(),
  )
  for (const [name, fn] of groups) {
    if (ONLY && !ONLY.test(name)) continue
    console.log(`\n${name}`)
    // Everything but the fullscreen group looks at the panel.
    await win.evaluate(
      (open) => window.__cp.player.getState().fullscreen.setIsFullscreen(open),
      false,
    )
    await sleep(600)
    await fn()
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
