package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.UiActions
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.blurOnce
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.player.QueueList
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/**
 * 1.6.7 §5 (run 2): with Live glass blur off (or before Android 12) the held row has no blur to
 * hide the rows sliding under it, so it is black 0.75 (was 0.35) + the strong glass fill and
 * border: a white-text row under it can't be read through it, and its own title stays at least
 * 4.5:1. Over the full player's backdrop of a white cover.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V167HeldRowFallbackTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    // The held row's title is short; the row under it has a long one that reaches far right.
    private val songs = (0 until 41).map { i ->
        val title = when (i) { 24 -> "Ab"; 25 -> "WWWWWWWWWWWWWWWWWWWWWWWWWWWW"; else -> "Track %03d".format(i) }
        Song("q$i", title, artist = if (i == 24) "A" else "Artist $i", duration = 180)
    }
    private val state = PlayerState(current = songs[20], queue = songs, index = 20, isPlaying = true)
    private val px get() = rule.density.density

    private val whiteCover = Bitmap.createBitmap(150, 150, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.WHITE) }

    private fun lin(c: Double) = if (c <= 0.03928) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
    private fun lum(r: Double, g: Double, b: Double) = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)

    @Test fun blurOffARowUnderTheHeldRowCantBeReadThroughIt() {
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalActions provides object : UiActions {}) {
                    Box(Modifier.size(400.dp, 640.dp).testTag("box")) {
                        BackdropLayer(blurOnce(whiteCover).asImageBitmap(), dim = 0.05f)
                        QueueList(state, object : PlayerControls {}, glass = null)
                    }
                }
            }
        }
        repeat(60) { rule.mainClock.advanceTimeByFrame() }
        // The rows (their texts merge into the clickable row) and the texts themselves.
        val held = rule.onAllNodesWithText("Ab").fetchSemanticsNodes().first().boundsInRoot
        val heldText = rule.onAllNodesWithText("Ab", useUnmergedTree = true).fetchSemanticsNodes().first().boundsInRoot
        val under = rule.onAllNodesWithText("WWWW", substring = true, useUnmergedTree = true).fetchSemanticsNodes().first().boundsInRoot
        val rowH = rule.onAllNodesWithText("WWWW", substring = true).fetchSemanticsNodes().first().boundsInRoot.top - held.top
        // Hold "Ab" and move it down 45 % of a row: the long title below slides under its lower part.
        rule.onNodeWithTag("box").performTouchInput { down(held.center) }
        repeat(40) { rule.mainClock.advanceTimeByFrame() }
        repeat(10) { i ->
            rule.onNodeWithTag("box").performTouchInput { moveTo(Offset(held.center.x, held.center.y + rowH * 0.45f * (i + 1) / 10)) }
            rule.mainClock.advanceTimeByFrame()
        }
        repeat(30) { rule.mainClock.advanceTimeByFrame() }
        val img = rule.onNodeWithTag("box").captureToImage().asAndroidBitmap()
        rule.onNodeWithTag("box").captureRoboImage("build/screens/v167-held-row-noblur-over-white.png")
        // Inside the held row, right of its own text, where the long title below now lies under it.
        val x0 = (heldText.right + 16 * px).toInt()
        val x1 = min(under.right, held.right - 60 * px).toInt()
        // The upper part of the long title, which now lies under the held row's lower part.
        val y0 = (under.top + 1 * px).toInt()
        val y1 = (under.top + 9 * px).toInt()
        var brightest = Triple(0, 0, 0); var bl = -1.0
        for (y in max(0, y0) until min(img.height, y1)) for (x in x0 until min(img.width, x1)) {
            val c = img.getPixel(x, y)
            val r = ((c shr 16) and 255) / 255.0; val g = ((c shr 8) and 255) / 255.0; val b = (c and 255) / 255.0
            val l = lum(r, g, b)
            if (l > bl) { bl = l; brightest = Triple((c shr 16) and 255, (c shr 8) and 255, c and 255) }
        }
        // The held title (white 0.96) over that brightest spot.
        val t = { v: Int -> 0.96 + 0.04 * v / 255.0 }
        val lt = lum(t(brightest.first), t(brightest.second), t(brightest.third))
        val ratio = (max(lt, bl) + 0.05) / (min(lt, bl) + 0.05)
        rule.onNodeWithTag("box").performTouchInput { up() }
        assertTrue("the held row's title over the row below: ${"%.2f".format(ratio)}:1 (brightest $brightest) must be >= 4.5 [x $x0..$x1 y $y0..$y1 img ${img.width}x${img.height} held $held under $under]", ratio >= 4.5)
    }
}
