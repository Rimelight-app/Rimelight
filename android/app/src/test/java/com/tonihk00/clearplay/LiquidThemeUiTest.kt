package com.tonihk00.clearplay

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.onRoot
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.Settings
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.liquid.LiquidTheme
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.settings.SettingsActions
import com.tonihk00.clearplay.ui.settings.SettingsScreen
import com.tonihk00.clearplay.ui.settings.SettingsUi
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class LiquidThemeUiTest {
    @get:Rule val rule = createComposeRule()

    @Test fun choiceAboveBackgroundChangesOnlyTheme() {
        var settings by mutableStateOf(Settings())
        val actions = object : SettingsActions {
            override fun update(change: (Settings) -> Settings) { settings = change(settings) }
        }
        rule.setContent {
            ClearPlayTheme {
                CompositionLocalProvider(LocalActions provides NoActions) {
                    LiquidTheme(settings.theme, settings.liveBlur) {
                        com.tonihk00.clearplay.ui.settings.SettingsSubpage(com.tonihk00.clearplay.ui.settings.SettingsPage.Appearance, SettingsUi(settings = settings), actions, 0.dp) {}
                    }
                }
            }
        }
        fun node(text: String) = rule.onNodeWithText(text)
        node("Live glass blur").performScrollTo()
        node("Glass").assertIsSelected()
        assertTrue(node("Theme").fetchSemanticsNode().boundsInRoot.bottom <
            node("Background").fetchSemanticsNode().boundsInRoot.top)
        node("Liquid Glass").performClick()
        rule.mainClock.advanceTimeBy(1_000)
        node("Liquid Glass").assertIsSelected()
        node("Liquid glass on the bars, pills and menus. Turn off on slower phones.").assertExists()
        node("Balanced").assertIsSelected()
        assertEquals(Settings(theme = AppTheme.LiquidGlass), settings)
        node("Glass").performClick()
        rule.mainClock.advanceTimeBy(1_000)
        node("Glass").assertIsSelected()
        assertEquals(Settings(), settings)
    }

    @Test fun reversalKeepsOneTreeAndEndsOnTheLatestMode() {
        var theme by mutableStateOf(AppTheme.Glass)
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                LiquidTheme(theme, liveBlur = false) { Text("page ${LocalLiquidMode.current}") }
            }
        }
        rule.mainClock.autoAdvance = false
        // A Compose clock step schedules a host draw. Let that draw finish before the next step.
        fun advanceFrames(count: Int) = repeat(count) {
            rule.mainClock.advanceTimeByFrame()
            if (it < 3) rule.onRoot().captureToImage()
            rule.waitForIdle()
        }
        rule.runOnIdle { theme = AppTheme.LiquidGlass }
        advanceFrames(10)
        rule.onAllNodesWithText("page ", substring = true).assertCountEquals(1)
        rule.runOnIdle { theme = AppTheme.Glass }
        advanceFrames(40)
        rule.onNodeWithText("page Off").assertExists()
        rule.runOnIdle { theme = AppTheme.LiquidGlass }
        advanceFrames(40)
        rule.onNodeWithText("page Frosted").assertExists()
    }

    @Test fun outgoingPixelsFadeAwayOverOneLivePage() {
        var theme by mutableStateOf(AppTheme.Glass)
        rule.setContent {
            LiquidTheme(theme, liveBlur = false) {
                val color = if (LocalLiquidMode.current == LiquidMode.Off) Color.White else Color.Black
                Box(Modifier.fillMaxSize().background(color))
            }
        }
        fun brightness() = rule.onRoot().captureToImage().toPixelMap()[100, 100].red
        assertEquals(1f, brightness(), 0f)
        rule.mainClock.autoAdvance = false
        rule.runOnIdle { theme = AppTheme.LiquidGlass }
        // A paused Robolectric window only draws on demand. Sample each frame so
        // the outgoing layer records before advancing through the 320 ms fade.
        val samples = List(25) {
            rule.mainClock.advanceTimeByFrame()
            brightness()
        }
        assertTrue("non-monotonic fade: $samples", samples.zipWithNext().all { (a, b) -> a >= b })
        assertTrue("expected blended outgoing frame: $samples", samples[10] > 0f && samples[10] < 1f)
        assertEquals(0f, samples.last(), 0f)
    }
}
