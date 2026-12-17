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
