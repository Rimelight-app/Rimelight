package com.tonihk00.clearplay.data.api

/**
 * The words of a synced line and when each is sung (1.8.2), from both ways they come: enhanced LRC
 * ("[00:10.00]<00:10.00>First <00:10.60>words<00:11.40>") and a server's cues (OpenSubsonic
 * getLyricsBySongId with enhanced=true). Pure. The rules are the desktop's (0.8.2, lyrics-words.ts):
 * times that are damaged leave a line without words, never without its text.
 */
private val WORD = Regex("""<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>""")
private val SPACES = Regex(" {2,}")

/** A line's own time is often rounded: a word may be this much before it. */
private const val ROUNDED_MS = 100L

/** More pieces than any sung line has: such a line lights up as a whole. */
private const val MOST_WORDS = 400

/** Minutes, seconds and a fraction ("5" is half a second) in milliseconds. */
internal fun stampMs(min: String, sec: String, frac: String): Long =
    min.toLong() * 60_000 + sec.toLong() * 1_000 + if (frac.isEmpty()) 0 else frac.padEnd(3, '0').take(3).toLong()

/** What one line says: its text as shown, and its words (not checked yet: [settled]). */
internal class ReadLine(val text: String, val spans: List<LyricSpan>)

/**
 * [raw], a line without its own time stamps, in enhanced LRC. A mark before a word is its start, a mark
 * with nothing behind it the end of the one before; text before the first mark is sung from [lineMs].
 * After a written end another voice may begin, earlier than the first one stopped. The text is
 * [shownLine]'s; anything in angle brackets that isn't a time stays in it.
 */
internal fun readWords(raw: String, lineMs: Long): ReadLine {
    val marks = if ('<' in raw) WORD.findAll(raw).toList() else emptyList()
    if (marks.isEmpty()) return ReadLine(raw, emptyList())

    class Piece(val ms: Long, val from: Int, val to: Int, var end: Long? = null, var voice: Int = 0)
    val bare = StringBuilder(raw.length)
    val pieces = ArrayList<Piece>()
    fun piece(ms: Long, text: String) {
        val from = bare.length
        bare.append(text)
        if (text.isNotBlank()) pieces += Piece(ms, from, bare.length)
        else pieces.lastOrNull()?.let { if (it.end == null) it.end = ms }
    }
    val lead = raw.substring(0, marks[0].range.first)
    if (lead.isBlank()) bare.append(lead) else piece(lineMs, lead)
    marks.forEachIndexed { i, m ->
        val (min, sec, frac) = m.destructured
        piece(stampMs(min, sec, frac), raw.substring(m.range.last + 1, marks.getOrNull(i + 1)?.range?.first ?: raw.length))
    }

    // Back in time is another voice behind a written end, and damage anywhere else.
    var damaged = false
    for (i in 1 until pieces.size) {
        val before = pieces[i - 1]
        val back = pieces[i].ms < before.ms
        if (back && before.end == null) damaged = true
        pieces[i].voice = before.voice + if (back) 1 else 0
    }

    // Two spaces that meet where a mark was are one: where each letter goes.
    val at = IntArray(bare.length + 1)
    val out = StringBuilder(bare.length)
    for (i in bare.indices) {
        at[i] = out.length
        if (bare[i] != ' ' || i == 0 || bare[i - 1] != ' ') out.append(bare[i]) else at[i] = out.length - 1
    }
    at[bare.length] = out.length
    val text = out.trim().toString()
    if (damaged) return ReadLine(text, emptyList())
    val cut = out.indexOfFirst { !it.isWhitespace() }.coerceAtLeast(0)
    val spans = pieces.map { p ->
        LyricSpan(p.ms, p.end, (at[p.from] - cut).coerceIn(0, text.length), (at[p.to] - cut).coerceIn(0, text.length), if (p.voice == 0) null else "${p.voice + 1}")
    }
    return ReadLine(text, trimmed(text, spans) ?: emptyList())
}

/** One word of a server's answer: places in bytes of UTF-8, both inclusive, in the text of its voice. */
internal class Cue(val startMs: Long, val endMs: Long?, val byteStart: Int, val byteEnd: Int, val value: String?)

/** One voice of a line, as the server sends it (a cueLine). */
internal class CueVoice(val startMs: Long?, val value: String, val agent: String?, val cues: List<Cue>)

/**
 * A server's cues as the words of [text], or null when they don't fit it. The voices one after the other
 * must be exactly the line (but for its spaces), so every word has one place and none is searched for.
 */
