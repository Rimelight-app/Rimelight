package com.tonihk00.clearplay

import android.os.SystemClock
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.player.FullPlayer
import com.tonihk00.clearplay.ui.player.LyricsState
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.player.QueueList
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.shownLine
import com.tonihk00.clearplay.ui.components.DelayedContent
import com.tonihk00.clearplay.ui.components.GlyphPop
import com.tonihk00.clearplay.ui.components.LikeButton
import com.tonihk00.clearplay.ui.components.SongRow
import com.tonihk00.clearplay.ui.components.StarRating
import com.tonihk00.clearplay.ui.player.oneEdit
import com.tonihk00.clearplay.ui.player.queueEntries
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.7.2 trial effects (M2, M4, M6, M7, L7): what sets them off, that nothing waits for them, and where they end. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
class V172EffectsTest {
    @get:Rule val rule = createComposeRule()
    private fun s(id: String) = Song(id = id, title = id)
    private fun image(tag: String) = rule.onNodeWithTag(tag).captureToImage().toPixelMap().let { p -> List(p.width * p.height) { p[it % p.width, it / p.width].toArgb() } }

    /** The same picture but for one level of edge smoothing: the two rows sit at different heights. */
    private fun alike(a: List<Int>, b: List<Int>) {
        assertEquals(a.size, b.size)
        val far = a.indices.count { i -> listOf(0, 8, 16).any { kotlin.math.abs((a[i] shr it and 255) - (b[i] shr it and 255)) > 2 } }
        assertEquals("pixels that differ", 0, far)
    }

    /** Changes state so that the next frame shows it, although the clock stands still. */
    private fun set(change: () -> Unit) { rule.runOnUiThread { change(); Snapshot.sendApplyNotifications() } }

    /** The pictures of [tag] over [frames] frames. */
    private fun film(tag: String, frames: Int = 20) = List(frames) { rule.mainClock.advanceTimeByFrame(); image(tag) }

    @Test fun aHeartBouncesOnlyForItsOwnTap() {
        var liked by mutableStateOf(false)
        var taps = 0
        rule.setContent { ClearPlayTheme(reduceMotion = false) { LikeButton(liked, { taps++; liked = !liked }, Modifier.testTag("x")) } }
        rule.waitForIdle()
        rule.mainClock.autoAdvance = false
        set { liked = true } // from elsewhere: the server, another screen
        rule.mainClock.advanceTimeBy(600)
        val rest = image("x")
        set { liked = false }; rule.mainClock.advanceTimeBy(600)
        set { liked = true }
        film("x").let { assertTrue("only the old and the new heart, no bounce", it.toSet().size <= 2); assertEquals(rest, it.last()) }
        set { liked = false }; rule.mainClock.advanceTimeBy(600)
        rule.onNodeWithContentDescription("Like").performClick()
        assertEquals("acts at once", 1, taps); assertTrue(liked)
        rule.mainClock.advanceTimeByFrame()
        assertTrue("bounces", film("x").toSet().size > 4)
        rule.mainClock.advanceTimeBy(600)
        assertEquals("ends exactly at rest", rest, image("x"))
    }

    @Test fun aRefusedLikeLeavesNoBounceBehind() {
        val pop = GlyphPop()
        pop.arm(1)
        SystemClock.setCurrentTimeMillis(SystemClock.uptimeMillis() + 5_000)
        org.robolectric.shadows.ShadowLooper.idleMainLooper(5, java.util.concurrent.TimeUnit.SECONDS)
        kotlinx.coroutines.runBlocking { pop.changed(1, false) } // without a frame clock a bounce would throw
        assertEquals(1f, pop.scale.value)
    }

    @Test fun starsActAtOnce() {
        var rating by mutableIntStateOf(0)
        rule.setContent { ClearPlayTheme(reduceMotion = false) { StarRating(rating, { rating = if (it == rating) 0 else it }) } }
        rule.mainClock.autoAdvance = false
        rule.onNodeWithContentDescription("3 stars").performClick(); assertEquals(3, rating)
        rule.mainClock.advanceTimeByFrame()
        rule.onNodeWithContentDescription("5 stars").performClick(); assertEquals("in the middle of the bounce", 5, rating)
        rule.onNodeWithContentDescription("5 stars").performClick(); assertEquals(0, rating)
    }

