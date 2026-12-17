package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalBackdropMode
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

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class LiquidPlayerTest {
    @get:Rule val rule = createComposeRule()

    @Test fun clearTitlesStayReadableEvenAboveUnwashedWhite() {
        val piece = LiquidTokens.Piece.BarClear
        val white = MenuGlass.Cover.plain(1f, 1f, 1f)
        for (under in listOf(FloatArray(3) { 1f }, MenuGlass.brightest(white, Backdrop.Vivid, 400f, 880f, 550f, 36f))) {
            for (full in listOf(false, true)) {
                val alpha = if (full) playerFill else maxOf(.32f, playerFill)
                val bg = FloatArray(3) { i ->
                    val tint = if (!full) 0f else if (i == 2) 14f / 255 else 10f / 255
                    under[i] * piece.brightness * (1 - alpha) + tint * alpha
                }
                val ratio = MenuGlass.contrast(FloatArray(3) { .96f + .04f * bg[it] }, bg)
                assertTrue("title ratio $ratio", ratio >= 4.5f)
            }
        }
    }

    @Test fun playerStack() {
        val song = FakeServer.playing
        var opened = 0
        var continued = 0
        var dismissed = 0
        var mode by mutableStateOf(Backdrop.Off)
        val toast = ToastState().apply { show("Added to queue") }
        var image by mutableStateOf<androidx.compose.ui.graphics.ImageBitmap?>(null)
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted,
                    LocalBackdropMode provides mode, LocalFakeCovers provides FakeServer::cover) {
                    Box(Modifier.fillMaxSize()) {
                        BackdropLayer(image)
                        Column(Modifier.align(Alignment.BottomCenter).testTag("stack").padding(10.dp),
                            horizontalAlignment = Alignment.CenterHorizontally) {
                            ToastHost(toast, null, Modifier.padding(bottom = 8.dp))
                            HandoffPill(HandoffPillText("Playing on Desktop · Afterglow", "Continue here"),
                                { continued++ }, { dismissed++ }, null, Modifier.padding(bottom = 8.dp))
                            MiniPlayer(PlayerState(current = song, queue = listOf(song), index = 0),
                                object : PlayerControls {}, { opened++ }, null, Modifier.testTag("mini"))
                        }
                    }
                }
            }
        }
        for (key in listOf("white", "black", "colour")) {
            val bitmap = Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888)
            for (x in 0..47) for (y in 0..47) bitmap.setPixel(x, y, when (key) {
                "white" -> android.graphics.Color.WHITE
                "black" -> android.graphics.Color.BLACK
                else -> android.graphics.Color.rgb(x * 5, y * 4, 225)
            })
            image = bitmap.asImageBitmap()
            for (background in Backdrop.entries) {
                mode = background
                rule.mainClock.advanceTimeBy(80)
                rule.waitForIdle()
                rule.onNodeWithTag("stack").captureRoboImage("build/playerShots/player-$key-$background.png")
            }
        }
        rule.onNodeWithText("Continue here").performClick()
        rule.onNodeWithContentDescription("Dismiss").performClick()
        val mini = rule.onNodeWithTag("mini")
        mini.performTouchInput { down(center) }
        rule.mainClock.advanceTimeBy(500)
        val pressed = rule.onNodeWithText(song.title, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.width
        mini.performTouchInput { up() }
        rule.mainClock.advanceTimeBy(500)
        val rest = rule.onNodeWithText(song.title, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.width
        assertEquals(.98f, pressed / rest, .004f)
        assertEquals(listOf(1, 1, 1), listOf(continued, dismissed, opened))
        rule.mainClock.advanceTimeBy(1000)
        rule.onNodeWithText("Added to queue").assertDoesNotExist()
    }
}
