package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.UiActions
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.player.QueueList
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import kotlin.math.abs

/**
 * 1.6.7 §4: a song held in the queue can be dragged all the way to the top or the bottom (the
 * list scrolls by itself near an edge until the first or the last place), and it stays under the
 * finger the whole time (the list doesn't jump when it moves). 41 songs, the 21st playing.
 * Unchanged: tap plays, hold still and let go opens the song menu, a cancelled gesture leaves
 * the order as it was, controls.move is the only call to the player (once, on the drop).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V167QueueDragTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val songs = (0 until 41).map { i -> Song("q$i", "Track %03d".format(i), artist = "Artist $i", duration = 180) }
    private val calls = mutableListOf<String>()
    private val menus = mutableListOf<String>()
    private var state by mutableStateOf(PlayerState(current = songs[20], queue = songs, index = 20, isPlaying = true))
    private var shown by mutableStateOf(true)

    private val controls = object : PlayerControls {
        override fun move(from: Int, to: Int) {
            calls += "move $from→$to"
            // As the player does: the new order comes back.
            val q = state.queue.toMutableList().apply { add(to, removeAt(from)) }
            state = state.copy(queue = q, index = q.indexOfFirst { it.id == state.current?.id })
        }
        override fun skipTo(index: Int) { calls += "skipTo $index" }
        override fun removeAt(index: Int, id: String?) { calls += "removeAt $index" }
        override fun togglePlay() { calls += "togglePlay" }
    }

    private val px get() = rule.density.density // px per dp

    private fun show(height: androidx.compose.ui.unit.Dp = 640.dp) {
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalActions provides object : UiActions { override fun songMenu(song: Song) { menus += song.id } }) {
                    Box(Modifier.size(400.dp, height).testTag("box")) { if (shown) QueueList(state, controls) }
                }
            }
        }
        frames(60)
    }

    private fun frames(n: Int) = repeat(n) { rule.mainClock.advanceTimeByFrame() }

    /** The row's title, where the finger goes: its centre in the box. */
    private fun titleCentre(title: String): Offset? =
        rule.onAllNodesWithText(title).fetchSemanticsNodes().firstOrNull()?.boundsInRoot?.center

    private fun touch(block: androidx.compose.ui.test.TouchInjectionScope.() -> Unit) = rule.onNodeWithTag("box").performTouchInput(block)

    private val boxTop get() = rule.onNodeWithTag("box").fetchSemanticsNode().boundsInRoot.top
    /** The list itself (below the "Queue · 41 songs" header). */
    private val listBounds get() = rule.onNode(androidx.compose.ui.test.hasScrollAction()).fetchSemanticsNode().boundsInRoot

    /**
     * Holds "Track [n]" still past the long-press time, drags it to [toY] (root px) in small steps,
     * stays there [holdFrames] frames (the edge scroll runs), checking it stays under the finger,
     * then lets go. Returns the worst distance (dp) between the finger and the held title.
     */
    private fun dragTo(n: Int, toY: Float, holdFrames: Int): Float {
        val title = "Track %03d".format(n)
        val start = titleCentre(title)!!
        val boxOrigin = Offset(0f, boxTop)
        touch { down(start - boxOrigin) }
        frames(40) // 640 ms: past the long-press time (400 ms in Robolectric)
        var worst = 0f
        val steps = 30
        var y = start.y
        for (i in 1..steps) {
            y = start.y + (toY - start.y) * i / steps
            touch { moveTo(Offset(start.x, y) - boxOrigin) }
            frames(1)
        }
        repeat(holdFrames) {
            // A finger at rest still sends a move now and then; the list scrolls without them.
            if (it % 8 == 0) touch { moveTo(Offset(start.x, y + if (it % 16 == 0) 0.5f else -0.5f) - boxOrigin) }
            frames(1)
            val c = titleCentre(title)
            if (c != null) worst = maxOf(worst, abs(c.y - y) / px)
            else worst = Float.MAX_VALUE // the held row left the screen
        }
        touch { up() }
        frames(60)
        return worst
    }

    @Test fun dragToTheTopReachesTheFirstPlaceAndStaysUnderTheFinger() {
        show()
        val worst = dragTo(24, listBounds.top + 20 * px, holdFrames = 420)
        assertEquals("the drop moves it to the first place", listOf("move 24→0"), calls)
        assertTrue("under the finger all along (worst ${worst} dp)", worst <= 16f)
        assertEquals("Track 024", state.queue[0].title)
        assertTrue(menus.isEmpty())
    }

    @Test fun dragToTheBottomReachesTheLastPlaceAndStaysUnderTheFinger() {
        show()
        val worst = dragTo(22, listBounds.bottom - 20 * px, holdFrames = 420)
        assertEquals("the drop moves it to the last place", listOf("move 22→40"), calls)
        assertTrue("under the finger all along (worst ${worst} dp)", worst <= 16f)
        assertEquals("Track 022", state.queue[40].title)
    }

    /**
     * The full player's queue panel in landscape on a phone is about one row high: shorter than
     * two 64 dp edge zones, which then overlapped and every drag scrolled up. Each zone is at most
     * a third of the list's height, so both edges work.
     */
    @Test fun inAOneRowHighListTheDragReachesTheFirstAndTheLastPlace() {
        show(height = 128.dp)
        val list = listBounds
        val row = rule.onAllNodesWithText("Track 020").fetchSemanticsNodes().first().boundsInRoot
        assertTrue("one row high: list ${list.height / px} dp, row ${row.height / px} dp", list.height < 2 * row.height && list.height < 2 * 64 * px)
        dragTo(20, list.top + 4 * px, holdFrames = 900)
        assertEquals("to the top: the first place", listOf("move 20→0"), calls)
        assertEquals("Track 020", state.queue[0].title)
        calls.clear()
        frames(120) // the list follows the playing song back
        val start = titleCentre("Track 020") ?: error("Track 020 not shown: ${(0..40).filter { titleCentre("Track %03d".format(it)) != null }}")
        dragTo(20, listBounds.bottom - 4 * px, holdFrames = 900)
        assertEquals("to the bottom: the last place (from ${start.y})", listOf("move 0→40"), calls)
        assertEquals("Track 020", state.queue[40].title)
        assertTrue(menus.isEmpty())
    }

    @Test fun aShortDragUpMovesByAFewPlacesWithoutJumping() {
        show()
        val a = titleCentre("Track 025")!!
        val b = titleCentre("Track 023")!!
        val worst = dragTo(25, b.y, holdFrames = 20)
        assertTrue("under the finger (worst ${worst} dp)", worst <= 16f)
        assertEquals(listOf("move 25→23"), calls)
        assertTrue(a.y > b.y)
    }

    @Test fun tapPlaysHoldStillOpensTheMenuAndALostGestureSendsNothing() {
        show()
        val origin = Offset(0f, boxTop)
        val t = titleCentre("Track 023")!! - origin
        touch { down(t) }; frames(3); touch { up() }; frames(30)
        assertEquals(listOf("skipTo 23"), calls)
        calls.clear()
        // Hold still, let go: the song menu.
        touch { down(t) }; frames(40); touch { up() }; frames(30)
        assertEquals(listOf("q23"), menus)
        assertTrue(calls.isEmpty())
        // Hold, drag down two rows, then the queue leaves (another panel, the player closes) with the
        // finger still down, and comes back: nothing was sent, the order is the player's, it still works.
        // (A touch ACTION_CANCEL reaches Compose as a synthetic "up": that drops the row, as in 1.6.6.)
        val u = titleCentre("Track 024")!! - origin
        touch { down(u) }; frames(40)
        repeat(20) { i -> touch { moveTo(u + Offset(0f, 2 * 60 * px * (i + 1) / 20)) }; frames(1) }
        rule.runOnUiThread { shown = false; androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications() }; frames(10)
        touch { up() }; frames(10)
        rule.runOnUiThread { shown = true; androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications() }; frames(60)
        assertTrue("nothing sent to the player: $calls", calls.isEmpty())
        val order = (20..27).map { titleCentre("Track %03d".format(it))!!.y }
        assertEquals("the rows are in the player's order", order.sorted(), order)
        // And the queue still works: a tap plays.
        touch { down(t) }; frames(3); touch { up() }; frames(30)
        assertEquals(listOf("skipTo 23"), calls)
    }
}
