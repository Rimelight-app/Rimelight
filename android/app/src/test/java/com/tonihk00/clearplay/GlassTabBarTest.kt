package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.liquid.*
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class GlassTabBarTest {
    @get:Rule val rule = createComposeRule()
    private val navigation = mutableListOf<Int>()
    private val ticks = mutableListOf<HapticFeedbackType>()
    private var selected by mutableIntStateOf(0)
    private var compositions = 0

    private fun show(rtl: Boolean = false, reduce: Boolean = false) {
        val feedback = object : HapticFeedback {
            override fun performHapticFeedback(hapticFeedbackType: HapticFeedbackType) {
                ticks.add(hapticFeedbackType)
            }
        }
        rule.setContent {
            ClearPlayTheme(reduceMotion = reduce) {
                CompositionLocalProvider(
                    LocalLiquidMode provides LiquidMode.Frosted,
                    LocalHapticFeedback provides feedback,
                    LocalLayoutDirection provides if (rtl) LayoutDirection.Rtl else LayoutDirection.Ltr,
                ) {
                    Box(Modifier.width(360.dp).testTag("tabs")) {
                        GlassTabBar(selected, null, { selected = it; navigation.add(it) }) {
                            SideEffect { compositions++ }
                            Text("Tab $it")
                        }
                    }
                }
            }
        }
        rule.waitForIdle()
    }

    /**
     * End at rest: a spring still running when the rule disposes left later compose tests in the
     * same JVM unable to see state written from the test thread (V164LiveCoverUiTest timed out).
     */
    private fun settle() {
        rule.mainClock.autoAdvance = true
        rule.mainClock.advanceTimeBy(2_000)
        rule.waitForIdle()
    }

    private fun touch(block: TouchInjectionScope.() -> Unit) =
        rule.onNodeWithTag("tabs").performTouchInput(block)

    @Test fun semanticsAndRapidTaps() {
        show()
        val tabs = SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab)
        rule.onAllNodes(tabs).assertCountEquals(4)
        rule.onNodeWithText("Tab 0").assertIsSelected().assertHeightIsAtLeast(48.dp)
        rule.onNodeWithText("Tab 1").performClick().assertIsSelected()
        rule.mainClock.autoAdvance = false
        touch { click(Offset(width * .625f, centerY)) }
        touch { click(Offset(width * .875f, centerY)) }
        touch { click(Offset(width * .875f, centerY)) }
        assertEquals(listOf(1, 2, 3, 3), navigation)
        rule.mainClock.advanceTimeBy(1200)
        rule.onNodeWithText("Tab 3").assertIsSelected()
        assertTrue(ticks.isEmpty())
    }

    @Test fun previewTicksOncePerCrossingAndOnlyCommitsOnRelease() {
        show()
        val initial = compositions
        touch { down(Offset(width / 8f, centerY)) }
        for (i in 1..30) {
            touch { moveTo(Offset(width * (.125f + .025f * i), centerY), 100) }
        }
        assertTrue(navigation.isEmpty())
        assertEquals(3, ticks.size)
        assertEquals(initial, compositions)
        rule.onNodeWithText("Tab 0").assertIsSelected()
        touch { up() }
        assertEquals(listOf(3), navigation)
        rule.onNodeWithText("Tab 3").assertIsSelected()
    }

    @Test fun rtlCancellationReversalAndReducedMotion() {
        show(rtl = true, reduce = true)
        touch {
            down(Offset(width * .875f, centerY))
            moveTo(Offset(width * .625f, centerY))
            moveTo(Offset(width * .875f, centerY))
            cancel()
        }
        assertTrue(navigation.isEmpty())
        assertEquals(2, ticks.size)
        touch { click(Offset(width * .125f, centerY)) }
        assertEquals(listOf(3), navigation)
        rule.runOnIdle { selected = 2 }
        rule.onNodeWithText("Tab 2").assertIsSelected()
        assertEquals(1, navigation.size)
    }

    @Test fun crossingSnapThresholdDoesNotKickTheLensBackwards() {
        lateinit var state: TabBarState
        rule.mainClock.autoAdvance = false
        rule.setContent {
            val scope = rememberCoroutineScope()
            state = remember { TabBarState(1, scope, false) }
        }
        var crossings = 0
        fun preview(raw: Float): Float = rule.runOnUiThread {
            state.preview(raw) { crossings++ }
            state.lens(360f, rtl = false).x
        }
        rule.runOnUiThread { state.down(Offset.Zero) }
        rule.mainClock.advanceTimeBy(500)
        val before = preview(1.619f)
        val after = preview(1.621f)
        assertTrue("rightward snap $before -> $after", after in before..(before + 1f))
        rule.mainClock.advanceTimeBy(600)
        assertEquals(90f * (.5f + TabSnap.magnetic(1.621f)), preview(1.621f), .1f)
        val returning = preview(1.381f)
        val reversed = preview(1.379f)
        assertTrue("leftward snap $returning -> $reversed", reversed in (returning - 1f)..returning)
        assertEquals(2, crossings)
        rule.runOnUiThread { state.release(1, 0f, pulse = false) }
        rule.mainClock.advanceTimeBy(900)
        rule.runOnUiThread { assertEquals(135f, state.lens(360f, false).x, .1f) }
    }

    @Test fun lensFollowsFingerImmediatelyAcrossSlowFastAndReversingDrags() {
        lateinit var state: TabBarState
        rule.mainClock.autoAdvance = false
        rule.setContent {
            val scope = rememberCoroutineScope()
            state = remember { TabBarState(1, scope, false) }
        }
        rule.runOnUiThread {
            state.down(Offset.Zero)
            var previous = 1f
            var last = 1f
            for (step in (100..200) + (199 downTo 100) + listOf(175, 125, 185, 140)) {
                val raw = step / 100f
                state.preview(raw) {}
                val shown = state.lens(360f, false).x / 90f - .5f
                assertTrue("finger=$raw lens=$shown", kotlin.math.abs(raw - shown) < .07f)
                if (raw != previous) {
                    val gain = (shown - last) / (raw - previous)
                    assertTrue("gain=$gain", gain in .57f..1.43f)
                }
                last = shown
                previous = raw
            }
            state.release(1, 0f, false)
            assertEquals(last, state.lens(360f, false).x / 90f - .5f, .001f)
        }
        rule.mainClock.advanceTimeBy(300)
        rule.runOnUiThread { assertEquals(135f, state.lens(360f, false).x, 1f) }
        settle()
    }

    @Test fun grabDuringSettleKeepsPositionAndMomentumAndCanReverse() {
        lateinit var state: TabBarState
        rule.mainClock.autoAdvance = false
        rule.setContent {
            val scope = rememberCoroutineScope()
            state = remember { TabBarState(1, scope, false) }
        }
        fun center() = state.lens(360f, false).x
        rule.runOnUiThread {
            state.down(Offset.Zero)
            state.preview(1.55f) {}
            state.release(2, TabSnap.lensVelocity(1.55f, 1.5f), false)
        }
        rule.mainClock.advanceTimeBy(80)
        val before = rule.runOnUiThread {
            val x = center()
            assertTrue(state.position.velocity > 0f)
            state.down(Offset.Zero, x / 90f - .5f)
            assertEquals(x, center(), .001f)
            x
        }
        rule.mainClock.advanceTimeBy(32)
        rule.runOnUiThread {
            val carried = center()
            assertTrue(carried > before)
            state.preview(before / 90f - .6f) {}
            assertTrue(center() < carried)
            state.release(1, -2f, false)
        }
        rule.mainClock.advanceTimeBy(900)
        rule.runOnUiThread {
            assertEquals(135f, center(), .001f)
            assertEquals(46f, state.lens(360f, false).height, .001f)
        }
    }

    @Test fun fiveRoundTripsStayOnLibraryAndMidpointReleaseCommitsOnce() {
        show()
        repeat(5) {
            touch {
                down(Offset(width / 8f, centerY))
                for (i in 1..12) moveTo(Offset(width * (.125f + i / 16f), centerY), 64)
                for (i in 11 downTo 0) moveTo(Offset(width * (.125f + i / 16f), centerY), 12)
                up()
            }
            rule.waitForIdle()
            rule.onNodeWithText("Tab 0").assertIsSelected()
            assertTrue(navigation.isEmpty())
        }
        assertEquals(30, ticks.size)
        touch {
            down(Offset(width / 8f, centerY))
            moveTo(Offset(width * .26f, centerY), 150)
            advanceEventTime(150)
            up()
        }
        assertEquals(listOf(1), navigation)
        settle()
    }

    @Test fun lensMountedAfterDownReceivesPressAndCurrentTabPulses() {
        lateinit var state: TabBarState
        var event: Any? = null
        rule.mainClock.autoAdvance = false
        rule.setContent {
            val scope = rememberCoroutineScope()
            state = remember { TabBarState(0, scope, false) }
            LaunchedEffect(Unit) {
                state.down(Offset(20f, 15f))
                withFrameNanos {}
                state.interactionSource.interactions.collect { event = it }
            }
        }
        rule.mainClock.advanceTimeBy(250)
        rule.runOnUiThread {
            assertTrue(event is androidx.compose.foundation.interaction.PressInteraction.Press)
            state.release(0, 0f, true)
        }
        rule.mainClock.advanceTimeBy(160)
        rule.runOnUiThread { assertTrue(state.press.value < -.25f) }
        rule.mainClock.advanceTimeBy(1200)
        rule.runOnUiThread { assertEquals(0f, state.press.value, .001f) }
    }

    @Test fun oneEventCrossingThreeBoundariesTicksThreeTimes() {
        show()
        touch {
            down(Offset(width / 8f, centerY))
            moveTo(Offset(width * .875f, centerY), 16)
            moveTo(Offset(width / 8f, centerY), 16)
            cancel()
        }
        assertEquals(6, ticks.size)
        assertTrue(navigation.isEmpty())
    }
}
