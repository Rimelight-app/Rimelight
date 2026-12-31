package com.tonihk00.clearplay.ui.player

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.drawscope.ContentDrawScope
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextRange
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.LyricSpan
import kotlinx.coroutines.channels.Channel
import kotlin.math.max
import kotlin.math.min

/** How the words of the line being sung light up (1.8.2): the desktop's values (0.8.2, design/tokens.ts). */
object WordRules {
    /** A word that is still to come, next to one that was sung. */
    const val UPCOMING = 0.45f
    const val FADE_MS = 150
    /**
     * Between two words nothing is drawn for so long (ms): then the frames begin early, by so many. Measured: the
     * late ones come after these short pauses, hardly ever after a longer one.
     */
    val PAUSE_MS = 30f..100f
    const val EARLY_FRAMES = 3
    val Easing = CubicBezierEasing(0f, 0f, 0.2f, 1f)

    /**
     * How long a word takes to light up, in wall milliseconds, when [gapMs] of playback later the next one begins
     * (or it ends; null: nothing follows): never longer than two thirds of that, so fast words stay apart. Less than
     * two frames of the display isn't a fade: 0, at once. [scale]: the system's animation speed.
     */
    fun fadeMs(gapMs: Long?, speed: Float, scale: Float = 1f, frameMs: Float = 0f): Float {
        val most = FADE_MS * scale
        val fade = if (gapMs == null) most else min(most, gapMs / (if (speed > 0f) speed else 1f) * 0.65f)
        return if (fade <= 0f || fade < 2 * frameMs) 0f else fade
    }
}

/** When the words of one line begin, and how much time each has. */
internal class LineWords(line: LyricLine, nextLineMs: Long?) {
    val spans: List<LyricSpan> = line.spans
    /** A word written a moment before its line (rounded times) begins with it. */
    val starts = LongArray(spans.size) { max(spans[it].startMs, line.timeMs ?: 0) }
    /** Until the next word of the same voice, its own end or the next line, whatever comes first; null: nothing does. */
    val gaps = Array(spans.size) { i ->
        val next = spans.indices.filter { spans[it].voice == spans[i].voice && starts[it] > starts[i] }.minOfOrNull { starts[it] }
        listOfNotNull(next, spans[i].endMs, nextLineMs).filter { it > starts[i] }.minOrNull()?.minus(starts[i])
    }
    /** Every moment something begins in this line, in order. Words after the next line's start never do. */
    private val events = starts.filter { nextLineMs == null || it < nextLineMs }.distinct().sorted().toLongArray()

    fun nextAfter(ms: Long): Long? = events.binarySearch(ms).let { if (it >= 0) it + 1 else -it - 1 }.let { events.getOrNull(it) }
}

/**
 * Which words are lit. Everything follows from the position [at], so a seek, a return or a late wake-up shows the right
 * picture at once and no word lights up twice. Read at draw time only: a word redraws its own line and composes nothing.
 *
 * The line that was just left goes from what it showed to an ordinary line's brightness, in one step with [motion]'s
 * change of emphasis; a third one never waits: it is ordinary at once.
 */