internal fun wordsOf(text: String, lineMs: Long, voices: List<CueVoice>): List<LyricSpan>? {
    if (voices.none { it.cues.isNotEmpty() }) return null
    // Where the line's own letters are; the voices' letters are the same ones, in the same order.
    val letters = text.indices.filter { !text[it].isWhitespace() }
    var used = 0
    val spans = ArrayList<LyricSpan>()
    for ((n, voice) in voices.withIndex()) {
        val value = voice.value
        val place = IntArray(value.length) { -1 }
        for (i in value.indices) {
            if (value[i].isWhitespace()) continue
            val to = letters.getOrNull(used++) ?: return null
            if (text[to] != value[i]) return null
            place[i] = to
        }
        val name = voice.agent?.takeIf { it.isNotBlank() } ?: if (n == 0) null else "${n + 1}"
        fun span(ms: Long, end: Long?, from: Int, to: Int): LyricSpan? {
            val first = (from until to).firstOrNull { place[it] >= 0 } ?: return null
            val last = (from until to).last { place[it] >= 0 }
            return LyricSpan(ms, end?.takeIf { it > ms }, place[first], place[last] + 1, name)
        }
        if (voice.cues.isEmpty()) { // a voice without word times: sung as a whole
            span(voice.startMs ?: lineMs, null, 0, value.length)?.let { spans += it }
            continue
        }
        val chars = charsAtBytes(value) ?: return null
        class Word(val ms: Long, var end: Long?, val from: Int)
        val words = ArrayList<Word>()
        var byte = -1
        for (c in voice.cues) {
            if (c.byteStart <= byte || c.byteEnd < c.byteStart || c.byteEnd + 1 >= chars.size) return null
            byte = c.byteEnd
            val from = chars[c.byteStart]
            val to = chars[c.byteEnd + 1]
            if (from < 0 || to < 0) return null // in the middle of a letter
            val said = value.substring(from, to)
            if (c.value != null && c.value.trim() != said.trim()) return null
            if (words.isNotEmpty() && c.startMs < words.last().ms) return null
            if (said.isBlank()) words.lastOrNull()?.let { if (it.end == null) it.end = c.startMs }
            else words += Word(c.startMs, c.endMs, from)
        }
        // What stands between two words (a comma, a dash) goes with the first; what stands before all, with the first word.
        for ((i, w) in words.withIndex()) {
            span(w.ms, w.end, if (i == 0) 0 else w.from, words.getOrNull(i + 1)?.from ?: value.length)?.let { spans += it }
        }
    }
    if (used != letters.size) return null
    return trimmed(text, spans)
}

/** The place in [value] of each byte of its UTF-8, -1 inside a letter; one more for its end. Null: not text that UTF-8 has. */
private fun charsAtBytes(value: String): IntArray? {
    val out = IntArray(value.length * 4 + 1) { -1 }
    var byte = 0
    var i = 0
    while (i < value.length) {
        out[byte] = i
        val c = value[i]
        when {
            c.code < 0x80 -> byte += 1
            c.code < 0x800 -> byte += 2
            !c.isSurrogate() -> byte += 3
            c.isHighSurrogate() && i + 1 < value.length && value[i + 1].isLowSurrogate() -> { byte += 4; i++ }
            else -> return null
        }
        i++
    }
    out[byte] = value.length
    return out.copyOf(byte + 1)
}

/**
 * [spans] without the spaces at their ends, in the order of the text. A cut through one letter as it is
 * drawn (an accent, an emoji of several parts, lam-alef) isn't one: both sides are one word then, sung from
 * the first. Null when they overlap, or when such a letter belongs to two voices.
 */
private fun trimmed(text: String, spans: List<LyricSpan>): List<LyricSpan>? {
    val out = ArrayList<LyricSpan>()
    for (s in spans.sortedBy { it.from }) {
        var from = s.from
        var to = s.to
        while (from < to && text[from].isWhitespace()) from++
        while (to > from && text[to - 1].isWhitespace()) to--
        if (from >= to) continue
        val before = out.lastOrNull()
        if (before != null && from < before.to) return null
        if (before != null && from == before.to && !splits(text, from)) {
            if (before.voice != s.voice) return null
            out[out.lastIndex] = before.copy(to = to, endMs = s.endMs, startMs = minOf(before.startMs, s.startMs))
        } else out += s.copy(from = from, to = to, endMs = s.endMs?.takeIf { it > s.startMs })
    }
    return out
}

