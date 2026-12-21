package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.api.LyricCue
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.cueAt
import com.tonihk00.clearplay.data.api.inTimeOrder
import com.tonihk00.clearplay.data.api.parseLrc
import com.tonihk00.clearplay.player.PlaybackTiming
import com.tonihk00.clearplay.ui.player.LyricMotion
import com.tonihk00.clearplay.ui.player.LyricMove
import com.tonihk00.clearplay.ui.player.LyricRules
import com.tonihk00.clearplay.ui.player.SyncedLyrics
import com.tonihk00.clearplay.ui.player.followLyrics
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlin.random.Random

/** 1.7.2 (L1-L4): synced lyrics with the desktop's timing, following the player's events. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V172LyricsTest {
    @get:Rule val rule = createComposeRule()

    private fun lines(vararg ms: Long) = ms.mapIndexed { i, t -> LyricLine(t, "line $i") }

    // ------------------------------------------------------------------------ the lookup

    @Test fun cueAgreesWithAPlainScan() {
        val r = Random(172)
        repeat(300) {
            val l = List(r.nextInt(0, 12)) { LyricLine(r.nextLong(0, 40) * 100, "x") }.sortedBy { it.timeMs }
            for (pos in -100L..4_200L step 50) {
                val want = LyricCue(l.indexOfLast { it.timeMs!! <= pos }, l.firstOrNull { it.timeMs!! > pos }?.timeMs)
                assertEquals("$l at $pos", want, cueAt(l, pos))
            }
        }
    }

    @Test fun cueAtTheEdges() {
        val l = lines(1_000, 5_000, 5_000, 5_000, 9_000)
        assertEquals(LyricCue(-1, 1_000), cueAt(l, 999))
        assertEquals(LyricCue(0, 5_000), cueAt(l, 1_000))
        assertEquals(LyricCue(0, 5_000), cueAt(l, 4_999))
        assertEquals("the last of a group wins", LyricCue(3, 9_000), cueAt(l, 5_000))
        assertEquals(LyricCue(4, null), cueAt(l, 9_000))
        assertEquals(LyricCue(-1, null), cueAt(emptyList(), 0))
        assertEquals("hours long", 1, cueAt(parseLrc("[00:01.00]a\n[599:59.99]b"), 35_999_990).index)
    }

    @Test fun onlyLinesOutOfOrderAreSorted() {
        val ordered = lines(0, 10, 10, 20)
        assertSame(ordered, inTimeOrder(ordered))
        val mixed = listOf(LyricLine(20, "c"), LyricLine(10, "a"), LyricLine(10, "b"))
        assertEquals(listOf("a", "b", "c"), inTimeOrder(mixed).map { it.text })
        val partly = listOf(LyricLine(20, "c"), LyricLine(null, "a"))
        assertSame("not synced: left alone", partly, inTimeOrder(partly))
    }

    // ------------------------------------------------------------------------ the rules

    @Test fun travelFollowsTheGap() {
        assertEquals(listOf(0, 78, 260, 520, 680), listOf(119L, 120, 400, 800, 2_000).map { LyricRules.travelMs(it, 1f) })
        assertEquals("twice the speed: half the time", 260, LyricRules.travelMs(800, 2f))
        assertEquals("no speed reported: as at 1x", 520, LyricRules.travelMs(800, 0f))
        assertEquals("the last line", 420, LyricRules.travelMs(null, 1f))
    }

    @Test fun onlyTheNextStepGlides() {
        val l = lines(1_000, 2_000, 2_000, 2_400, 9_000)
        fun move(from: Int, pos: Long, jumped: Boolean = false) = LyricRules.move(l, from, cueAt(l, pos), 1f, jumped)
        assertEquals("a group is one step; its gap is after its last line", LyricMove(260, 260), move(0, 2_000))
        assertEquals(LyricMove(680, 320), move(2, 2_400))
        assertEquals("the last line", LyricMove(420, 320), move(3, 9_000))
        val still = LyricMove(0, 120)
        assertEquals("the first line", still, move(-1, 1_000))
        assertEquals("back", still, move(3, 1_000))
        assertEquals("skipped lines", still, move(0, 2_400))
        assertEquals("a seek, also to the next line", still, move(0, 2_000, jumped = true))
    }

    @Test fun brightnessByDistance() {
        assertEquals(listOf(1f, .37f, .32f, .27f, .22f, .18f, .18f), (0..6).map { Math.round(LyricRules.alpha(it, 0) * 100) / 100f })
        assertEquals("before the first line nothing is lit", listOf(.37f, .32f), (0..1).map { Math.round(LyricRules.alpha(it, -1) * 100) / 100f })
        assertEquals(LyricRules.INACTIVE_SCALE, LyricRules.scale(0, -1), 0f)
    }

    // ------------------------------------------------------------------------ following playback

    private data class Seen(val atMs: Long, val line: Int)

    @Test fun oneWaitPerLineAndNeverEarly() = runTest {
        val l = lines(1_000, 1_100, 5_000, 65_000)
        for (speed in listOf(1f, 1.5f, 2f, .75f)) {
            val seen = ArrayList<Seen>()
            var reads = 0
            val start = currentTime
            fun pos() = ((currentTime - start) * speed.toDouble()).toLong()
            followLyrics(PlaybackTiming(progressing = true, speed = speed), { reads++; pos() }, { cueAt(l, it) }, { seen += Seen(pos(), it.index) })
            assertEquals(listOf(-1, 0, 1, 2, 3), seen.map { it.line }.distinct())
            for (i in 0..3) {
                val late = seen.first { it.line == i }.atMs - l[i].timeMs!!
                assertTrue("line $i at ${speed}x: $late ms", late in 0..2)
            }
            assertTrue("no polling: $reads position reads in a minute", reads <= 16)
        }
    }

    @Test fun nothingWaitsWhilePausedOrAfterTheLastLine() = runTest {
        val l = lines(1_000, 5_000)
        followLyrics(PlaybackTiming(progressing = false), { 1_200 }, { cueAt(l, it) }, {})
        followLyrics(PlaybackTiming(progressing = true, speed = 0f), { 1_200 }, { cueAt(l, it) }, {})
        followLyrics(PlaybackTiming(progressing = true), { 5_000 }, { cueAt(l, it) }, {})
        assertEquals(0, currentTime)
    }

    @Test fun aStuckPositionIsNotHammered() = runTest {
        val l = lines(1_000, 5_000)
        var reads = 0
        val job = launch { followLyrics(PlaybackTiming(progressing = true), { reads++; 990 }, { cueAt(l, it) }, {}) }
        testScheduler.advanceTimeBy(60_000)
        job.cancel()
        assertTrue("$reads reads in a stalled minute", reads in 60..160)
    }

    @Test fun skippedLinesAreOneChange() = runTest {
        val l = lines(1_000, 2_000, 3_000, 4_000)
        val seen = ArrayList<Int>()
        // The app was held up: the wait for line 0 ends when playback is at line 2 already.
        followLyrics(PlaybackTiming(progressing = true), { if (currentTime < 1_000) currentTime else currentTime + 2_500 }, { cueAt(l, it) }, { seen += it.index })
        assertEquals(listOf(-1, 2, 3), seen)
    }

    // ------------------------------------------------------------------------ what is drawn

    private lateinit var m: LyricMotion

    /** Ten lines of 100 px each. */
    private fun motion(active: Int) {
        rule.mainClock.autoAdvance = false
        rule.setContent {
            val scope = rememberCoroutineScope()
            m = androidx.compose.runtime.remember {
                LyricMotion(10, scope).also { for (i in 0..9) { it.tops[i] = i * 100f; it.heights[i] = 100f }; it.start(active) }
            }
        }
        rule.mainClock.advanceTimeByFrame()
    }

    private fun run(block: () -> Unit) = rule.runOnUiThread(block)
    private fun after(ms: Long) = rule.mainClock.advanceTimeBy(ms)

    @Test fun aStepGlidesFromWhatIsDrawnAndEndsExactly() {
        motion(2)
        val anchor = 300f
        assertEquals(50f, m.offset(anchor), 0f)
        run { m.to(3, LyricMove(680, 320), false) }
        assertEquals("nothing moves in the frame of the change", 50f, m.offset(anchor), 0f)
        assertEquals(1f, m.scaleOf(2), 0f)
        assertEquals(LyricRules.INACTIVE_SCALE, m.scaleOf(3), 0f)
        after(360)
        assertEquals("the line is lit before the column arrives", 1f, m.scaleOf(3), 0f)
        assertEquals(.37f, m.alphaOf(2), .001f)
        assertTrue(m.offset(anchor) > -50f)
        after(400)
        assertEquals(-50f, m.offset(anchor), 0f)
    }

    @Test fun aNewLineInMidGlideStartsFromWhatIsShown() {
        motion(2)
        run { m.to(3, LyricMove(680, 320), false) }
        after(100)
        val y = m.offset(0f)
        val shown = (0..9).map { m.scaleOf(it) to m.alphaOf(it) }
        run { m.to(4, LyricMove(260, 260), false) }
        assertEquals(y, m.offset(0f), .01f)
        assertEquals(shown, (0..9).map { m.scaleOf(it) to m.alphaOf(it) })
        after(320)
        assertEquals(-450f, m.offset(0f), 0f)
        assertEquals((0..9).map { LyricRules.alpha(it, 4) }, (0..9).map { m.alphaOf(it) })
    }

    @Test fun aSeekLightsNoLineInBetween() {
        motion(1)
        run { m.to(8, LyricMove(0, 120), true) }
        assertEquals("there at once", -850f, m.offset(0f), 0f)
        repeat(12) {
            for (i in 3..6) assertTrue("line $i lit on the way", m.scaleOf(i) == LyricRules.INACTIVE_SCALE && m.alphaOf(i) <= .38f)
            rule.mainClock.advanceTimeByFrame()
        }
        assertEquals(1f, m.scaleOf(8), 0f)
    }

    @Test fun aChangedLayoutKeepsTheLineAtItsPlace() {
        motion(3)
        run { m.to(4, LyricMove(680, 320), false) }
        after(100)
        val left = m.shift
        run { for (i in 0..9) { m.tops[i] = i * 150f; m.heights[i] = 150f }; m.geometry++ }
        assertEquals(left, m.shift, 0f)
        after(800)
        assertEquals(-675f, m.offset(0f), 0f)
    }

    @Test fun theFingerIsNeverFought() {
        motion(2)
        run { m.to(3, LyricMove(680, 320), false) }
        after(100)
        run { m.grab() }
        val y = m.offset(0f)
        run { m.drag(-120f) }
        assertEquals("in the same frame", y - 120f, m.offset(0f), .01f)
        run { m.to(4, LyricMove(680, 320), false) }
        run { m.to(5, LyricMove(680, 320), false) }
        after(1_000)
        assertEquals("two lines passed under the finger", y - 120f, m.offset(0f), .01f)
        assertEquals("the bright line follows", 1f, m.scaleOf(5), 0f)
        run { m.release(320) }
        after(2_400)
        assertEquals("left alone for 2.5 s", y - 120f, m.offset(0f), .01f)
        after(500)
        assertEquals(-550f, m.offset(0f), 0f)
    }

    @Test fun theNextLineTakesTheColumnBackOnce() {
        motion(2)
        run { m.grab(); m.drag(300f); m.release(320) }
        after(500)
        run { m.to(3, LyricMove(260, 260), false) }
        after(320)
        assertEquals(-350f, m.offset(0f), 0f)
        run { m.grab(); m.drag(40f) }
        after(3_000)
        assertEquals("the first return is gone", -310f, m.offset(0f), 0f)
    }

    // ------------------------------------------------------------------------ on screen

    @Test fun aPausedSeekMovesTheLyricsAndATapSeeksOnce() {
        val l = List(20) { LyricLine(it * 10_000L, "line $it") }
        var pos = 0L
        var reads = 0
        val seeks = ArrayList<Long>()
        val timing = MutableStateFlow(PlaybackTiming())
        var live by mutableStateOf(true)
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                Box(Modifier.size(360.dp, 600.dp).testTag("box")) {
                    SyncedLyrics(l, { reads++; pos }, playing = false, onSeek = { seeks += it }, timing = timing, live = live)
                }
            }
        }
        after(100)
        fun tapAnchor() { rule.onNodeWithTag("box").captureToImage(); rule.onNodeWithTag("box").performTouchInput { click(androidx.compose.ui.geometry.Offset(centerX, height * .3f)) }; after(400) }
        tapAnchor()
        assertEquals(listOf(0L), seeks)
        // From the notification, paused: only the player's word says so.
        pos = 90_000
        timing.value = PlaybackTiming(revision = 1, jumps = 1)
        after(200)
        tapAnchor()
        assertEquals("the line at the anchor is the one sought to", listOf(0L, 90_000L), seeks)
        // Leaving: playing on, but nobody reads the position any more.
        live = false
        after(50)
        timing.value = PlaybackTiming(revision = 2, jumps = 1, progressing = true)
        val before = reads
        after(30_000)
        assertEquals("no hidden reads", before, reads)
    }
}
