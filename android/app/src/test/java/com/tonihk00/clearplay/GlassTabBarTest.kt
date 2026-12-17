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
        assertEquals(225f + 90f * TabSnap.lean(1.621f, 2f), preview(1.621f), .1f)
        val returning = preview(1.381f)
        val reversed = preview(1.379f)
        assertTrue("leftward snap $returning -> $reversed", reversed in (returning - 1f)..returning)
        assertEquals(2, crossings)
        rule.runOnUiThread { state.release(1, 0f, pulse = false) }
        rule.mainClock.advanceTimeBy(900)
        rule.runOnUiThread { assertEquals(135f, state.lens(360f, false).x, .1f) }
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
}
