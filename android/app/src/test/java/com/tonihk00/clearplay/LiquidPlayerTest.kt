package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.background
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.graphics.luminance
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

    @Test fun legacyToastContrastFloorAboveUnwashedWhite() {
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

    @Test fun disabledBlurDoesNotExposeTheInsideOfTheDropShadow() {
        rule.setContent {
            CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted) {
                Column(Modifier.background(Color.White)) {
                    for (piece in listOf(LiquidTokens.Piece.LibraryThin, LiquidTokens.Piece.MiniPlayerClear,
                        LiquidTokens.Piece.HandoffClear)) {
                        Box(Modifier.padding(20.dp).size(200.dp, 60.dp).testTag(piece.name)
                            .liquidGlass(piece, null, androidx.compose.foundation.shape.CircleShape))
                    }
                }
            }
        }
        for (piece in LiquidTokens.Piece.entries.filter { it.translucent }) {
            val pixels = rule.onNodeWithTag(piece.name).captureToImage().toPixelMap()
            val center = pixels[pixels.width / 2, pixels.height / 2]
            assertEquals(piece.name, 1f - piece.fill, center.red, .012f)
        }
    }

    @Test fun clearStackOverWhiteArtwork() {
        val song = FakeServer.playing
        var background by mutableStateOf(Color.Black)
        var mini by mutableStateOf(true)
        val states = listOf("Playing on Desktop", "Paused on Desktop", "Saved by Desktop", "Continued on Desktop")
        var label by mutableStateOf(states.first())
        var mode by mutableStateOf(LiquidMode.Full)
        var live by mutableStateOf(true)
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLiquidMode provides mode, LocalLiquidBlur provides live,
                    LocalFakeCovers provides FakeServer::cover) {
                    val haze = surfaceHaze()
                    Box(Modifier.fillMaxSize()) {
                        Box(Modifier.matchParentSize().surfaceSource(haze).background(background))
                        Column(Modifier.padding(10.dp)) {
                            HandoffPill(HandoffPillText(label, if (label == states.last()) "Pause here" else "Continue"),
                                {}, {}, haze)
                            if (mini) MiniPlayer(PlayerState(current = song), object : PlayerControls {}, {}, haze)
                        }
                    }
                }
            }
        }
        for (path in 0..2) {
            mode = if (path == 0) LiquidMode.Full else LiquidMode.Frosted
            live = path != 2
            for (show in listOf(false, true)) for (state in states) {
                mini = show
                label = state
                rule.onNodeWithText(state).assertIsDisplayed()
                rule.onNodeWithContentDescription("Dismiss").assertHasClickAction()
                rule.onAllNodesWithText(song.title, useUnmergedTree = true).assertCountEquals(if (show) 1 else 0)
            }
            val title = rule.onNodeWithText(song.title, useUnmergedTree = true)
            fun render(color: Color): androidx.compose.ui.graphics.PixelMap {
                background = color
                rule.mainClock.advanceTimeBy(200)
                return title.captureToImage().toPixelMap()
            }
            // Locate solid glyph cores and their nearest exterior pixels on black, then look at those
            // same exterior pixels on unwashed white: 1.7.2 removed the black stroke (85 % black, 2 dp),
            // so nothing around a glyph is darker than the bar itself. The contrast without it is
            // printed for the owner's review; white artwork is its worst case.
            val mask = render(Color.Black)
            val white = render(Color.White)
            var edges = 0
            var worst = Float.MAX_VALUE
            var darkest = 1f
            val bar = white[0, 0].luminance()
            for (y in 0 until mask.height) for (x in 3 until mask.width - 3) {
                if (mask[x, y].red < .92f) continue
                for (dx in listOf(-1, 1)) {
                    val edge = (1..3).firstOrNull { mask[x + dx * it, y].red < .05f } ?: continue
                    val ratio = (white[x, y].luminance() + .05f) /
                        (white[x + dx * edge, y].luminance() + .05f)
                    worst = minOf(worst, ratio)
                    darkest = minOf(darkest, white[x + dx * edge, y].luminance())
                    edges++
                }
            }
            println("Title path=$path edges=$edges worst=$worst bar=$bar darkest=$darkest")
            assertTrue("path=$path edges=$edges", edges > 100)
            assertTrue("path=$path: a stroke around the title ($darkest on $bar)", darkest >= bar - .02f)
        }
    }
}
