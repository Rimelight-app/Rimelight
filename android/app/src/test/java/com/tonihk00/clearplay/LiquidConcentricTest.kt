package com.tonihk00.clearplay

import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.components.*
import com.tonihk00.clearplay.ui.liquid.*
import com.tonihk00.clearplay.ui.player.*
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Every nested Liquid shape shares its corner centres with the shape around it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class LiquidConcentricTest {
    @get:Rule val rule = createComposeRule()

    @Test fun innerRadiusIsOuterRadiusLessTheInset() = with(LiquidGeometry) {
        for ((outer, inset, inner) in listOf(
            Triple(sheetRadius, sheetRowInset, sheetRowRadius),
            Triple(sheetRadius, sheetCoverInset, sheetCoverRadius),
            Triple(miniRadius, miniCoverInset, miniCoverRadius),
            Triple(queueRowRadius, queueCoverInset, queueCoverRadius),
            Triple(popoverRadius, popoverInset, popoverRowRadius),
        )) assertEquals(outer, inner + inset)
        assertEquals(24.dp, sheetRowRadius)
        assertEquals(12.dp, sheetCoverRadius)
        assertEquals(20.dp, miniCoverRadius)
        assertEquals(18.dp, queueRowRadius)
        assertEquals(0.dp, concentric(8.dp, 12.dp))
    }

    @Test fun outsetDrawsPastTheParentWithoutMovingIt() {
        rule.setContent {
            Box(Modifier.testTag("parent").padding(20.dp).size(100.dp, 56.dp)) {
                Box(Modifier.matchParentSize().outset(3.dp, 2.dp).testTag("surface"))
            }
        }
        rule.onNodeWithTag("parent").assertWidthIsEqualTo(140.dp).assertHeightIsEqualTo(96.dp)
        rule.onNodeWithTag("surface").assertWidthIsEqualTo(106.dp).assertHeightIsEqualTo(60.dp)
            .assertLeftPositionInRootIsEqualTo(17.dp).assertTopPositionInRootIsEqualTo(18.dp)
    }

    @Test fun miniPlayerKeepsItsHeightAndFitsTheCoverAtAnEqualInset() {
        val song = FakeServer.playing
        var mode by mutableStateOf(LiquidMode.Off)
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLiquidMode provides mode, LocalFakeCovers provides FakeServer::cover) {
                    Box(Modifier.fillMaxSize()) {
                        MiniPlayer(PlayerState(current = song, queue = listOf(song), index = 0),
                            object : PlayerControls {}, {}, null, Modifier.testTag("mini"))
                    }
                }
            }
        }
        // 1.6.7: 8 + 46 + 6 + progress 2 + 6. Liquid: 8 + 52 + 8, the title after the cover.
        for ((m, titleStart) in listOf(LiquidMode.Off to 66.dp, LiquidMode.Frosted to 72.dp, LiquidMode.Full to 72.dp)) {
            mode = m
            rule.waitForIdle()
            rule.onNodeWithTag("mini").assertHeightIsEqualTo(68.dp)
            rule.onNodeWithText(song.title, useUnmergedTree = true).assertLeftPositionInRootIsEqualTo(titleStart)
        }
    }

    @Test fun songMenuRowsSitAnEqualInsetFromThePanel() {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted, LocalFakeCovers provides FakeServer::cover) {
                    Box(Modifier.fillMaxSize()) {
                        GlassSheetLayout(null, "Song menu", {}, glass = SheetGlass.Menu) {
                            SongMenuContent(FakeServer.playing) {}
                        }
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(900)
        val panel = rule.onNodeWithTag("sheet").fetchSemanticsNode().boundsInRoot
        val rows = rule.onAllNodes(hasClickAction() and hasAnyAncestor(hasTestTag("sheet")))
            .fetchSemanticsNodes().map { it.boundsInRoot }.filter { it.width > panel.width / 2 }
        assertTrue("menu rows found", rows.size >= 3)
        val inset = with(rule.density) { LiquidGeometry.sheetRowInset.toPx() }
        for (row in rows) {
            assertEquals(panel.left + inset, row.left, .5f)
            assertEquals(panel.right - inset, row.right, .5f)
        }
        assertEquals(panel.bottom - inset, rows.maxOf { it.bottom }, .5f)
    }
}