    private fun row(reduce: Boolean): Triple<List<List<Int>>, List<Int>, List<Int>> {
        var playing by mutableStateOf(false)
        rule.setContent { ClearPlayTheme(reduceMotion = reduce) { Column(Modifier.background(Color.Black)) { SongRow(s("a"), {}, {}, Modifier.testTag("x"), playing = playing, showCover = false); SongRow(s("a"), {}, {}, Modifier.testTag("on"), playing = true, showCover = false) } } }
        rule.waitForIdle(); rule.mainClock.autoAdvance = false
        val at = image("on")
        set { playing = true }
        return Triple(film("x"), image("x"), at)
    }

    @Test fun thePlayingRowFadesIn() {
        val (film, end, at) = row(false)
        assertTrue("fades: ${film.toSet().size}", film.toSet().size in 6..12)
        alike(at, end) // a row that was there already has it at once
    }

    @Test fun withoutMotionThePlayingRowJustChanges() {
        val (film, end, at) = row(true)
        assertTrue(film.toSet().size <= 2); alike(at, end)
    }

    @Test fun onlyWhatWasWaitedForFadesIn() {
        var waiting by mutableStateOf(true)
        rule.setContent { ClearPlayTheme(reduceMotion = false) { DelayedContent(waiting, "a", Modifier.size(100.dp).testTag("x")) { if (!waiting) Text("Result") } } }
        rule.waitForIdle(); rule.mainClock.autoAdvance = false
        org.robolectric.shadows.ShadowLooper.idleMainLooper(400, java.util.concurrent.TimeUnit.MILLISECONDS)
        set { waiting = false }
        assertTrue("fades", film("x").toSet().size > 4)
        set { waiting = true }; rule.mainClock.advanceTimeByFrame(); rule.mainClock.advanceTimeByFrame()
        set { waiting = false }
        assertTrue("an answer at once just shows", film("x").toSet().size <= 2)
    }

    @Test fun onlyOneSongComingOrGoingFades() {
        fun q(vararg id: String) = queueEntries(id.map(::s))
        assertTrue(oneEdit(q("a", "b", "c"), q("a", "c")))
        assertTrue(oneEdit(q("a", "c"), q("a", "b", "c")))
        assertFalse("moved", oneEdit(q("a", "b"), q("b", "a")))
        assertFalse("a copy", oneEdit(q("a", "b", "a"), q("b", "a")))
        assertFalse("another queue", oneEdit(q("a", "b", "c"), q("x", "y")))
        assertFalse("first songs", oneEdit(q(), q("a")))
        assertFalse("two", oneEdit(q("a"), q("a", "b", "c")))
    }

    @Test fun wordTimesGoAndEverythingElseStays() {
        fun t(x: String) = shownLine(LyricLine(1, x)).text
        assertEquals("Hello big world", t("<00:12.30>Hello <00:12.80>big  <00:13.00>world<00:14>"))
        assertEquals("a word in parts", "Hello", t("<00:12.30>Hel<00:12.50>lo"))
        val plain = LyricLine(1, "I  <3 you <Chorus> 10:30")
        assertSame(plain, shownLine(plain))
        assertEquals("", t("<00:12.30>"))
        assertNotEquals("", t("<Verse>"))
    }

