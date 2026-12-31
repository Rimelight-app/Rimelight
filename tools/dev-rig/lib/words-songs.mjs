// Songs with word times in their lyrics, on a Navidrome of their own
// (0.8.2): for e2e-lyrics-words.mjs, e2e-lyrics-light.mjs and
// perf/lyrics-motion.mjs.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { RIG } from '../perf/lib.mjs'
import { ownServer } from './own-server.mjs'

/** Lines of words: one line every 4 s from 2 s, a word every 0.4 s. */
export const TEXT = [
  'Every word lights up when it is sung',
  'Нощна смяна, тих трамвай, а градът още свети',
  'A very long line that has to be broken in the panel, with a few-hyphened-words, too',
  '夜の 街を 歩いて いく',
  "Won|der|ful, isn't it?",
  '한국어 가사도 한 단어씩',
  'And the last one stays until the end',
]
export const LINE = (i) => 2000 + i * 4000
export const stamp = (ms) =>
  `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${((ms % 60000) / 1000).toFixed(2).padStart(5, '0')}`
/** Pieces with the space behind them; "|" parts syllables. */
const pieces = (line) => line.split(/(?<= )/).flatMap((w) => w.split('|'))
export const plain = (line) => line.replaceAll('|', '')
export const WORDS = TEXT.map((l, i) =>
  pieces(l).map((text, k) => ({ text, ms: LINE(i) + k * 400 })),
)
const enhanced = WORDS.map(
  (ws, i) =>
    `[${stamp(LINE(i))}]${ws.map((w) => `<${stamp(w.ms)}>${w.text}`).join('')}`,
).join('\n')
const whole = TEXT.map((l, i) => `[${stamp(LINE(i))}]${plain(l)}`).join('\n')
const damaged = TEXT.map(
  (l, i) =>
    `[${stamp(LINE(i))}]${pieces(l)
      .map((w, k) => `<${stamp(LINE(i) - k * 700)}>${w}`)
      .join('')}`,
).join('\n')
/**
 * Difficult times (0.8.3), as [the line's start, [word, its start], …]: very
 * fast syllables, a first word that comes later than its line, a long pause
 * inside a line and one behind it, lines that follow each other quickly.
 */
export const HARD = [
  [2000, ['Бър', 2000], ['зо ', 2080], ['ми', 2160], ['на', 2240], ['ва ', 2360], ['през ', 2510], ['целия ', 2720], ['град', 3300]],
  [5000, ['Later ', 5350], ['than ', 5600], ['its ', 5750], ['line', 5900]],
  [8000, ['A ', 8000], ['long ', 8300], ['pause ', 8700], ['here', 12_000]],
  [16_000, ['One ', 16_000], ['quick ', 16_100], ['line', 16_250]],
  [16_600, ['and ', 16_600], ['one ', 16_700], ['more', 16_800]],
  [17_200, ['and ', 17_200], ['the ', 17_450], ['last ', 17_700], ['of ', 17_900], ['them ', 18_100], ['all', 18_400]],
  [22_000, ['Кра', 22_000], ['ят ', 22_600], ['на ', 23_000], ['песента', 23_400]],
]
const hard = HARD.map(
  ([start, ...words]) =>
    `[${stamp(start)}]${words.map(([text, ms]) => `<${stamp(ms)}>${text}`).join('')}`,
).join('\n')
const sec = (ms) => `${(ms / 1000).toFixed(3)}s`
const ttml = `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" itunes:timing="Word" xml:lang="en"><head><metadata><ttm:agent type="person" xml:id="v1"/><iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal"><translations><translation type="subtitle" xml:lang="bg"><text for="L1">Превод</text></translation></translations></iTunesMetadata></metadata></head><body dur="30s"><div>${[
  0, 1, 2,
]
  .map(
    (i) =>
      `<p begin="${sec(LINE(i))}" end="${sec(LINE(i) + 3900)}" itunes:key="L${i + 1}" ttm:agent="v1"><span begin="${sec(LINE(i))}" end="${sec(LINE(i) + 300)}">Two</span> <span begin="${sec(LINE(i) + 500)}" end="${sec(LINE(i) + 900)}">voices</span> <span ttm:role="x-bg"><span begin="${sec(LINE(i) + 300)}" end="${sec(LINE(i) + 700)}">(ooh</span> <span begin="${sec(LINE(i) + 1500)}" end="${sec(LINE(i) + 1900)}">yeah)</span></span></p>`,
  )
  .join('')}</div></body></tt>`

/** The server with five songs of a minute each: Words, Whole lines, … */
export async function wordsServer(name, port) {
  const music = path.join(RIG, `${name}-music`)
  fs.rmSync(music, { recursive: true, force: true })
  const folder = path.join(music, 'Rig', 'Words')
  fs.mkdirSync(folder, { recursive: true })
  const FILES = {
    Words: ['lrc', enhanced],
    'Whole lines': ['lrc', whole],
    Damaged: ['lrc', damaged],
    Voices: ['ttml', ttml],
    'Fast and slow': ['lrc', hard],
  }
  for (const [i, [title, [ext, text]]] of Object.entries(FILES).entries()) {
    const file = path.join(folder, `0${i + 1} ${title}`)
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=330:sample_rate=22050:duration=60',
      '-af',
      'volume=0.05',
      '-metadata',
      `title=${title}`,
      '-metadata',
      'artist=Rig Words',
      '-metadata',
      'album=Words',
      '-metadata',
      `track=${i + 1}`,
      `${file}.flac`,
    ])
    fs.writeFileSync(`${file}.${ext}`, text)
  }
  return ownServer({ rig: RIG, dir: path.join(RIG, name), port, music })
}

/**
 * For the page: how strong a word is. Since 0.8.3 its colour says so, up to
 * 0.8.2 its opacity did.
 */
export const wordStrength = (win) =>
  win.evaluate(() => {
    window.__strength = (el) => {
      const c = getComputedStyle(el)
      const a = c.color.match(/[\d.]+/g)?.[3]
      return Number(c.opacity) * (a === undefined ? 1 : Number(a))
    }
  })
