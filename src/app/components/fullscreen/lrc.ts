interface LrcLine {
  time: number // ms
  text: string
}

/** Allow time to settle before the next lyric becomes active. */
export function lyricTravelMs(gapMs: number, rate: number) {
  if (!Number.isFinite(gapMs)) return 420
  const gap = gapMs / (rate > 0 ? rate : 1)
  return gap < 120 ? 0 : Math.min(680, Math.round(gap * 0.65))
}

const TIME = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
/** Word-by-word time markers (enhanced LRC), shown as plain lines here. */
const WORD_MARKER = /<\d+:\d+(?:[.:]\d+)?>/g

/** "<00:20.00>Word <00:20.60>by" → "Word by" (other text left as it is). */
function stripWordMarkers(line: string) {
  if (!line.includes('<')) return line
  const out = line.replace(WORD_MARKER, '')
  return out === line ? line : out.replace(/\s{2,}/g, ' ')
}

/** Parses LRC text into time-sorted lines; metadata tags are skipped. */
export function parseLrc(lrc: string): LrcLine[] {
  const out: LrcLine[] = []
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(TIME)]
    if (!stamps.length) continue
    const text = stripWordMarkers(raw.replace(TIME, '')).trim()
    for (const m of stamps) {
      const frac = m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) : 0
      out.push({
        time: Number(m[1]) * 60_000 + Number(m[2]) * 1000 + frac,
        text,
      })
    }
  }
  return out.sort((a, b) => a.time - b.time)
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
