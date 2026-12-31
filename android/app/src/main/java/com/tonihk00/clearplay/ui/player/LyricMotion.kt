package com.tonihk00.clearplay.ui.player

import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import com.tonihk00.clearplay.data.api.LyricCue
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.player.PlaybackTiming
import com.tonihk00.clearplay.ui.theme.Cp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** How long the column travels and the lines change size and brightness, in wall milliseconds. */
data class LyricMove(val travelMs: Int, val emphasisMs: Int)

/** The timing rules of synced lyrics: the desktop's (0.7.3, smooth-lyrics.tsx and lrc.ts). */
object LyricRules {
    const val INACTIVE_SCALE = 0.84f
    /** After the finger lifts, the column stays where it was put for this long. */
    const val BROWSE_MS = 2_500L
    const val RETURN_MS = 320

    /** Travel for a line whose next one starts [gapMs] of playback later (null: it is the last). */
    fun travelMs(gapMs: Long?, speed: Float): Int {
        if (gapMs == null) return 420
        val gap = gapMs / (if (speed > 0f) speed else 1f)
        return if (gap < 120f) 0 else min(680, (gap * 0.65f).roundToInt())
    }

    /**
     * From line [from] to [to]. Only the step to the next timestamp glides (its whole group: crossing
     * lines that share one is still a step); the first line, a step back, skipped lines and a seek
     * ([jumped], also to the very next line) go there at once.
     */
    fun move(lines: List<LyricLine>, from: Int, to: LyricCue, speed: Float, jumped: Boolean): LyricMove {
        val at = lines.getOrNull(to.index)?.timeMs
        val step = !jumped && from >= 0 && to.index > from && lines[from + 1].timeMs == at
        if (!step || at == null) return LyricMove(0, 120)
        val travel = travelMs(to.nextMs?.minus(at), speed)
        return LyricMove(travel, min(320, travel))
    }

    /** Wall time until playback reaches [nextMs]. */
    fun waitMs(positionMs: Long, nextMs: Long, speed: Float): Long = ceil((nextMs - positionMs) / speed.toDouble()).toLong()

    fun scale(line: Int, active: Int) = if (line == active) 1f else INACTIVE_SCALE

    fun alpha(line: Int, active: Int): Float = when {
        line == active -> 1f
        else -> max(0.18f, 0.42f - 0.05f * (if (active < 0) line + 1 else abs(line - active)))
    }
}

/**
 * Follows playback through the lines and tells [onCue] at every change of line, at [position]'s own
 * time: one wait until the next line starts, then the position is read again. Runs until cancelled,
 * or returns when nothing more can change by itself (paused, buffering, after the last line and its
 * last word); the caller starts it again on each new [timing].
 *
 * [warmUp] says how long before the next line [onWarm] is told, once per line (0: not at all; the frames that
 * wake the screen up before a glide). [words] is given every position that is read, and says when the next
 * word of that line begins (null: none before the next line): it is woken for that too, and such a
 * wake-up touches neither the line nor its warm-up. [soon]: how long before that word, which is so many milliseconds
 * away, [onSoon] is told (0: not at all).
 */
internal suspend fun followLyrics(
    timing: PlaybackTiming,
    position: () -> Long,
    cueAt: (Long) -> LyricCue,
    onCue: (LyricCue) -> Unit,
    warmUp: (LyricCue) -> Long = { 0L },
    onWarm: () -> Unit = {},
    words: (LyricCue, Long) -> Long? = { _, _ -> null },
    soon: (Long) -> Long = { 0L },
    onSoon: () -> Unit = {},
) {
    var stalled = 0
    var line: LyricCue? = null
    var forWord = false
    var warmed = false
    while (true) {
        val pos = position()
        val cue = cueAt(pos)
        if (!forWord || cue != line) {
            line = cue
            warmed = false
            onCue(cue)
        }
        val word = words(cue, pos)?.takeIf { cue.nextMs == null || it < cue.nextMs }
        val next = word ?: cue.nextMs ?: return
        if (!timing.progressing || timing.speed <= 0f) return
        forWord = word != null
        var wait = LyricRules.waitMs(pos, next, timing.speed).coerceAtLeast(1)
        // Playback said it runs but stands still: look again less and less often (at most once a second).
        if (stalled > 0) wait = max(wait, min(1_000L, 4L shl min(stalled, 8)))
        var left = wait
        val early = if (warmed || cue.nextMs == null) 0L else warmUp(cue)
        if (early > 0) {
            val cold = (if (forWord) LyricRules.waitMs(pos, cue.nextMs!!, timing.speed) else wait) - early
            if (cold < wait) {
                if (cold > 0) { delay(cold); left -= cold }
                warmed = true
                onWarm()
            }
        }
        val lead = if (forWord && stalled == 0) soon(left) else 0L
        if (lead in 1..<left) { delay(left - lead); left = lead; onSoon() }
        delay(left)
        val moved = position() - pos
        stalled = if (moved * 2 < wait * timing.speed && moved < next - pos) stalled + 1 else 0
    }
}

