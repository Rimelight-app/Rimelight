import { times } from '../design/tokens.ts'
import type { IStructuredCueLine } from '../types/responses/song'

/**
 * The words of a lyrics line and when each is sung (0.8.2). Everywhere in the
 * app a line with word times is a line of enhanced LRC:
 *
 *   [00:01.00] <00:01.00>First <00:01.50>words<00:02.20>
 *
 * A mark before a word is its start, a mark with nothing behind it the end of
 * the one before. After such an end a second voice may begin, earlier than
 * the first one stopped. Of the app it needs only the table of times, so the
 * renderer, the reader of local files and tools/dev-rig/lyrics-words-unit.mjs
 * can use it.
 */

export interface LrcWord {
  /** Starts at (ms). */
  time: number
  /** With the space behind it, if there is one. */
  text: string
  /** Ends at (ms), where it is written down. */
  end?: number
}

const MARK = /<(\d+):(\d+)(?:[.:](\d+))?>/g

/** Minutes, seconds and a fraction ("5" is half a second) in ms. */
export function stampMs(min: string, sec: string, frac?: string) {
  const ms = frac ? Number(frac.padEnd(3, '0').slice(0, 3)) : 0
  return Number(min) * 60_000 + Number(sec) * 1000 + ms
}

/** 2 880 000 → "48:00.00". Past an hour the minutes go on: "61:05.20". */
export function stamp(ms: number) {
  const hundredths = Math.floor(Math.max(0, ms) / 10)
  const minutes = Math.floor(hundredths / 6000)
  const seconds = ((hundredths % 6000) / 100).toFixed(2)
  return `${String(minutes).padStart(2, '0')}:${seconds.padStart(5, '0')}`
}

/**
 * A line without its marks, and its words. `start`: when the line begins; a
 * text before the first mark is sung from there. The words one after the
 * other are exactly the text.
 */
export function readWords(
  line: string,
  start = 0,
): { text: string; words?: LrcWord[] } {
  // Without a mark the text stays as it is, double spaces too.
  if (line.search(MARK) < 0) return { text: line.trim() }
  const words: LrcWord[] = []
  /** The next piece belongs to a word of its own that starts at `time`. */
  const add = (time: number, raw: string) => {
    let text = raw.replace(/\s{2,}/g, ' ')
    const before = words.at(-1)
    // Two spaces that meet are one.
    if (!before) text = text.trimStart()
    else if (/^\s/.test(text) && /\s$/.test(before.text)) {
      before.text = `${before.text.trimEnd()} `
      text = text.trimStart()
    }
    if (text.trim()) words.push({ time, text })
    else if (before) {
      before.text += text
      before.end = time
    }
  }
  let from = 0
  let time = start
  let lead = true
  for (const m of line.matchAll(MARK)) {
    const piece = line.slice(from, m.index)
    if (!lead || piece.trim()) add(time, piece)
    lead = false
    time = stampMs(m[1], m[2], m[3])
    from = m.index + m[0].length
  }
  add(time, line.slice(from))
  const last = words.at(-1)
  if (!last) return { text: '' }
  last.text = last.text.trimEnd()
  return { text: words.map((w) => w.text).join(''), words }
}

/** The same words so many ms later. */
export const wordsLater = (words: readonly LrcWord[], by: number) =>
  words.map((w) => ({
    ...w,
    time: w.time + by,
    ...(w.end !== undefined && { end: w.end + by }),
  }))

/**
 * The words of a line that is sung at several `times`
 * ("[00:10.00][01:20.00]…"), for one of them. They are written down once, for
 * the time nearest to them.
 */
export function wordsAt(words: LrcWord[], times: number[], time: number) {
  const first = words[0].time
  const of = times.reduce((a, b) =>
    Math.abs(b - first) < Math.abs(a - first) ? b : a,
  )
  return of === time ? words : wordsLater(words, time - of)
}

/** Back in time, behind a word whose end is written down: another voice. */
const isBack = (before: LrcWord | undefined, w: LrcWord) =>
  before !== undefined && w.time < before.time

function voicesOf(words: readonly LrcWord[]) {
  const voices: LrcWord[][] = []
  words.forEach((w, i) => {
    if (!i || isBack(words[i - 1], w)) voices.push([w])
    else voices[voices.length - 1].push(w)
  })
  return voices
}

