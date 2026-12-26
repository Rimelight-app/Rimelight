package com.tonihk00.clearplay.ui.shell

import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.tween
import com.tonihk00.clearplay.ui.BackMotion
import com.tonihk00.clearplay.ui.GestureMotion
import kotlin.math.roundToInt

/**
 * The one movement between a grid and an album page whose cover travels ([CoverTravel]). The page's fade, the cover's place and its corners are
 * separate animations of NavHost's transition, which begin a frame or more apart; each asks this where it is, so they
 * begin together, move together and arrive together.
 *
 * It begins once the cover is ready ([ready]: its place is known in both pages) and not with the tap. The frame that
 * composes a page is by far the slowest, and NavHost's clock runs through it: the first frame anybody saw was in the
 * middle of the way. What that frame took is left out and the rest of the time is used for the whole way. If the cover
 * isn't ready within [PATIENCE] frames, the pages go on without it.
 *
 * Under a finger it follows it, and eases the rest of the way when the finger lifts ([GestureMotion]): on from about
 * the finger's own speed ([LetGo]). The arrow's curve starts more than ten times as fast; after a finger that was a leap.
 * Pure arithmetic, so it is unit-tested on its own.
 */
class CoverCourse(private val fingerDown: () -> Boolean = { false }, private val ms: Int = BackMotion.MS) {
    private var dragged = false
    private val motion = GestureMotion(ms.toLong(), ms.toLong(), Easing { (if (dragged) LetGo else BackMotion.Easing).transform(it) })
    /** NavHost's fraction: when somebody last asked, in the last new frame, and where the movement began. */
    private var now = 0f
    private var frame = 0f
    private var start: Float? = null
    private var ready = false
    private var waited = 0

    /**
     * The cover's place is known. The movement begins in the next frame: Compose makes the cover's animation anew
     * there (its transition only counts as running from then on), and nothing may have moved before that. Unless it is
     * [running] already: then it moves in the next frame.
     */
    fun ready(running: Boolean = false) {
        ready = true
        if (running && start == null) start = now
    }

    /** How far the movement is (0 to 1) at NavHost's [fraction] of the time. */
    fun at(fraction: Float): Float {
        // (An animation also asks a millisecond back, for its velocity: that is no new frame.)
        if (start == null && fraction > frame + SAME) {
            if (ready) start = fraction else if (++waited > PATIENCE) start = frame
            frame = fraction
        }
        now = fraction
        val from = start ?: return 0f
        if (from >= 1f) return 1f
        val way = ((fraction - from) / (1f - from)).coerceIn(0f, 1f)
        val down = fingerDown()
        if (down && way > 0f) dragged = true
        return motion.visual(way, down)
    }

    /** For what moves from NavHost's first frame on. */
    fun <T> spec(): FiniteAnimationSpec<T> = tween(ms, easing = Easing(::at))

    /** For what joins in now (the cover, once measured): from where it is to its end, there together with the rest. */
    fun <T> join(): FiniteAnimationSpec<T> {
        val from = now
        val gone = at(from)
        return tween((ms * (1f - from)).roundToInt().coerceAtLeast(1), easing = Easing { f ->
            val v = at(from + f * (1f - from))
            if (gone >= 1f) 1f else ((v - gone) / (1f - gone)).coerceIn(0f, 1f)
        })
    }

    companion object {
        /** Frames the pages wait for the cover. */
        const val PATIENCE = 2
        private const val SAME = 0.001f
        private val LetGo = CubicBezierEasing(0.33f, 0.5f, 0.4f, 1f)
    }
}
