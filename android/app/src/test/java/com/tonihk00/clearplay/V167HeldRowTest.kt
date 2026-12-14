package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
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
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.player.QBlur
import com.tonihk00.clearplay.ui.player.QueueGlass
import com.tonihk00.clearplay.ui.player.QueueList
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.hazeSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

/**
 * 1.6.7 §5: a held queue row is frosted glass (Haze over the cover and the other rows, a little
 * black, the glass fill and border), no longer a nearly solid navy block. Blur off: black 0.35
 * instead of the blur. The Haze sources record only while a row is lifted. The look's numbers
 * come from debug.rimelight.qblur in debug and rtest builds for now (QBlur).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V167HeldRowTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val songs = (0 until 41).map { i -> Song("q$i", "Track %03d".format(i), artist = "Artist $i", duration = 180) }
    private val state = PlayerState(current = songs[20], queue = songs, index = 20, isPlaying = true)
    private val px get() = rule.density.density

    @Test fun theSwitchParsesAndKeepsItsLimits() {
        assertEquals(QBlur(), QBlur.parse(null))
        assertEquals(QBlur(), QBlur.parse(""))
        assertEquals(QBlur(), QBlur.parse(" , , , "))
        assertEquals(QBlur(1f, backdrop = true, rows = true, warmup = false, overlay = 0.15f), QBlur.parse("1.0,br,0,0.15"))
        assertEquals(QBlur(0.5f, backdrop = true, rows = false, warmup = true, overlay = 0.2f), QBlur.parse("0.5,b,1,0.2"))
        assertEquals(QBlur(0.75f, backdrop = false, rows = true, warmup = false, overlay = 0.18f), QBlur.parse("0.75,r"))
        // Out of range or unreadable: clamped, or the default.
        assertEquals(QBlur(0.5f, overlay = 0.2f), QBlur.parse("0.33,xyz,2,0.5"))
        assertEquals(1f, QBlur.parse("1").quality, 1e-4f)
        assertEquals(0f, QBlur.parse("0.5").quality, 1e-4f)
        assertEquals(0.41667f, QBlur.parse("0.75").quality, 1e-4f)
        // Unit tests run the debug build: the switch is there (rtest too; never a CI release).
        assertTrue(BuildConfig.QBLUR_SWITCH)
    }

    private fun show(glass: QueueGlass?) {
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalActions provides object : UiActions {}) {
                    Box(Modifier.size(400.dp, 640.dp).testTag("box")) {
                        // A grey cover behind (blur off) or a colourful one (blur on, a Haze source).
                        Box(
                            Modifier.fillMaxSize().then(if (glass != null) Modifier.hazeSource(glass.haze, zIndex = 0f) else Modifier)
                                .background(if (glass == null) Brush.linearGradient(listOf(Color(128, 128, 128), Color(128, 128, 128))) else Brush.linearGradient(listOf(Color(0xFFE0479E), Color(0xFF3E7CB1)))),
                        )
                        QueueList(state, object : PlayerControls {}, glass = glass)
                    }
                }
            }
        }
        repeat(60) { rule.mainClock.advanceTimeByFrame() }
    }

    private fun frames(n: Int) = repeat(n) { rule.mainClock.advanceTimeByFrame() }
    private fun title(n: Int) = rule.onAllNodesWithText("Track %03d".format(n)).fetchSemanticsNodes().first().boundsInRoot
    private fun pixel(x: Float, y: Float): Triple<Int, Int, Int> {
        val img = rule.onNodeWithTag("box").captureToImage().asAndroidBitmap()
        val c = img.getPixel(x.toInt(), y.toInt())
        return Triple((c shr 16) and 255, (c shr 8) and 255, c and 255)
    }

    @Test fun blurOffTheHeldRowIsNeutralDarkGlassNotANavyBlock() {
        show(null)
        val t = title(24)
        // Inside the row, right of its text and left of the X.
        val at = Offset(t.left + 200 * px, t.top + 20 * px)
        val before = pixel(at.x, at.y)
        assertEquals("an idle row is clear: the cover shows", Triple(128, 128, 128), before)
        rule.onNodeWithTag("box").performTouchInput { down(Offset(t.center.x, t.center.y)) }
        frames(40)
        val held = pixel(at.x, at.y)
        rule.onRoot().captureRoboImage("build/screens/v167-held-row-solid.png")
        // Grey 128 under black 0.35 and the glass fill: darker, and no blue (1.6.6's nearly solid
        // Popover, 20,20,26 at 0.94, gave about 47,47,52 here).
        assertTrue("neutral: $held", abs(held.first - held.third) <= 1 && abs(held.second - held.third) <= 1)
        assertTrue("black 0.35 + fill: $held", held.first in 80..104)
        rule.onNodeWithTag("box").performTouchInput { up() }
        // The lift eases out, then the row's press ripple fades (as in 1.6.6): clear within 2 s. The
        // ripple animates only while drawn, and Robolectric draws only for a capture: draw as a screen would.
        repeat(12) { frames(10); pixel(at.x, at.y) }
        assertEquals("after the drop the row is clear again", before, pixel(at.x, at.y))
    }

    @Test fun theSourcesRecordOnlyWhileARowIsLifted() {
        val glass = QueueGlass(HazeState())
        show(glass)
        assertFalse("nobody holds a row: no Haze work", glass.sourcesOn)
        val t = title(24)
        rule.onNodeWithTag("box").performTouchInput { down(Offset(t.center.x, t.center.y)) }
        frames(40)
        assertTrue("a row is lifted: the cover and the rows record", glass.sourcesOn)
        rule.onRoot().captureRoboImage("build/screens/v167-held-row-blur.png")
        // Drag it a row down and drop it: the glass stays until the lift has eased out, then stops.
        repeat(20) { i -> rule.onNodeWithTag("box").performTouchInput { moveTo(Offset(t.center.x, t.center.y + 70 * px * (i + 1) / 20)) }; frames(1) }
        rule.onNodeWithTag("box").performTouchInput { up() }
        frames(2)
        assertTrue("settling: still frosted", glass.sourcesOn)
        frames(60)
        assertFalse("dropped and settled: no Haze work", glass.sourcesOn)
    }

    @Test fun warmupKeepsTheSourcesOn() {
        val glass = QueueGlass(HazeState()).apply { tuning = QBlur.parse("0.75,br,1,0.18") }
        show(glass)
        assertTrue(glass.sourcesOn)
    }

    private fun androidx.compose.ui.test.junit4.AndroidComposeTestRule<*, *>.onRoot() = onNodeWithTag("box")
}
