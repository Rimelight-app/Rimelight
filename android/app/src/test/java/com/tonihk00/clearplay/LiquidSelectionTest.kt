package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.library.LibraryScreen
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
class LiquidSelectionTest {
    @get:Rule val rule = createComposeRule()

    @Test fun selectionActionsFloatOverTheTabsWithoutMovingTheAlbums() {
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted, LocalClient provides FakeServer.client,
                    LocalFakeCovers provides FakeServer::cover) {
                    Box(Modifier.fillMaxSize()) { LibraryScreen(0.dp, null) }
                }
            }
        }
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Neon Tides").fetchSemanticsNodes().isNotEmpty() }
        val album = rule.onAllNodesWithText("Neon Tides").onFirst()
        val before = album.fetchSemanticsNode().boundsInRoot
        val tabs = rule.onNodeWithText("Albums").fetchSemanticsNode().boundsInRoot
        album.performTouchInput { longClick() }
        rule.mainClock.advanceTimeBy(1_000)
        rule.onNodeWithText("1 selected").assertIsDisplayed()
        val actions = rule.onNodeWithTag("selection-actions").assertIsDisplayed().fetchSemanticsNode().boundsInRoot
        // Same height as the Library tabs it covers (48 dp tab + 4 dp each side), so the list stays.
        assertEquals(with(rule.density) { 56.dp.toPx() }, actions.height, 1f)
        assertTrue(actions.top <= tabs.top && actions.bottom >= tabs.bottom)
        assertEquals(before, rule.onAllNodesWithText("Neon Tides").onFirst().fetchSemanticsNode().boundsInRoot)
        rule.onNodeWithContentDescription("Add to queue").assertIsDisplayed()
        rule.onNodeWithText("Albums").assertDoesNotExist()
        rule.onNodeWithContentDescription("Cancel").performClick()
        rule.mainClock.advanceTimeBy(1_000)
        rule.onNodeWithTag("selection-actions").assertDoesNotExist()
        rule.onNodeWithText("Albums").assertIsDisplayed().assertIsSelected()
        assertEquals(tabs, rule.onNodeWithText("Albums").fetchSemanticsNode().boundsInRoot)
        assertEquals(before, rule.onAllNodesWithText("Neon Tides").onFirst().fetchSemanticsNode().boundsInRoot)
    }
}
