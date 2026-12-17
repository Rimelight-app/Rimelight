package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureScreenRoboImage
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.*
import com.tonihk00.clearplay.ui.library.AlbumScreen
import com.tonihk00.clearplay.ui.liquid.*
import com.tonihk00.clearplay.ui.login.LoginScreen
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import com.tonihk00.clearplay.ui.theme.Cp
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** §6.10–6.17 in Liquid Glass: behaviour checks plus captures for the owner's look check. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class LiquidPiecesTest {
    @get:Rule val rule = createComposeRule()

    private fun backdrop() = Bitmap.createBitmap(150, 150, Bitmap.Config.ARGB_8888).also {
        Canvas(it).drawRect(0f, 0f, 150f, 150f, Paint().apply {
            shader = LinearGradient(0f, 0f, 150f, 150f, intArrayOf(0xFF6D3BD8.toInt(), 0xFFE0479E.toInt(), 0xFFF25AA8.toInt()), null, Shader.TileMode.CLAMP)
        })
    }.let { blurOnce(it).asImageBitmap() }

    private fun liquid(content: @Composable () -> Unit) {
        val blur = backdrop()
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted, LocalLiquidBlur provides true,
                    LocalClient provides FakeServer.client, LocalFakeCovers provides FakeServer::cover, LocalActions provides NoActions) {
                    Box(Modifier.fillMaxSize()) {
                        BackdropLayer(blur)
                        content()
                    }
                }
            }
        }
    }

    @Test fun playTintIsTheMainColourDarkenedUntilWhiteTextReads() {
        assertNull(CoverTint.forPalette(emptyList()))
        val dark = Color(0.1f, 0.2f, 0.4f)
        assertEquals(dark, CoverTint.forPalette(listOf(dark, Color.White)))
        for (c in listOf(Color.White, Color(1f, .85f, .1f), Color(.3f, .9f, .9f), Color(.95f, .3f, .3f))) {
            val tint = CoverTint.forPalette(listOf(c))!!
            assertTrue("$c → $tint", CoverTint.contrastWithWhite(tint) >= CoverTint.MIN_CONTRAST)
            // Only as dark as needed: one step lighter would not read.
            val lighter = Color((tint.red / CoverTint.STEP).coerceAtMost(1f), (tint.green / CoverTint.STEP).coerceAtMost(1f), (tint.blue / CoverTint.STEP).coerceAtMost(1f))
            assertTrue(CoverTint.contrastWithWhite(lighter) < CoverTint.MIN_CONTRAST || lighter == c)
        }
    }

    @Test fun tintedPillFadesFromWhiteToTheCoverColour() {
        var tint by mutableStateOf<Color?>(null)
        var taps = 0
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted) {
                    Box(Modifier.padding(20.dp)) {
                        TintedPill(tint, { taps++ }, Modifier.testTag("pill")) { ink -> TintedPillLabel(R.drawable.ic_play_filled, "Play", ink) }
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(100)
        fun fill(): Color { val px = rule.onNodeWithTag("pill").captureToImage().toPixelMap(); return px[6, px.height / 2] }
        assertEquals(Cp.Primary.red, fill().red, .02f)
        val target = Color(0.55f, 0.12f, 0.2f)
        tint = target
        rule.waitForIdle() // recompose with the colour (the paused clock does not)
        rule.mainClock.advanceTimeBy(16)
        rule.mainClock.advanceTimeBy(50)
        val mid = fill()
        assertTrue("part way after 50 ms: $mid", mid.green < .9f && mid.green > target.green + .05f)
        rule.mainClock.advanceTimeBy(500)
        val end = fill()
        assertEquals(target.red, end.red, .02f); assertEquals(target.green, end.green, .02f); assertEquals(target.blue, end.blue, .02f)
        rule.onNodeWithText("Play").performClick()
        rule.mainClock.advanceTimeBy(400)
        assertEquals(1, taps)
    }

    @Test fun albumPageRoundButtonsAreLiquidAndWork() {
        var back = 0
        liquid { AlbumScreen("al1", 120.dp, null) { back++ } }
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Neon Tides").fetchSemanticsNodes().isNotEmpty() }
        rule.mainClock.advanceTimeBy(600)
        rule.onNodeWithContentDescription("Back").assertWidthIsEqualTo(40.dp).assertHeightIsEqualTo(40.dp).performClick()
        rule.onNodeWithText("Play").assertIsDisplayed()
        rule.runOnIdle { assertEquals(1, back) }
        captureScreenRoboImage("build/liquidLook/album-page.png")
    }

    @Test fun loginCardCapture() {
        liquid { LoginScreen(onLoggedIn = {}, onUsePhone = {}) }
        rule.mainClock.advanceTimeBy(600)
        rule.onNodeWithText("Connect").assertIsDisplayed()
        captureScreenRoboImage("build/liquidLook/login.png")
    }

    @Test fun aboutWindowCapture() {
        val blur = backdrop()
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted, LocalLiquidBlur provides true) {
                    val haze = rememberHazeState()
                    Box(Modifier.fillMaxSize()) {
                        Box(Modifier.fillMaxSize().hazeSource(haze)) { BackdropLayer(blur) }
                        com.tonihk00.clearplay.ui.settings.AboutOverlay(
                            com.tonihk00.clearplay.ui.settings.AboutInfo("1.7.0", 150, "Navidrome 0.64.2", "MIT licence"), haze, blur) {}
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(1_500)
        rule.onNodeWithText("Navidrome 0.64.2").assertIsDisplayed()
        captureScreenRoboImage("build/liquidLook/about.png")
    }

    @Test fun selectionCapsuleCapture() {
        liquid { com.tonihk00.clearplay.ui.library.LibraryScreen(120.dp, null) }
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Neon Tides").fetchSemanticsNodes().isNotEmpty() }
        rule.onAllNodesWithText("Neon Tides").onFirst().performTouchInput { longClick() }
        rule.mainClock.advanceTimeBy(1_000)
        rule.onNodeWithTag("selection-actions").assertIsDisplayed()
        captureScreenRoboImage("build/liquidLook/selection.png")
    }
}