@Stable
internal class LyricWords(
    private val lines: List<LyricLine>, private val motion: LyricMotion,
    /** The lines as they were laid out last. */
    private val layouts: Array<TextLayoutResult?> = arrayOfNulls(lines.size),
) {
    /** False: "Lines", every line lights up as a whole. */
    var on by mutableStateOf(true)
    /** The playback position drawn, in ms. */
    private var at by mutableLongStateOf(0L)
    private val words = arrayOfNulls<LineWords>(lines.size)
    val any = lines.any { it.spans.isNotEmpty() }

    /** 0: a line like any other; lines read only their own, so a new line redraws two of them. */
    private val roles = Array(lines.size) { if (lines[it].spans.isNotEmpty()) mutableIntStateOf(NONE) else null }
    private var sung = -1
    private var left = -1
    /** What the words of [sung] and [left] showed when the line changed. */
    private var sungFrom = FloatArray(0)
    private var leftFrom = FloatArray(0)

    /** Words that began by then are lit, whatever their fade says: playback stood still on them. */
    private var full = Long.MIN_VALUE
    private var speed = 1f
    private var scale = 1f
    private var frameMs = 0f

    /** A word lights up now: frames are needed. */
    var fading = false
        private set
    private val wake = Channel<Unit>(Channel.CONFLATED)
    /** Nothing changes yet, but the next word is about to begin: see [lead]. */
    private var soon = false
    private var beat by mutableIntStateOf(0)
    internal val beats get() = beat
    private var anchored = false
    /** The next word or line: a fade never runs into it by itself. */
    private var until = Long.MAX_VALUE

    private fun of(line: Int): LineWords? {
        val l = lines.getOrNull(line) ?: return null
        if (l.spans.isEmpty()) return null
        return words[line] ?: LineWords(l, lines.subList(line + 1, lines.size).firstOrNull { it.timeMs!! > l.timeMs!! }?.timeMs).also { words[line] = it }
    }

    /** First composition: what was sung is lit. [still]: playback isn't moving. */
    fun start(line: Int, pos: Long, still: Boolean) {
        at = pos
        if (still) full = pos
        sung = line
        roles.getOrNull(line)?.intValue = SUNG
    }

    fun setPace(speed: Float, scale: Float, frameMs: Float) { this.speed = if (speed > 0f) speed else 1f; this.scale = scale; this.frameMs = frameMs }

    /**
     * Playback is at [pos], in [line]. Says when the next word of it begins, null when none does before the next line.
     * [moved]: it went there on purpose (a seek, another correction).
     */
    fun follow(line: Int, pos: Long, nextLineMs: Long?, progressing: Boolean, moved: Boolean): Long? {
        soon = false
        if (moved) full = Long.MIN_VALUE
        // A clock read again after a stop may be a moment behind what was drawn: that puts no word out.
        val now = if (!moved && at - pos in 1..BACK_MS) at else pos
        if (now != at) at = now
        if (!progressing) full = max(full, now)
        val w = if (on) of(line) else null
        val next = w?.nextAfter(pos)
        until = min(w?.nextAfter(now) ?: Long.MAX_VALUE, nextLineMs ?: Long.MAX_VALUE)
        anchored = false
        fading = progressing && w != null && w.unfinished(now)
        if (fading) wake.trySend(Unit)
        return next
    }

    /** Nobody looks, or nothing moves: no more frames. The picture stays. */
    fun rest() { fading = false; soon = false }

    /**
     * How long before the next word, [leftMs] from now, the frames begin to flow again (0: not at all). After a short pause
     * the first ones are late now and then; those then change nothing anybody sees.
     */
    fun lead(leftMs: Long): Long {
        val w = of(sung) ?: return 0
        if (!on || frameMs <= 0f) return 0
        val fades = w.starts.indices.maxOf { i -> if (w.starts[i] in (full + 1)..at) w.fadeOf(i) - (at - w.starts[i]) / speed else 0f }
        val pause = leftMs - max(0f, fades)
        return if (pause in WordRules.PAUSE_MS) min(pause, WordRules.EARLY_FRAMES * frameMs).toLong() else 0
    }
    fun soon() { if (!fading) { soon = true; wake.trySend(Unit) } }

    private fun LineWords.unfinished(now: Long) = starts.indices.any { i -> starts[i] in (full + 1)..now && (now - starts[i]) / speed < fadeOf(i) }
    private fun LineWords.fadeOf(i: Int) = WordRules.fadeMs(gaps[i], speed, scale, frameMs)

    /** Draws the fades, frame by frame, while there are any; the position is asked for once per wake-up, then the frames' own time counts. */
    suspend fun frames(position: () -> Long) {
        for (x in wake) {
            var base = 0L
            var from = 0L
            while (fading || soon) withFrameNanos { t ->
                if (soon) beat++
                if (!fading) return@withFrameNanos
                if (!anchored) {
                    anchored = true
                    base = t
                    from = position().let { if (at - it in 1..BACK_MS) at else it }
                }
                val now = from + ((t - base) / 1_000_000.0 * speed).toLong()
                val line = of(sung)
                // The next word is lit by its own wake-up, never by a clock that may have stopped meanwhile.
                at = max(at, min(now, until - 1))
                fading = line != null && now < until && line.unfinished(now)
            }
        }
    }

    private fun lit(w: LineWords, i: Int): Float {
        val start = w.starts[i]
        val now = at
        if (now < start) return 0f
        val fade = if (start <= full) 0f else w.fadeOf(i)
        val x = if (fade <= 0f) 1f else (now - start) / speed / fade
        return if (x >= 1f) 1f else WordRules.Easing.transform(x)
    }

    /** The brightness of word [i] of [line], of a line at full brightness. */
    fun alphaOf(line: Int, i: Int): Float {
        val w = of(line) ?: return motion.alphaOf(line)
        val t = motion.emphasis
        if (line == sung) {
            val low = if (t >= 1f || i >= sungFrom.size) WordRules.UPCOMING else sungFrom[i] + (WordRules.UPCOMING - sungFrom[i]) * t
            return low + (1f - low) * lit(w, i)
        }
        val ordinary = LyricRules.alpha(line, motion.active)
        return if (line != left || t >= 1f || i >= leftFrom.size) ordinary else leftFrom[i] + (ordinary - leftFrom[i]) * t
    }

    private fun shown(line: Int): FloatArray {
        val w = of(line) ?: return FloatArray(0)
        return if (own(line)) FloatArray(w.spans.size) { alphaOf(line, it) } else motion.alphaOf(line).let { a -> FloatArray(w.spans.size) { a } }
    }

    /** [line]'s words have a brightness of their own now: the line as a whole has none ([draw] does it). */
    fun own(line: Int): Boolean = (roles[line]?.intValue ?: NONE) != NONE && on

    /** Before the active line becomes [to]: takes down what is on screen, so nothing flashes or starts anew. */
    fun leave(to: Int) {
        if (!any) return
        val before = sung
        val older = left
        val incoming = if (to in lines.indices) shown(to) else FloatArray(0)
        val outgoing = if (before in lines.indices) shown(before) else FloatArray(0)
        sung = to
        left = before
        sungFrom = incoming
        leftFrom = outgoing
        if (older != to && older != before && older >= 0) { roles[older]?.intValue = NONE; motion.settleLine(older) }
        roles.getOrNull(before)?.intValue = LEFT
        roles.getOrNull(to)?.intValue = SUNG
    }

    /** The change of brightness is over: the line that was left is one like any other. */
    fun settled() {
        if (left >= 0 && left != sung) roles[left]?.intValue = NONE
        left = -1
    }

    // ---- drawing ----

    private val tiles = HashMap<Int, WordTiles>()
    private val mask = Paint().apply { blendMode = BlendMode.DstIn; isAntiAlias = false }
    private val whole = Paint()
    private var alphas = FloatArray(16)

    /** Where the words of [line] stand; made once per layout, and kept only for lines that show them. */
    fun prepare(line: Int): WordTiles? {
        val layout = layouts.getOrNull(line) ?: return null
        val w = of(line) ?: return null
        tiles[line]?.let { if (it.layout === layout) return it }
        tiles.keys.retainAll { it == sung || it == left || it == line }
        return WordTiles(layout, w.spans).also { tiles[line] = it }
    }

    /**
     * The line's text, drawn once and whole as ever, with the words still to come taken back. (Drawing each word by
     * itself would shape and place letters anew: they moved a hair, and joined ones had seams.)
     */
    fun ContentDrawScope.draw(line: Int) {
        @Suppress("UNUSED_VARIABLE") val b = if (line == sung) beat else 0
        val t = prepare(line) ?: return drawContent()
        var plain = true
        val n = lines[line].spans.size
        if (alphas.size < n) alphas = FloatArray(n)
        for (i in 0 until n) alphas[i] = alphaOf(line, i).also { if (it < 0.999f) plain = false }
        if (plain) return drawContent()
        val canvas = drawContext.canvas
        canvas.saveLayer(Rect(-t.pad, -t.pad, size.width + t.pad, size.height + t.pad), whole)
        drawContent()
        for (k in t.words.indices) {
            val a = alphas[t.words[k]]
            if (a >= 0.999f) continue
            mask.color = Color.Black.copy(alpha = a)
            canvas.drawRect(t.rects[k], mask)
        }
        canvas.restore()
    }

    private companion object {
        const val NONE = 0
        const val SUNG = 1
        const val LEFT = 2
        const val BACK_MS = 250L
    }
}

