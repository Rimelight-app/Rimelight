package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import com.tonihk00.clearplay.ui.components.SheetHost
import com.tonihk00.clearplay.ui.liquid.*
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LiquidQueueMenuTest {
    @get:Rule val rule = createComposeRule()

    @Test fun actionsAreExplicitAndDismissTheInWindowMenu() = works(LiquidMode.Frosted)
    @Test fun theSameMenuInGlass() = works(LiquidMode.Off)

    private fun works(mode: LiquidMode) {
        val host = SheetHost()
        val calls = mutableListOf<String>()
        val fake = object : PlayerControls {
            override fun loadQueueFromServer() { calls.add("Load") }
            override fun saveQueueToServer() { calls.add("Save") }
        }
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalLiquidMode provides mode) {
                    Box(Modifier.fillMaxSize()) {
                        LiquidQueueMenu(fake, { calls.add("Playlist") }, host)
                        host.Overlay()
                    }
                }
            }
        }
        for ((action, text) in listOf("Load" to "Load queue from server", "Save" to "Save queue to server", "Playlist" to "Save queue as a playlist")) {
            rule.onNodeWithContentDescription("Queue menu").performClick()
            rule.mainClock.advanceTimeBy(800)
            rule.onNodeWithText(text).assertIsDisplayed().performClick()
            rule.mainClock.advanceTimeBy(800)
            rule.runOnIdle { assertFalse(host.showing); assertEquals(action, calls.last()) }
        }
        assertEquals(listOf("Load", "Save", "Playlist"), calls)
    }
}