/** Whether what is drawn left and right of [at] are letters of their own. */
private fun splits(text: String, at: Int): Boolean {
    if (at <= 0 || at >= text.length) return true
    val c = text.codePointAt(at)
    val b = text.codePointBefore(at)
    if (text[at].isLowSurrogate() && text[at - 1].isHighSurrogate()) return false
    if (c == 0x200D || b == 0x200D || c in 0xFE00..0xFE0F || c in 0xE0100..0xE01EF || c in 0x1F3FB..0x1F3FF || c in 0xE0020..0xE007F) return false
    when (Character.getType(c).toByte()) {
        Character.NON_SPACING_MARK, Character.ENCLOSING_MARK, Character.COMBINING_SPACING_MARK -> return false
    }
    if (c in 0x1160..0x11FF) return false // Hangul written in parts
    if (c in FLAGS && b in FLAGS) { // two of them are one flag
        var i = at
        var n = 0
        while (i >= 2 && text.codePointBefore(i) in FLAGS) { n++; i -= 2 }
        return n % 2 == 0
    }
    if (c == 0x622 || c == 0x623 || c == 0x625 || c == 0x627) { // lam-alef is one shape, also with marks between
        var i = at
        while (i > 0 && Character.getType(text[i - 1]).toByte() == Character.NON_SPACING_MARK) i--
        return i == 0 || text[i - 1].code != 0x644
    }
    return true
}

private val FLAGS = 0x1F1E6..0x1F1FF

/** Whether [spans] show a line being sung: damaged times, or only one moment for all of it, don't. */
private fun fit(text: String, spans: List<LyricSpan>, lineMs: Long, nextMs: Long): Boolean {
    if (spans.size > MOST_WORDS) return false
    if (spans.any { it.startMs < lineMs - ROUNDED_MS || it.from < 0 || it.to > text.length || it.from >= it.to }) return false
    if (spans.zipWithNext().any { (a, b) -> b.from < a.to }) return false
    // Lines of two singers overlap: a few words may come after the next line has begun.
    if (spans.count { it.startMs >= nextMs } * 2 >= spans.size) return false
    if (spans.groupBy { it.voice }.values.any { v -> v.zipWithNext().any { (a, b) -> b.startMs < a.startMs } }) return false
    return spans.filter { s -> (s.from until s.to).any { !punctuation(text[it]) } }.distinctBy { maxOf(it.startMs, lineMs) }.size >= 2
}

private fun punctuation(c: Char): Boolean = when (Character.getType(c).toByte()) {
    Character.CONNECTOR_PUNCTUATION, Character.DASH_PUNCTUATION, Character.START_PUNCTUATION, Character.END_PUNCTUATION,
    Character.INITIAL_QUOTE_PUNCTUATION, Character.FINAL_QUOTE_PUNCTUATION, Character.OTHER_PUNCTUATION -> true
    else -> c.isWhitespace()
}

/**
 * Lines as the app keeps them: [offsetMs] taken off once (a positive one moves lyrics earlier), in time order,
 * and only with words that fit. Lines without a time stay as they are.
 */
internal fun settled(lines: List<LyricLine>, offsetMs: Long = 0): List<LyricLine> {
    if (lines.any { it.timeMs == null }) return if (lines.none { it.spans.isNotEmpty() }) lines else lines.map { it.copy(spans = emptyList()) }
    fun LyricSpan.earlier() = if (offsetMs == 0L) this else copy(startMs = startMs - offsetMs, endMs = endMs?.minus(offsetMs))
    val sorted = inTimeOrder(
        if (offsetMs == 0L) lines
        else lines.map { l -> l.copy(timeMs = l.timeMs!! - offsetMs, endMs = l.endMs?.minus(offsetMs), spans = l.spans.map { it.earlier() }) },
    )
    var next = Long.MAX_VALUE // the first later line's time, from the end on
    val out = sorted.toMutableList()
    for (i in sorted.indices.reversed()) {
        val l = sorted[i]
        val after = sorted.getOrNull(i + 1)?.timeMs
        if (after != null && after > l.timeMs!!) next = after
        if (l.spans.isNotEmpty() && !fit(l.text, l.spans, l.timeMs!!, next)) out[i] = l.copy(spans = emptyList())
    }
    return out
}

/** Lyrics saved before 1.8.2, or by a server that leaves the marks in: the words are read from the text. */
internal fun withWords(lyrics: Lyrics): Lyrics {
    if (!lyrics.synced) return lyrics
    val lines = lyrics.lines.map { l ->
        if (l.spans.isNotEmpty() || '<' !in l.text) l
        else readWords(l.text, l.timeMs!!).let { if (it.text == l.text) l else l.copy(text = it.text, spans = it.spans) }
    }
    return Lyrics(settled(lines))
}

/** [words], written down once for a line sung at several [times], for the one at [time]: they belong to the nearest. */
internal fun wordsAt(words: List<LyricSpan>, times: List<Long>, time: Long): List<LyricSpan> {
    if (words.isEmpty() || times.size < 2) return words
    val first = words.minOf { it.startMs }
    val by = time - times.minBy { kotlin.math.abs(it - first) }
    return if (by == 0L) words else words.map { it.copy(startMs = it.startMs + by, endMs = it.endMs?.plus(by)) }
}
