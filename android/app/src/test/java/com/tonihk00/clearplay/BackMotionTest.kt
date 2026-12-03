package com.tonihk00.clearplay

import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.VectorConverter
import com.tonihk00.clearplay.ui.BackMotion
import com.tonihk00.clearplay.ui.GestureMotion
import com.tonihk00.clearplay.ui.gestureSpec
import com.tonihk00.clearplay.ui.theme.Cp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 1.6.3 §5: the back gesture finishes like the back arrow. NavHost plays a released swipe's
 * remaining fraction linearly (ms since release = Δfraction × total) and a cancelled one over
 * fraction × total with FastOutSlowIn; [GestureMotion] maps both onto BackMotion's easing and time.
 */
class BackMotionTest {
    private val total = BackMotion.GESTURE_TRANSITION_MS.toFloat()

    /** NavHost's fraction [ms] after a release at [p] (commit). */
    private fun commitFraction(p: Float, ms: Float) = (p + ms / total).coerceAtMost(1f)

    /** NavHost's fraction [ms] after a release at [p] (cancel). */
    private fun cancelFraction(p: Float, ms: Float) = p * (1f - FastOutSlowInEasing.transform((ms / (p * total)).coerceIn(0f, 1f)))

    @Test fun oneSharedTimingForArrowAndGesture() {
        assertEquals("the arrow's slide: the app's page timing", Cp.ScreenMs, BackMotion.MS)
        assertEquals(Cp.EaseOutSoft, BackMotion.Easing)
        assertEquals("the swipe's transition is as long as the arrow's", BackMotion.MS, BackMotion.GESTURE_TRANSITION_MS)
        // GestureMotion's defaults are BackMotion's: released at 0.2, done 0.8 × MS later.
        val m = GestureMotion()
        m.visual(0.2f, down = true)
        assertEquals(1f, m.visual(commitFraction(0.2f, 0.8f * BackMotion.MS), down = false), 1e-4f)
        val spec = gestureSpec<Float> { false }.vectorize(Float.VectorConverter)
        val one = AnimationVector1D(1f); val zero = AnimationVector1D(0f)
        assertEquals(BackMotion.GESTURE_TRANSITION_MS * 1_000_000L, spec.getDurationNanos(zero, one, zero))
    }

    @Test fun theDragFollowsTheFingerAsBefore() {
        val m = GestureMotion()
        for (f in listOf(0f, 0.05f, 0.2f, 0.37f, 0.6f, 0.2f, 0.1f)) assertEquals(f, m.visual(f, down = true), 0f)
        assertEquals(GestureMotion.Phase.Drag, m.phase)
    }

    @Test fun afterReleaseTheRestEasesOutLikeTheArrow() {
        for (p in listOf(0f, 0.1f, 0.25f, 0.5f, 0.8f, 0.95f)) {
            val m = GestureMotion()
            m.visual(p, down = true)
            assertEquals("no jump at the release ($p)", p, m.visual(p, down = false), 1e-5f)
            val window = (1 - p) * total          // what NavHost has left
            assertTrue("never longer than the arrow", window <= BackMotion.MS)
            var last = p
            var ms = 5f
            while (ms <= window) {
                val x = m.visual(commitFraction(p, ms), down = false)
                assertTrue("moves forward only", x >= last - 1e-6f)
                last = x; ms += 5f
            }
            assertEquals("done when NavHost is (p=$p)", 1f, m.visual(commitFraction(p, window), down = false), 1e-4f)
            assertEquals(GestureMotion.Phase.Commit, m.phase)
            // The arrow's curve over the time left: most of the way in its first third, unlike linear.
            val m2 = GestureMotion(); m2.visual(p, down = true)
            val third = m2.visual(commitFraction(p, window / 3f), down = false)
            assertEquals(p + (1 - p) * BackMotion.Easing.transform(1f / 3f), third, 2e-3f)
            assertTrue("eased, not linear (p=$p)", third >= p + (1 - p) / 3f + 0.25f * (1 - p) - 1e-3f)
        }
    }

