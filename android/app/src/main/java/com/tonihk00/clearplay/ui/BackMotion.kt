package com.tonihk00.clearplay.ui

import androidx.compose.animation.core.Easing
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.tween
import com.tonihk00.clearplay.ui.theme.Cp

/**
 * One timing for every Back in the app: the back arrow (a page slides off), closing the full
 * player or a sheet, and the back gesture once the finger lifts. The drag itself follows the
 * finger and has no timing.
 */
object BackMotion {
    /** How long going back takes: the arrow's whole slide, and the longest the gesture's finish after release takes. */
    const val MS = Cp.ScreenMs
    val Easing: Easing = Cp.EaseOutSoft

    fun <T> spec(reduce: Boolean = false): FiniteAnimationSpec<T> = tween(if (reduce) 0 else MS, easing = Easing)

    /**
     * The length NavHost's back-swipe transition is given ([gestureSpec]): the arrow's. A swipe
     * released at p finishes in (1 - p) × [MS] on the arrow's curve: what the arrow takes for the
     * distance left, never longer, and nothing keeps running after the page is gone (a longer
     * transition kept the revealed page unsettled while it ran on invisibly).
     */
    const val GESTURE_TRANSITION_MS = MS
}

/**
 * NavHost's back swipe (its predictivePop transitions). NavHost seeks the transition while the
 * finger moves and, once it lifts, runs the rest itself: Navigation Compose 2.10.2 calls
 * SeekableTransitionState.animateTo without a spec (NavHost.kt), which plays the remaining
 * fraction linearly in time, and a cancelled swipe returns over fraction × duration with
 * FastOutSlowIn (NavHost.kt). This tween keeps the drag as it was (the page follows the finger
 * linearly) and, after the finger lifts, its easing ([GestureMotion]) maps NavHost's progress so
 * that the page eases the rest of the way with [BackMotion.Easing] (front-loaded like the arrow,
 * instead of linear) in the time NavHost has left, at most [BackMotion.MS], forward on commit and
 * back on cancel. [fingerDown]: the
 * back gesture is under way (the dispatcher's transition state is InProgress).
 */
fun <T> gestureSpec(fingerDown: () -> Boolean): FiniteAnimationSpec<T> =
    tween(BackMotion.GESTURE_TRANSITION_MS, easing = GestureEasing(fingerDown))

/** [gestureSpec]'s easing: NavHost's linear fraction in, the page's position out. */
class GestureEasing(private val fingerDown: () -> Boolean, val motion: GestureMotion = GestureMotion()) : Easing {
    override fun transform(fraction: Float): Float = motion.visual(fraction, fingerDown())
}

/**
 * Where the page is (0 = not moved, 1 = gone) for NavHost's transition fraction, as a back swipe
 * goes: [visual] while the finger is down follows the fraction; after release it eases from the
 * release point to 1 (commit) or 0 (cancel). Pure arithmetic, so it is unit-tested on its own.
 */
class GestureMotion(
    private val total: Long = BackMotion.GESTURE_TRANSITION_MS.toLong(),
    private val finish: Long = BackMotion.MS.toLong(),
    private val easing: Easing = BackMotion.Easing,
) {
    enum class Phase { Drag, Commit, Cancel }

    var phase = Phase.Drag
        private set
    /** The fraction when the finger lifted. */
    var released = 0f
        private set

    /** The page's position for NavHost's [fraction]; [down] true while the finger is on the screen. */
    fun visual(fraction: Float, down: Boolean): Float {
        if (down) {
            phase = Phase.Drag
            released = fraction
            return fraction
        }
        if (phase == Phase.Drag) {
            // Decided once NavHost has clearly moved on from the release point (a velocity sample
            // a millisecond back must not count as a cancel).
            phase = when {
                fraction > released + DECIDE -> Phase.Commit
                fraction < released - DECIDE -> Phase.Cancel
                else -> return fraction
            }
        }
        return peek(fraction)
    }

    /** [visual] without changing the phase (for velocities). */
    fun peek(fraction: Float): Float = when (phase) {
        Phase.Drag -> fraction
        Phase.Commit -> {
            val p = released
            if (p >= 1f) 1f else {
                // NavHost plays the rest linearly: ms since release = (fraction - p) × total.
                val since = (fraction - p) * total
                val window = (1f - p) * total
                val t = minOf(finish.toFloat(), window)
                p + (1f - p) * easing.transform((since / t).coerceIn(0f, 1f))
            }
        }
        Phase.Cancel -> {
            val p = released
            if (p <= 0f) 0f else {
                // NavHost returns over p × total with FastOutSlowIn: fraction = p × (1 - FOSI(s)).
                val s = inverse(NAV_CANCEL_EASING, (1f - fraction / p).coerceIn(0f, 1f))
                val since = s * p * total
                val t = minOf(finish.toFloat(), p * total)
                p * (1f - easing.transform((since / t).coerceIn(0f, 1f)))
            }
        }
    }

    companion object {
        /** How far (as a fraction) NavHost must have moved from the release point to tell commit from cancel. */
        const val DECIDE = 0.01f

        /** x with easing(x) = y (an easing curve rises monotonically from 0 to 1). */
        fun inverse(easing: Easing, y: Float): Float {
            if (y <= 0f) return 0f
            if (y >= 1f) return 1f
            var lo = 0f
            var hi = 1f
            repeat(24) {
                val mid = (lo + hi) / 2f
                if (easing.transform(mid) < y) lo = mid else hi = mid
            }
            return (lo + hi) / 2f
        }

        /** NavHost's cancel easing (Compose's tween() default). */
        val NAV_CANCEL_EASING: Easing = FastOutSlowInEasing
    }
}