    /** The player with the cover shown, the clock standing still. */
    private fun player() {
        val songs = listOf(s("a"), s("b"))
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                Box(Modifier.fillMaxSize().background(Color.Black).testTag("all")) {
                    FullPlayer(PlayerState(current = songs[0], queue = songs, index = 0, durationMs = 60_000), object : PlayerControls {}, LyricsState.None, {}, backdrop = {})
                }
            }
        }
        rule.waitForIdle(); rule.mainClock.autoAdvance = false
    }

    @Test fun nothingJumpsWhenAPanelComes() {
        player()
        val play = rule.onNodeWithContentDescription("Play").fetchSemanticsNode().boundsInRoot
        val x = (play.left + play.width * .2f).toInt(); val y = play.center.y.toInt()
        fun bright() = rule.onNodeWithTag("all").captureToImage().toPixelMap()[x, y].red
        assertTrue("the old play button's face", bright() > .8f)
        rule.onNodeWithContentDescription("Queue").performClick()
        val tops = mutableSetOf<Int>(); var gone = 0
        repeat(16) {
            rule.mainClock.advanceTimeByFrame()
            if (it == 2) assertTrue("the cover's panel fades where it was", bright() > .3f)
            rule.onAllNodesWithText("Queue · 2 songs").fetchSemanticsNodes().forEach { n -> tops += n.boundsInRoot.top.toInt() }
            if (rule.onAllNodesWithContentDescription("Play").fetchSemanticsNodes().size > 1) gone++
        }
        assertEquals("the queue doesn't move up or down", 1, tops.size)
        assertEquals("one set of buttons for TalkBack", 0, gone)
        assertTrue(bright() < .1f)
    }

    @Test fun theLastOfManyQuickTapsWins() {
        player()
        for (name in listOf("Queue", "Lyrics", "Queue", "Lyrics", "Lyrics", "Queue")) {
            rule.onNodeWithContentDescription(name).performClick(); rule.mainClock.advanceTimeByFrame(); rule.mainClock.advanceTimeByFrame()
        }
        rule.mainClock.advanceTimeBy(600)
        rule.onAllNodesWithText("Queue · 2 songs").assertCountEquals(1)
        rule.onAllNodesWithContentDescription("Play").assertCountEquals(1)
    }

    @Test fun theOtherSongsMoveUpWhenOneGoes() {
        val songs = listOf(s("a"), s("b"), s("c"))
        var state by mutableStateOf(PlayerState(current = songs[1], queue = songs, index = 1))
        rule.setContent { ClearPlayTheme(reduceMotion = false) { Box(Modifier.background(Color.Black).testTag("x")) { QueueList(state, object : PlayerControls {}) } } }
        rule.waitForIdle(); rule.mainClock.autoAdvance = false
        fun at(name: String) = rule.onNodeWithText(name).fetchSemanticsNode().boundsInRoot.center.y.toInt()
        val a = at("a"); val b = at("b")
        fun light(y: Int) = rule.onNodeWithTag("x").captureToImage().toPixelMap().let { it[it.width * 6 / 10, y].red }
        val playing = light(b)
        assertTrue("the playing row is lit", playing > light(a) + .02f)
        set { state = PlayerState(current = songs[1], queue = songs.drop(1), index = 0) }
        rule.mainClock.advanceTimeByFrame()
        assertEquals("starts from its old place", playing, light(b), .01f)
        rule.mainClock.advanceTimeBy(800)
        assertEquals("ends at its new one", playing, light(a), .01f)
        rule.onAllNodesWithContentDescription("Remove").assertCountEquals(1)
    }

    @Test fun aTapWhileThePillStillGlidesCounts() {
        var on by mutableIntStateOf(0)
        val taps = mutableListOf<Int>()
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                androidx.compose.runtime.CompositionLocalProvider(com.tonihk00.clearplay.ui.liquid.LocalLiquidMode provides com.tonihk00.clearplay.ui.liquid.LiquidMode.Frosted) {
                    com.tonihk00.clearplay.ui.liquid.GlassSegmented(3, on, null) { i ->
                        Box(Modifier.size(48.dp).testTag("t$i").clickable { taps += i; on = i })
                    }
                }
            }
        }
        rule.waitForIdle(); rule.mainClock.autoAdvance = false
        for (i in listOf(1, 2, 0, 1, 0)) {
            rule.onNodeWithTag("t$i").performTouchInput { down(center); up() }
            rule.mainClock.advanceTimeByFrame()
        }
        assertEquals(listOf(1, 2, 0, 1, 0), taps)
    }
}
