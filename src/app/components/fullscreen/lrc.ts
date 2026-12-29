import {
  type LrcWord,
  readWords,
  stampMs,
  wordsAt,
  wordsFit,
} from '../../../service/lyrics-words.ts'

export interface LrcLine {
  time: number // ms
  text: string
  /** When each word is sung (0.8.2), if the lyrics say so. */
  words?: LrcWord[]
}

/** Allow time to settle before the next lyric becomes active. */
export function lyricTravelMs(gapMs: number, rate: number) {
  if (!Number.isFinite(gapMs)) return 420
  const gap = gapMs / (rate > 0 ? rate : 1)
  return gap < 120 ? 0 : Math.min(680, Math.round(gap * 0.65))
}

const TIME = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g

/**
 * Parses LRC text into time-sorted lines; metadata tags are skipped. Words
 * whose times are damaged are left out, their line stays.
 */
export function parseLrc(lrc: string): LrcLine[] {
  const all: LrcLine[] = []
  for (const raw of lrc.split(/\r?\n/)) {
    const times = [...raw.matchAll(TIME)].map((m) => stampMs(m[1], m[2], m[3]))
    if (!times.length) continue
    const { text, words } = readWords(raw.replace(TIME, ''), times[0])
    for (const time of times)
      all.push({
        time,
        text,
        ...(words && { words: wordsAt(words, times, time) }),
      })
  }
  all.sort((a, b) => a.time - b.time)
  return all.map((line, i) => {
    if (!line.words) return line
    // Several lines may share a time (a translation below its line).
    const next = all.slice(i + 1).find((l) => l.time > line.time)
    const fit = wordsFit(line.words, line.time, next?.time ?? Infinity)
    return fit ? line : { time: line.time, text: line.text }
  })
}

/** The line that is being sung at `ms`; -1 before the first one. */
export function lineAt(lines: readonly LrcLine[], ms: number) {
  let lo = 0
  let hi = lines.length - 1
  let idx = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= ms) {
      idx = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return idx
}

const LINE_STAMP = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/
const META_TAG = /^\[[a-z#]+:[^\]]*\]$/i

/**
 * Whether lyrics text is synced LRC (0.7.4). Most lines start with a
 * [mm:ss] stamp; ID tags ([ar:…], [ti:…], [offset:…]) don't count either
 * way. 0.7.3 only looked at the first characters for [00:, [01: or [02:, so
 * a file with ID tags first, or a first line after 3 minutes, showed as
 * plain text.
 */
export function isSyncedLrc(text: string): boolean {
  let stamped = 0
  let plain = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || META_TAG.test(line)) continue
    if (LINE_STAMP.test(line)) stamped++
    else plain++
  }
  return stamped > 0 && stamped >= plain
}
