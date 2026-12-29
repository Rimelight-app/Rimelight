// Songs with word times in their lyrics, on a Navidrome of their own
// (0.8.2): for e2e-lyrics-words.mjs and perf/lyrics-motion.mjs.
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
const sec = (ms) => `${(ms / 1000).toFixed(3)}s`
const ttml = `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" itunes:timing="Word" xml:lang="en"><head><metadata><ttm:agent type="person" xml:id="v1"/><iTunesMetadata xmlns="http://music.apple.com/lyric-ttml-internal"><translations><translation type="subtitle" xml:lang="bg"><text for="L1">Превод</text></translation></translations></iTunesMetadata></metadata></head><body dur="30s"><div>${[
  0, 1, 2,
]
  .map(
    (i) =>
      `<p begin="${sec(LINE(i))}" end="${sec(LINE(i) + 3900)}" itunes:key="L${i + 1}" ttm:agent="v1"><span begin="${sec(LINE(i))}" end="${sec(LINE(i) + 300)}">Two</span> <span begin="${sec(LINE(i) + 500)}" end="${sec(LINE(i) + 900)}">voices</span> <span ttm:role="x-bg"><span begin="${sec(LINE(i) + 300)}" end="${sec(LINE(i) + 700)}">(ooh</span> <span begin="${sec(LINE(i) + 1500)}" end="${sec(LINE(i) + 1900)}">yeah)</span></span></p>`,
  )
  .join('')}</div></body></tt>`

/** The server with four songs of a minute each: Words, Whole lines, … */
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