/** A line's own time is often rounded: a word may be this much before it. */
const ROUNDED_MS = 100

/**
 * Whether these times can be shown for a line from `start` to the `next` one.
 * Damaged times (back in time, before the line, most of them after it) make a
 * line without words, and so does one word for the whole line. A few words
 * after it are fine: lines of two singers overlap.
 */
export function wordsFit(
  words: readonly LrcWord[],
  start: number,
  next: number,
) {
  let late = 0
  for (const [i, w] of words.entries()) {
    const before = words[i - 1]
    if (w.time < start - ROUNDED_MS) return false
    if (isBack(before, w) && before.end === undefined) return false
    if (w.time >= next) late++
  }
  return late * 2 < words.length && words.some((w) => w.time > start)
}

/** When a word of a line begins, in the order they are sung (0.8.3). */
export interface WordCue {
  time: number
  /** Which of the line's words: two singers' may come in another order. */
  index: number
  /** Until the next one, or the next line (ms). */
  gap: number
}

/** `until`: when the next line begins (ms). */
export function wordCues(words: readonly LrcWord[], until: number): WordCue[] {
  const cues = words
    .map(({ time }, index) => ({ time, index, gap: 0 }))
    .sort((a, b) => a.time - b.time)
  let next = until
  for (let i = cues.length - 1; i >= 0; i--) {
    // Words that begin together all have until the next one after them.
    if (cues[i + 1]?.time > cues[i].time) next = cues[i + 1].time
    cues[i].gap = Math.max(0, next - cues[i].time)
  }
  return cues
}

/** How long a word takes to light up, with so much time until the next one. */
export const wordFadeMs = (gap: number) =>
  gap < times.lyricsWordQuick
    ? Math.min(
        times.lyricsWordQuickMost,
        Math.max(times.lyricsWordQuickLeast, gap),
      )
    : times.lyricsWord

const same = (a: string, b: string) =>
  a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

/**
 * What the server says about one line's words (a `cueLine` for each voice), as
 * enhanced LRC without the line's own time. Null: there is nothing, or it
 * doesn't give the line's text.
 *
 * The words of a TTML file come without the spaces between them, so they are
 * cut out of the whole line. The places are counted in bytes of UTF-8, not in
 * letters: a Cyrillic one has two.
 */
export function wordsToLrc(
  line: string,
  cueLines: readonly IStructuredCueLine[],
): string | null {
  const voices = cueLines.filter((c) => c.cue?.length)
  if (!voices.length) return null
  let out = ''
  for (const [n, voice] of voices.entries()) {
    const bytes = new TextEncoder().encode(voice.value)
    const text = new TextDecoder()
    for (const [i, word] of voice.cue.entries()) {
      // Up to the next word: the space between two goes with the first.
      const to = voice.cue[i + 1]?.byteStart ?? bytes.length
      const from = i ? word.byteStart : 0
      out += `<${stamp(word.start)}>${text.decode(bytes.subarray(from, to))}`
    }
    const more = n < voices.length - 1
    const last = voice.cue[voice.cue.length - 1]
    if (more || last.end !== undefined)
      out = `${out.trimEnd()}<${stamp(last.end ?? last.start)}>`
    if (more) out += ' '
  }
  return same(readWords(out).text, line) ? out : null
}

/**
 * The same the other way round, for "Music on this computer": words as the
 * server's `cueLine`s. `index`: which line they belong to.
 */
export function cueLinesOf(
  words: readonly LrcWord[],
  index: number,
): IStructuredCueLine[] {
  const encoder = new TextEncoder()
  return voicesOf(words).map((voice) => {
    let at = 0
    const cue = voice.map((w, i) => {
      const value = i === voice.length - 1 ? w.text.trimEnd() : w.text
      const byteStart = at
      at += encoder.encode(value).length
      const end = w.end ?? voice[i + 1]?.time
      return {
        start: w.time,
        ...(end !== undefined && { end }),
        byteStart,
        byteEnd: at - 1,
        value,
      }
    })
    return {
      index,
      start: voice[0].time,
      value: cue.map((c) => c.value).join(''),
      cue,
    }
  })
}
