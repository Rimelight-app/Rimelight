package com.tonihk00.clearplay

import com.tonihk00.clearplay.ui.liquid.TabSnap
import org.junit.Assert.*
import org.junit.Test

class TabSnapTest {
    @Test fun thresholdsAndReversals() = with(TabSnap) {
        assertEquals(2, nearest(1.5f))
        assertEquals(1, withHysteresis(1.62f, 1))
        assertEquals(2, withHysteresis(1.621f, 1))
        assertEquals(2, withHysteresis(1.38f, 2))
        assertEquals(1, withHysteresis(1.379f, 2))
        assertEquals(3, withHysteresis(3.2f, 0))
        assertEquals(0, withHysteresis(-.2f, 3))
        assertEquals(.5f, magnetic(.5f), .00001f)
        assertEquals(.183155f, magnetic(.25f), .00001f)
        assertEquals(.816845f, magnetic(.75f), .00001f)
        assertEquals(-.15f, rubber(-.5f), .00001f)
        assertEquals(-.25f, rubber(-10f), 0f)
        assertEquals(3.25f, rubber(15f), 0f)
        assertEquals(3, projectFling(.6f, 20f))
        assertEquals(0, projectFling(2.4f, -20f))
        assertEquals(2, projectFling(1.35f, 1.1f))
        assertEquals(3f, raw(45f, 360f, true), 0f)
        assertEquals(4f, releaseVelocity(4f, .1f), 0f)
        assertEquals(-4f, releaseVelocity(-4f, -.1f), 0f)
        assertEquals(.18f, stretch(-12f), 0f)
    }

    @Test fun magneticVelocityMatchesTravelOnBothSidesOfEveryBoundary() {
        for (i in 0..300) {
            val raw = i / 100f
            val slope = (TabSnap.magnetic(raw + .001f) - TabSnap.magnetic(raw - .001f)) / .002f
            for (v in listOf(-5f, 0f, 5f)) {
                assertEquals(v * slope, TabSnap.lensVelocity(raw, v), .002f)
            }
        }
    }

    @Test fun dockSpringSettlesTypicalReleasesWithoutVisibleBounce() {
        val spec = com.tonihk00.clearplay.ui.liquid.LiquidTokens.Motion.DockSnap
        val spring = androidx.compose.animation.core.FloatSpringSpec(spec.dampingRatio, spec.stiffness)
        for ((gap, velocity) in listOf(.25f to 0f, .35f to -1f, .4f to -2f, .5f to 0f)) {
            var settled = 0
            for (ms in 0..700) {
                val x = spring.getValueFromNanos(ms * 1_000_000L, gap, 0f, velocity)
                if (kotlin.math.abs(x) > .01f) settled = ms + 1
                assertTrue(x >= -.001f)
            }
            assertTrue("gap=$gap velocity=$velocity settled=$settled", settled in 175..220)
        }
    }

    @Test fun bothEndsShareTheOuterCapCentreEvenWhenPressed() {
        for (bar in listOf(192f, 250f, 360f, 392f, 720f)) for (rtl in listOf(false, true)) {
            for (press in listOf(-.36f, 0f, .5f, 1f, 1.3f)) {
                val a = TabSnap.bounds(bar, 0f, press, rtl)
                val b = TabSnap.bounds(bar, 3f, press, rtl)
                val gap = (62f - a.height) / 2
                assertEquals(gap, minOf(a.x, b.x) - a.width / 2, .001f)
                assertEquals(gap, bar - maxOf(a.x, b.x) - b.width / 2, .001f)
                assertEquals(bar, a.x + b.x, .001f)
                assertTrue(a.width >= a.height)
                assertTrue(gap >= 4f)
            }
        }
    }