/**
 * What synced lyrics draw: the active line, how far the column is from its place, and each line's
 * size and brightness. All of it is read at draw time only. The column's offset is
 * "the active line at the anchor" plus [shift] pixels, so new measurements (another font size, a
 * rotation) never leave it in a wrong place, and one value covers the glide and the finger.
 */
@Stable
internal class LyricMotion(count: Int, private val scope: CoroutineScope) {
    /** Line tops and heights in the column, filled in at placement; [geometry] counts the changes. */
    val tops = FloatArray(count)
    val heights = FloatArray(count)
    var geometry by mutableIntStateOf(0)

    var active by mutableIntStateOf(-1)
        private set
    var shift by mutableFloatStateOf(0f)
        private set
    /** The lines drawn now (they start their change from what they show). */
    var visible: () -> IntRange = { tops.indices }

    /** How far the lines are from what they showed (0) to what they become (1), eased. */
    var emphasis by mutableFloatStateOf(1f)
        private set
    /** Told before the active line changes, and when the change of size and brightness is over (the words' own brightness). */
    var onLeave: (to: Int) -> Unit = {}
    var onSettled: () -> Unit = {}
    private val fromScale = FloatArray(count)
    private val fromAlpha = FloatArray(count)
    private var fromRange = IntRange.EMPTY
    private var before = -1
    private var travel: Job? = null
    private var change: Job? = null
    private var held = false

    /** Centre of [line], or of the first line before any is sung. */
    private fun centre(line: Int): Float {
        if (tops.isEmpty()) return 0f
        val i = line.coerceIn(0, tops.size - 1)
        return tops[i] + heights[i] / 2f
    }

    fun offset(anchor: Float) = anchor - centre(active) + shift

    fun scaleOf(line: Int): Float = blend(if (line in fromRange) fromScale[line] else LyricRules.scale(line, before), LyricRules.scale(line, active))
    fun alphaOf(line: Int): Float = blend(if (line in fromRange) fromAlpha[line] else LyricRules.alpha(line, before), LyricRules.alpha(line, active))

    private fun blend(from: Float, to: Float): Float {
        val t = emphasis
        return if (t >= 1f) to else from + (to - from) * t
    }

    /** [line] is as it will be at the end of the change, now. */
    fun settleLine(line: Int) { fromAlpha[line] = LyricRules.alpha(line, active) }

    /** First composition: the line is simply there. */
    fun start(index: Int) { active = index; before = index }

    fun to(index: Int, move: LyricMove, jumped: Boolean) {
        if (index != active) {
            // Everything starts from what is on screen now, also in the middle of a change.
            onLeave(index)
            val drawn = visible()
            for (i in drawn) { fromScale[i] = scaleOf(i); fromAlpha[i] = alphaOf(i) }
            val moved = centre(index) - centre(active)
            // A change caught half-way hands its lines off screen over from where they were heading.
            before = active
            fromRange = drawn
            active = index
            shift += moved
            change?.cancel()
            // Set here, not in the job: no frame may show the new lines finished before they start.
            emphasis = if (move.emphasisMs > 0) 0f else 1f
            if (move.emphasisMs > 0) change = scope.launch {
                animate(0f, 1f, animationSpec = tween(move.emphasisMs, easing = Cp.EaseOutSoft)) { v, _ -> emphasis = v }
                onSettled()
            } else onSettled()
        } else if (!jumped) return
        // Never against the finger: it keeps the column, only the bright line changes.
        if (held) return
        settle(move.travelMs)
    }

    private fun settle(ms: Int) {
        travel?.cancel()
        if (ms <= 0) { shift = 0f; return }
        travel = scope.launch {
            animate(shift, 0f, animationSpec = tween(ms, easing = Cp.EaseOutSoft)) { v, _ -> shift = v }
        }
    }

    fun grab() {
        travel?.cancel()
        held = true
    }

    fun drag(px: Float) { shift += px }

    /** The finger lifted: the next line, or [LyricRules.BROWSE_MS], takes the column back. */
    fun release(returnMs: Int) {
        held = false
        travel?.cancel()
        travel = scope.launch {
            delay(LyricRules.BROWSE_MS)
            animate(shift, 0f, animationSpec = tween(returnMs, easing = Cp.EaseOutSoft)) { v, _ -> shift = v }
        }
    }

    fun stop() { travel?.cancel(); change?.cancel() }
}