    @Test fun theArrowsPageTransitionUsesTheSameConstant() {
        // AppRoot's popExit/popEnter use tween(BackMotion.MS, BackMotion.Easing): the arrow's slide.
        val arrow = BackMotion.spec<Float>().vectorize(Float.VectorConverter)
        val zero = AnimationVector1D(0f); val one = AnimationVector1D(1f)
        assertEquals(BackMotion.MS * 1_000_000L, arrow.getDurationNanos(zero, one, zero))
        assertEquals(BackMotion.Easing.transform(0.4f), arrow.getValueFromNanos(BackMotion.MS * 400_000L, zero, one, zero).value, 1e-3f)
    }

    @Test fun aCancelledSwipeReturnsWithTheSameTiming() {
        for (p in listOf(0.1f, 0.3f, 0.5f, 0.8f)) {
            val m = GestureMotion(); m.visual(p, down = true)
            val t = minOf(BackMotion.MS.toFloat(), p * total)
            var last = p
            var ms = 5f
            while (ms <= t) {
                val f = cancelFraction(p, ms)
                val x = m.visual(f, down = false)
                assertTrue("moves back only", x <= last + 1e-4f)
                // Until NavHost has moved DECIDE away from the release point the page simply follows it.
                if (m.phase == GestureMotion.Phase.Drag) assertEquals(f, x, 0f)
                else assertEquals("eased back (p=$p, $ms ms)", p * (1 - BackMotion.Easing.transform(ms / t)), x, 2e-3f)
                last = x; ms += 5f
            }
            assertEquals(GestureMotion.Phase.Cancel, m.phase)
            assertEquals(0f, m.visual(0f, down = false), 1e-5f)
        }
    }

    @Test fun aVelocitySampleJustBeforeTheReleasePointIsNotACancel() {
        val m = GestureMotion()
        m.visual(0.3f, down = true)
        m.visual(0.3f - 1f / total, down = false)   // 1 ms back: Compose's velocity sample
        assertEquals(GestureMotion.Phase.Drag, m.phase)
        m.visual(commitFraction(0.3f, 16f), down = false)
        assertEquals(GestureMotion.Phase.Commit, m.phase)
    }

    @Test fun aNewSwipeStartsOver() {
        val m = GestureMotion()
        m.visual(0.3f, down = true); m.visual(0.5f, down = false)
        assertEquals(GestureMotion.Phase.Commit, m.phase)
        assertEquals(0.1f, m.visual(0.1f, down = true), 0f)
        assertEquals(GestureMotion.Phase.Drag, m.phase)
    }

    @Test fun easingInverse() {
        for (y in listOf(0f, 0.1f, 0.5f, 0.9f, 1f)) {
            assertEquals(y, FastOutSlowInEasing.transform(GestureMotion.inverse(FastOutSlowInEasing, y)), 1e-4f)
            assertEquals(y, GestureMotion.inverse(LinearEasing, y), 1e-4f)
        }
    }

    @Test fun theSpecMapsValuesAndVelocities() {
        var down = true
        val spec = gestureSpec<Float> { down }.vectorize(Float.VectorConverter)
        val from = AnimationVector1D(0f); val to = AnimationVector1D(1000f); val v0 = AnimationVector1D(0f)
        val ns = BackMotion.GESTURE_TRANSITION_MS * 1_000_000L
        assertEquals(ns, spec.getDurationNanos(from, to, v0))
        assertEquals("drag: linear", 250f, spec.getValueFromNanos(ns / 4, from, to, v0).value, 0.01f)
        down = false
        val r = ns / 4
        assertEquals(250f, spec.getValueFromNanos(r, from, to, v0).value, 0.01f)
        val window = ns - r
        val after = spec.getValueFromNanos(r + window / 3, from, to, v0).value
        assertEquals(250f + 750f * BackMotion.Easing.transform(1f / 3f), after, 1f)
        assertEquals(1000f, spec.getValueFromNanos(ns, from, to, v0).value, 0.1f)
        assertTrue("velocity is finite and forward", spec.getVelocityFromNanos(r + 20_000_000L, from, to, v0).value > 0f)
    }
}