    @Test fun transformedCapsuleFitsEvenDuringOvershoot() = with(TabSnap) {
        for (bar in listOf(192f, 250f, 392f, 720f)) for (rtl in listOf(false, true)) {
            for (p in -50..350) for (press in listOf(-.4f, 0f, .5f, 1f, 1.3f)) {
                val lens = bounds(bar, p / 100f, press, rtl)
                assertTrue(lens.height <= 54f)
                assertTrue(lens.x - lens.width / 2 >= 3.999f)
                assertTrue(bar - lens.x - lens.width / 2 >= 3.999f)
                // Both cap centres lie within the outer stadium eroded by lens radius.
                val dx = (31f - minOf(lens.x, bar - lens.x) + (lens.width - lens.height) / 2).coerceAtLeast(0f)
                assertTrue(dx + lens.height / 2 <= 31.001f)
            }
        }
    }

    @Test fun returnDragCannotFlingAwayFromItsEndpointOnStationaryUp() {
        for (interval in 8..32 step 2) for (last in 1..interval) for (delay in 1..40) for (hold in listOf(0, 10, 20, 30)) {
            val tracker = androidx.compose.ui.input.pointer.util.VelocityTracker()
            fun point(t: Int, x: Float) = tracker.addPosition(t.toLong(), androidx.compose.ui.geometry.Offset(x * 257, 0f))
            for (age in (last..100 step interval).reversed()) point(100 - age, .08f + (age - hold).coerceAtLeast(0) * .007f)
            point(100, .08f)
            point(100 + delay, .08f)
            val velocity = tracker.calculateVelocity().x / 257
            assertEquals("interval=$interval last=$last delay=$delay hold=$hold v=$velocity", 0,
                TabSnap.projectFling(.08f, TabSnap.releaseVelocity(velocity, -1f)))
            assertEquals(3, TabSnap.projectFling(2.92f, TabSnap.releaseVelocity(-velocity, 1f)))
        }
    }

    @Test fun releaseCorrectionAfterTheDragLeavesTheDirectionWindow() {
        // The fit still sees the initial stroke when only a 1 px UP correction
        // remains in the last 55 ms. Exercise both physical directions.
        for (sign in listOf(1f, -1f)) {
            val history = TabSnap.RecentMotion()
            val tracker = androidx.compose.ui.input.pointer.util.VelocityTracker()
            fun point(t: Long, x: Float) {
                history.add(t, x)
                tracker.addPosition(t, androidx.compose.ui.geometry.Offset(x, 0f))
            }
            for (age in (1..100 step 8).reversed()) {
                point(100L - age, 148f + sign * (age - 45).coerceAtLeast(0) * .007f * 257)
            }
            point(100L, 148f)
            point(108L, 148f + sign)
            val velocity = TabSnap.releaseVelocity(tracker.calculateVelocity().x, history.delta())
            assertEquals(0f, velocity, 0f)
            assertEquals(0, TabSnap.projectFling(.08f, sign * velocity / 257))
        }
    }

    @Test fun smallCorrectionAfterBrakingDoesNotCountAsAReversal() {
        // A 1 px correction on an otherwise leftward 30 px stroke must not
        // turn a stationary release into a large rightward fling.
        val points = listOf(180f, 170f, 160f, 150f, 151f)
        val history = TabSnap.RecentMotion()
        points.forEachIndexed { i, x -> history.add(i * 10L, x) }
        val direction = history.delta()
        assertEquals(0f, TabSnap.releaseVelocity(4f, direction), 0f)
        for (i in 5..20) history.add(i * 10L, 151f + (i - 4) * 10f)
        assertEquals(4f, TabSnap.releaseVelocity(4f, history.delta()), 0f)
        history.add(300L, 311f)
        assertEquals(0f, history.delta(), 0f)
    }

    @Test fun pressIsUniformAndTravelCannotChangeDimensions() {
        for (bar in listOf(192f, 360f, 720f)) {
            val rest = TabSnap.bounds(bar, 0f, 0f, false)
            for (position in listOf(-1f, 0f, 1.6f, 3f, 4f)) {
                val pressed = TabSnap.bounds(bar, position, 2f, true)
                assertEquals(1.04f, pressed.width / rest.width, .001f)
                assertEquals(1.04f, pressed.height / rest.height, .001f)
            }
        }
    }
}
