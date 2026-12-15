package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasScrollAction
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
import com.tonihk00.clearplay.ui.player.QueueList
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

/**
 * 1.6.7 §5 (run 2): the queue's fading edges (edgeFade) fade the rows that scroll under them, but
 * not a held row: held at the very top (or bottom) it is drawn as fully as mid-list, above the
 * list's fade, at the same place.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V167HeldRowEdgeTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val songs = (0 until 41).map { i -> Song("q$i", "Track %03d".format(i), artist = "Artist $i", duration = 180) }
    private val state = PlayerState(current = songs[20], queue = songs, index = 20, isPlaying = true)
    private val px get() = rule.density.density

    private fun frames(n: Int) = repeat(n) { rule.mainClock.advanceTimeByFrame() }
    private fun touch(block: androidx.compose.ui.test.TouchInjectionScope.() -> Unit) = rule.onNodeWithTag("box").performTouchInput(block)
    private fun row(title: String) = rule.onAllNodesWithText(title).fetchSemanticsNodes().first().boundsInRoot

    /**
     * The held row's own colour along a line inside it: the most common pixel from [x0] to [x1] at [y].
     * One pixel was not enough: under the row's 0.75 black a quarter of what lies beneath shows, and the
     * list scrolls under it while it is held at an edge (1.6.7 run 2: 47 vs 52 once in a full suite run).
     */
    private fun band(x0: Float, x1: Float, y: Float): Triple<Int, Int, Int> {
        val bmp = rule.onNodeWithTag("box").captureToImage().asAndroidBitmap()
        val seen = HashMap<Int, Int>()
        for (x in x0.toInt() until x1.toInt()) { val c = bmp.getPixel(x, y.toInt()) and 0xFFFFFF; seen[c] = (seen[c] ?: 0) + 1 }
        val c = seen.maxByOrNull { it.value }!!.key
        return Triple((c shr 16) and 255, (c shr 8) and 255, c and 255)
    }

    private fun near(a: Triple<Int, Int, Int>, b: Triple<Int, Int, Int>) =
        abs(a.first - b.first) <= 3 && abs(a.second - b.second) <= 3 && abs(a.third - b.third) <= 3

    private fun show() {
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalActions provides object : UiActions {}) {
                    Box(Modifier.size(400.dp, 640.dp).testTag("box")) {
                        Box(Modifier.fillMaxSize().background(Color(128, 128, 128)))
                        QueueList(state, object : PlayerControls {}, glass = null)
                    }
                }
            }
        }
        frames(60)
    }

    /** Holds "Track [n]", drags it to the list's top or bottom edge, holds it there, reads it near that edge and along its middle. */
    private fun heldAtTheEdge(n: Int, top: Boolean, name: String) {
        show()
        val title = "Track %03d".format(n)
        val list = rule.onNode(hasScrollAction()).fetchSemanticsNode().boundsInRoot
        val start = row(title).center
        touch { down(start) }
        frames(40)
        // A small move first: the row's press highlight (ripple) goes, as it does on the way to the edge.
        val start2 = Offset(start.x, start.y + 12 * px)
        for (i in 1..4) { touch { moveTo(Offset(start.x, start.y + 3 * px * i)) }; frames(1) }
        frames(40)
        val mid = row(title)
        // To the edge: the row's top (bottom) on the list's top (bottom), and hold while the list scrolls to the end.
        val toY = if (top) list.top + (start2.y - mid.top) else list.bottom - (mid.bottom - start2.y)
        for (i in 1..30) { touch { moveTo(Offset(start.x, start2.y + (toY - start2.y) * i / 30)) }; frames(1) }
        repeat(420) { if (it % 8 == 0) touch { moveTo(Offset(start.x, toY + if (it % 16 == 0) 0.5f else -0.5f)) }; frames(1) }
        val at = row(title)
        assertTrue("the held row is at the list's edge: $at in $list", if (top) at.top - list.top < 8 * px else list.bottom - at.bottom < 8 * px)
        // The held row, in this one frame: 5 dp inside its edge (deep in the list's fade: top 4 %, bottom 8 % of
        // its height) and along its middle, right of its text and left of its X. Faded, the line near the edge is
        // far lighter (before the fix: 112 / 120 vs the glass's 52); drawn above the fade, both are the glass.
        // (Run 2: a mid-list reading taken earlier was not a fair reference: what lies under the glass differs.)
        val x0 = at.left + 240 * px
        val x1 = at.right - 64 * px
        val nearEdge = band(x0, x1, if (top) at.top + 5 * px else at.bottom - 5 * px)
        val middle = band(x0, x1, at.center.y)
        rule.onNodeWithTag("box").captureRoboImage("build/screens/$name.png")
        touch { up() }
        frames(60)
        assertTrue("held at the ${if (top) "top" else "bottom"} edge it is drawn as fully near its edge as along its middle: $nearEdge vs $middle", near(nearEdge, middle))
    }

    @Test fun heldAtTheTopEdgeTheRowIsNotFaded() = heldAtTheEdge(24, top = true, name = "v167-held-row-top-edge")

    @Test fun heldAtTheBottomEdgeTheRowIsNotFaded() = heldAtTheEdge(22, top = false, name = "v167-held-row-bottom-edge")
}
