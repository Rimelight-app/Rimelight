// Nothing on the screen moves when a word lights up (0.8.3, after a recording
// from a laptop at 125 %). Where the page says a letter stands is not enough:
// a word that fades on a layer of its own makes Chromium draw everything
// behind it on another one, too, and at 125 % the letters there are rounded to
// other pixels. The lines below jumped by up to a pixel and back with every
// word. So this films the screen itself, at 100, 125 and 150 %:
//   - outside the words of the current line not one pixel changes;
//   - a word only gets brighter: no pixel of it goes back and forth.
// Usage (from tools/dev-rig, small library):
//   perf/xrun.sh node e2e-lyrics-still.mjs [dir for the films]
// SCALES=1.25; THEME; WHERE=panel|fullscreen. Needs ffmpeg with x11grab.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { FULLSCREEN } from './lib/open-fullscreen.mjs'
import { LINE, wordsServer } from './lib/words-songs.mjs'
import { launch, RIG, sleep } from './perf/lib.mjs'

const keep = process.argv[2]
if (keep) fs.mkdirSync(keep, { recursive: true })
const SCALES = (process.env.SCALES ?? '1,1.25,1.5').split(',')
const WHERE = (process.env.WHERE ?? 'panel,fullscreen').split(',')
/** Brightness steps of 255 that nobody sees. */
const NOTHING = 3
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? `  (${detail})` : ''}`)
  if (!ok) failed++
}

/** Films a piece of the screen until `stop()`; the pictures as grey bytes. */
async function film([x, y, w, h]) {
  const args = ['-v', 'error', '-f', 'x11grab', '-framerate', '60', '-video_size', `${w}x${h}`, '-draw_mouse', '0', '-i', `${process.env.DISPLAY}+${x},${y}`, '-pix_fmt', 'gray', '-f', 'rawvideo', '-']
  const ff = spawn('ffmpeg', args, { stdio: ['pipe', 'pipe', 'inherit'] })
  const parts = []
  let begun
  const first = new Promise((r) => (begun = r))
  ff.stdout.on('data', (d) => {
    parts.push(d)
    begun()
  })
  const end = new Promise((r) => ff.on('close', r))
  await first
  return async () => {
    ff.stdin.end('q')
    await end
    const all = Buffer.concat(parts)
    return Array.from({ length: Math.floor(all.length / (w * h)) }, (_, i) => all.subarray(i * w * h, (i + 1) * w * h))
  }
}

const nd = await wordsServer('lyrics-still', 4674)
// Also after an error: the next run needs its place.
process.on('exit', () => nd.stop())
const songs = (await nd.api('search3', { query: '', songCount: 20 })).searchResult3.song
for (const scale of SCALES) {
  const s = await launch({
    size: [1440, 900].map((v) => Math.round(v / Number(scale))),
    userData: path.join(RIG, 'userdata-lyrics-still'),
    login: false,
    fresh: true,
    args: [`--force-device-scale-factor=${scale}`],
  })
  const { win } = s
  await win.waitForFunction(() => window.__cp?.library)
  await win.evaluate(
    async ([url, theme]) => {
      window.__cp.app.getState().update.setOpenDialog(false)
      if (theme) window.__cp.theme.getState().setTheme(theme)
      await window.__cp.app.getState().actions.saveConfig({ url, username: 'admin', password: 'test1234' })
    },
    [nd.url, process.env.THEME],
  )
  await win.reload()
  await win.waitForFunction(() => window.__cp?.library)
  await sleep(2500)
  const playing = (on) => win.evaluate((x) => window.__cp.player.getState().actions.setPlayingState(x), on)
  await win.evaluate((list) => {
    const a = window.__cp.player.getState().actions
    a.setSongList(list, 0)
    a.setPlayingState(true)
    a.toggleLyricsAction()
    window.__lines = () => {
      const full = window.__cp.player.getState().fullscreen.isFullscreen
      return [...document.querySelectorAll('p.origin-left')].filter((p) => Boolean(p.closest('aside')) !== full)
    }
  }, [songs.find((x) => x.title === 'Words')])
  await win.waitForFunction(() => window.__lines().length > 2, null, { timeout: 15_000 })
  for (const where of WHERE) {
    if (where === 'fullscreen') {
      await win.evaluate((b) => document.querySelector(b).click(), FULLSCREEN)
      await sleep(1500)
      // Its background moves: only the words are looked at, on plain dark.
      await win.addStyleTag({ content: 'canvas { visibility: hidden !important }' })
    }
    let moved = 0
    let back = 0
    let lit = 0
    let worst = ''
    for (const line of [0, 1, 2, 4]) {
      await playing(false)
      await sleep(200)
      await win.evaluate((x) => (window.__cp.player.getState().playerState.audioPlayerRef.currentTime = x), (LINE(line) + 150) / 1000)
      await sleep(900)
      const at = await win.evaluate(
        ([line]) => {
          const box = window.__lines()[0].parentElement.parentElement.getBoundingClientRect()
          const words = [...window.__lines()[line].querySelectorAll('.cp-lyrics-word')].flatMap((w) => [...w.getClientRects()])
          const k = window.devicePixelRatio
          const r = (b) => [b.x, b.y, b.width, b.height].map((v) => v * k)
          return { box: r(box), words: words.map(r), off: [window.screenX * k, window.screenY * k] }
        },
        [line],
      )
      const [x, y, w, h] = at.box.map((v, i) => (i < 2 ? Math.ceil(v) : Math.floor(v) - 2))
      const stop = await film([x + Math.round(at.off[0]), y + Math.round(at.off[1]), w, h])
      await playing(true)
      await sleep(line === 4 ? 1500 : 2300)
      await playing(false)
      await sleep(300)
      const pictures = await stop()
      if (keep)
        for (const [i, p] of pictures.entries())
          fs.writeFileSync(path.join(keep, `${where}-${scale}-${line}-${String(i).padStart(3, '0')}.pgm`), Buffer.concat([Buffer.from(`P5 ${w} ${h} 255\n`), p]))
      const inWord = new Uint8Array(w * h)
      for (const [wx, wy, ww, wh] of at.words)
        for (let j = Math.max(0, Math.floor(wy - y) - 1); j < Math.min(h, wy - y + wh + 1); j++)
          for (let i = Math.max(0, Math.floor(wx - x) - 1); i < Math.min(w, wx - x + ww + 1); i++) inWord[j * w + i] = 1
      let out = 0
      let again = 0
      let up = 0
      for (let i = 0; i < w * h; i++) {
        let low = 255
        let high = 0
        let way = 0
        for (let f = 0; f < pictures.length; f++) {
          const v = pictures[f][i]
          if (v < low) low = v
          if (v > high) high = v
          if (f) way += Math.abs(v - pictures[f - 1][i])
        }
        if (high - low <= NOTHING) continue
        if (!inWord[i]) out++
        else {
          up++
          // As far as from the first picture to the last, and no farther.
          if (way - Math.abs(pictures.at(-1)[i] - pictures[0][i]) > 2 * NOTHING) again++
        }
      }
      moved += out
      back += again
      if (up) lit++
      worst += ` line ${line}: ${out}/${again} in ${pictures.length}`
    }
    const n = (t) => `${where}, ${Number(scale) * 100} %: ${t}`
    check(n('words lit up in the film'), lit === 4, lit)
    check(n('nothing moves outside the words'), moved === 0, `${moved} pixels changed`)
    check(n('a word only gets brighter'), back === 0, `${back} pixels went back and forth;${worst}`)
  }
  check(`${Number(scale) * 100} %: no page errors`, s.errors.length === 0, s.errors.join(' | '))
  await s.close()
}
await nd.stop()
console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)
