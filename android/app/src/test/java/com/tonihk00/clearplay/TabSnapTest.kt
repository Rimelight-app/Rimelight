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
        assertEquals(-.11f, lean(.5f, 1), .00001f)
        assertEquals(-.15f, rubber(-.5f), .00001f)
        assertEquals(-.25f, rubber(-10f), 0f)
        assertEquals(3.25f, rubber(15f), 0f)
        assertEquals(3, projectFling(.6f, 20f))
        assertEquals(0, projectFling(2.4f, -20f))
        assertEquals(2, projectFling(1.35f, 1.1f))
        assertEquals(3f, raw(45f, 360f, true), 0f)
        assertEquals(.18f, stretch(-12f), 0f)
    }

    @Test fun transformedCapsuleFitsEvenDuringOvershoot() = with(TabSnap) {
        for (bar in listOf(192f, 250f, 392f, 720f)) for (rtl in listOf(false, true)) {
            for (p in -50..350) for (press in listOf(-.4f, 0f, .5f, 1f, 1.3f)) {
                for (s in listOf(-.02f, .09f, .18f, .24f)) {
                    val lens = bounds(bar, p / 100f, press, s, rtl)
                    assertTrue(lens.height <= 54f)
                    assertTrue(lens.x - lens.width / 2 >= 3.999f)
                    assertTrue(bar - lens.x - lens.width / 2 >= 3.999f)
                    // Both cap centres lie within the outer stadium eroded by lens radius.
                    val dx = (31f - minOf(lens.x, bar - lens.x) + (lens.width - lens.height) / 2).coerceAtLeast(0f)
                    assertTrue(dx + lens.height / 2 <= 31.001f)
                }
            }
        }
    }
}
