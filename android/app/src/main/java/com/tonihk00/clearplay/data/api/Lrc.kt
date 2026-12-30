package com.tonihk00.clearplay.data.api

private val TIME = Regex("""\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?]""")

private val OFFSET = Regex("""^\s*\[offset:\s*([+-]?\d{1,9})\s*]""", RegexOption.IGNORE_CASE)

/**
 * Parses LRC text into time-sorted lines; metadata tags are skipped, [offset:+N] moves every line N ms earlier.
 * Same rules as the desktop. Lines in enhanced LRC get their words (LyricWords.kt).
 */
fun parseLrc(lrc: String): List<LyricLine> {
    val out = ArrayList<LyricLine>()
    var offset = 0L
    for (raw in lrc.lines()) {
        val stamps = TIME.findAll(raw).toList()
        if (stamps.isEmpty()) {
            OFFSET.find(raw)?.let { offset = it.groupValues[1].toLong() }
            continue
        }
        val times = stamps.map { m -> m.destructured.let { (min, sec, frac) -> stampMs(min, sec, frac) } }
        val line = readWords(raw.replace(TIME, "").trim(), times[0])
        for (ms in times) out += LyricLine(ms, line.text, spans = wordsAt(line.spans, times, ms))
    }
    return settled(out, offset)
}

/**
 * Where playback is in synced lyrics: the line being sung, -1 before the first one ([index]), and
 * when the next one starts ([nextMs], null after the last). A line is sung from its own timestamp on,
 * never early. Of several lines with one timestamp the last wins, as on the desktop.
 */
data class LyricCue(val index: Int, val nextMs: Long?)

/** The cue at [positionMs]. [lines] are in time order ([inTimeOrder]). */
fun cueAt(lines: List<LyricLine>, positionMs: Long): LyricCue {
    var lo = 0
    var hi = lines.lastIndex
    var idx = -1
    while (lo <= hi) {
        val mid = (lo + hi) ushr 1
        if ((lines[mid].timeMs ?: 0) <= positionMs) {
            idx = mid
            lo = mid + 1
        } else {
            hi = mid - 1
        }
    }
    // The last line at a timestamp won, so the line after it starts strictly later.
    return LyricCue(idx, lines.getOrNull(idx + 1)?.timeMs)
}

private val WORD_TIME = Regex("""<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>""")

/**
 * A synced line as shown: without the word time tags some files carry ("<00:12.30>Hello"), and
 * without the double spaces they leave. Anything else in angle brackets, and lines without such
 * tags, stay as they are (L7).
 */
fun shownLine(line: LyricLine): LyricLine =
    if ('<' !in line.text || !WORD_TIME.containsMatchIn(line.text)) line
    else line.copy(text = line.text.replace(WORD_TIME, "").replace(Regex(" {2,}"), " ").trim())

/**
 * Synced lines in time order for display. A server's structured lyrics come in the order it sends
 * them; the search needs them sorted. Lines with one timestamp keep their order. The same list when
 * it is in order already (or not synced at all).
 */
fun inTimeOrder(lines: List<LyricLine>): List<LyricLine> {
    if (lines.any { it.timeMs == null }) return lines
    for (i in 1 until lines.size) if (lines[i].timeMs!! < lines[i - 1].timeMs!!) return lines.sortedBy { it.timeMs }
    return lines
}