/**
 * The area of a laid out line, divided among its words without gaps or overlaps: [rects] with the word ([words]) each
 * belongs to. Two words meet in the middle of the space between them, so what hangs over a letter's own box (an
 * italic, an accent) keeps its word's brightness; the outer ones reach [pad] beyond the text. In the order in which
 * they stand on screen, whatever direction each word runs in.
 */
internal class WordTiles(val layout: TextLayoutResult, spans: List<LyricSpan>) {
    val rects: List<Rect>
    val words: IntArray
    val pad: Float

    init {
        val text = layout.layoutInput.text.text
        val owner = IntArray(text.length) { -1 }
        for ((k, s) in spans.withIndex()) for (i in s.from until min(s.to, text.length)) owner[i] = k
        // Every letter belongs to a word, also in a file that leaves some out.
        for (i in owner.indices) if (owner[i] < 0 && !text[i].isWhitespace()) owner[i] = if (i > 0 && owner[i - 1] >= 0) owner[i - 1] else 0
        val box = FloatArray(4 * text.length)
        if (text.isNotEmpty()) layout.multiParagraph.fillBoundingBoxes(TextRange(0, text.length), box, 0)
        pad = if (layout.lineCount > 0) layout.getLineBottom(0) - layout.getLineTop(0) else 0f
        val out = ArrayList<Rect>()
        val of = ArrayList<Int>()
        class Run(val word: Int, val left: Float, var right: Float)
        for (row in 0 until layout.lineCount) {
            val runs = ArrayList<Run>()
            val letters = (layout.getLineStart(row) until layout.getLineEnd(row)).filter { owner[it] >= 0 && box[4 * it + 2] > box[4 * it] }.sortedBy { box[4 * it] }
            for (i in letters) {
                val last = runs.lastOrNull()
                if (last != null && last.word == owner[i]) last.right = max(last.right, box[4 * i + 2]) else runs += Run(owner[i], box[4 * i], box[4 * i + 2])
            }
            val top = if (row == 0) -pad else layout.getLineTop(row)
            val bottom = if (row == layout.lineCount - 1) layout.size.height + pad else layout.getLineBottom(row)
            var from = -pad
            for ((k, run) in runs.withIndex()) {
                val to = runs.getOrNull(k + 1)?.let { (run.right + it.left) / 2 } ?: (layout.size.width + pad)
                out += Rect(from, top, to, bottom)
                of += run.word
                from = to
            }
        }
        rects = out
        words = of.toIntArray()
    }
}
