package com.tonihk00.clearplay

import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.library.LibraryTabs
import com.tonihk00.clearplay.ui.liquid.*
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LiquidSegmentsTest {
    @get:Rule val rule = createComposeRule()

    @Test fun allSevenStayReachableInBothDirections() {
        var selected by mutableIntStateOf(0)
        var rtl by mutableStateOf(false)
        rule.setContent {
            ClearPlayTheme(reduceMotion = rtl) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted,
                    LocalLayoutDirection provides if (rtl) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                    Box(Modifier.width(310.dp)) { LibrarySegments(LibraryTabs, selected) { selected = it } }
                }
            }
        }
        for (reverse in listOf(false, true)) {
            rule.runOnIdle { rtl = reverse }
            for (i in if (reverse) 6 downTo 0 else 0..6) {
                val tab = rule.onNodeWithText(LibraryTabs[i])
                tab.performClick()
                rule.mainClock.advanceTimeBy(900)
                tab.assertIsSelected().assertIsDisplayed()
            }
        }
    }
}
