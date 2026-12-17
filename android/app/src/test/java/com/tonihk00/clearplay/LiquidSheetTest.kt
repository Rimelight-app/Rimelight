package com.tonihk00.clearplay

import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.components.*
import com.tonihk00.clearplay.ui.liquid.*
import com.tonihk00.clearplay.ui.player.SongMenuContent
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
class LiquidSheetTest {
    @get:Rule val rule = createComposeRule()

    @Test fun panelHasEqualMarginsAndSwipeDismissesOnce() {
        var count = 0
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted,
                    LocalFakeCovers provides FakeServer::cover) {
                    Box(Modifier.fillMaxSize()) {
                        GlassSheetLayout(null, "Song menu", { count++ }, glass = SheetGlass.Menu) {
                            SongMenuContent(FakeServer.playing) {}
                        }
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(900)
        val sheet = rule.onNodeWithTag("sheet")
        sheet.assertIsFocused().assertWidthIsEqualTo(380.dp).assertLeftPositionInRootIsEqualTo(10.dp)
        rule.onNodeWithText("Play next").assertIsDisplayed()
        sheet.performTouchInput { swipeDown(startY = top + 20f, endY = bottom, durationMillis = 300) }
        rule.mainClock.advanceTimeBy(900)
        rule.runOnIdle { assertEquals(1, count) }
    }
}
