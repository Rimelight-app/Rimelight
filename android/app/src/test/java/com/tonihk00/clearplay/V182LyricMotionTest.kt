package com.tonihk00.clearplay

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.api.LyricCue
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.cueAt
import com.tonihk00.clearplay.data.api.parseLrc
import com.tonihk00.clearplay.player.PlaybackTiming
import com.tonihk00.clearplay.ui.player.LineWords
import com.tonihk00.clearplay.ui.player.LyricMotion
import com.tonihk00.clearplay.ui.player.LyricMove
import com.tonihk00.clearplay.ui.player.LyricRules
import com.tonihk00.clearplay.ui.player.LyricWords
import com.tonihk00.clearplay.ui.player.SyncedLyrics
import com.tonihk00.clearplay.ui.player.WordRules
import com.tonihk00.clearplay.ui.player.followLyrics
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.currentTime
import kotlinx.coroutines.test.runTest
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

/** 1.8.2: words light up at their own times, on the player's clock, without moving a letter or the line. */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
class V182LyricMotionTest {
    @get:Rule val rule = createComposeRule()

    private val example = parseLrc("[00:05.00]before\n[00:10.00]<00:10.00>Синя <00:10.60>луна<00:11.40>\n[00:14.00]<00:14.00>a <00:14.50>b\n[00:16.00]after")

    // ---------------------------------------------------------------- the rules

    @Test fun aFadeLeavesRoomForTheNextWord() {
        assertEquals(listOf(150f, 78f, 39f, 39f, 150f), listOf(400L to 1f, 120L to 1f, 60L to 1f, 120L to 2f, null to 1f).map { (gap, speed) -> WordRules.fadeMs(gap, speed) })
        assertEquals("shorter than two frames: at once", 0f, WordRules.fadeMs(60, 2f, frameMs = 16.7f))
        assertEquals("the system's animations at half length, or off", listOf(75f, 0f), listOf(.5f, 0f).map { WordRules.fadeMs(400, 1f, it) })
        assertEquals("slowed down it still ends before the next word", 78f, WordRules.fadeMs(120, 1f, 5f))
    }

    @Test fun whatEndsAWord() {
        val l = parseLrc("[00:01.00]<00:01.00>one <00:01.50>two<00:01.80> <00:01.20>(and <00:01.20>both) <00:02.90>late<00:03.20>").single()
        val w = LineWords(l, 3_000)
        assertEquals("the next word of its voice, its end, the next line", listOf(500L, 300L, 1_700L, 1_700L, 100L), w.gaps.toList())
        assertEquals(listOf(1_200L, 1_500L, 2_900L, null), listOf(1_000L, 1_200L, 1_500L, 2_900L).map { w.nextAfter(it) })
    }

    // ---------------------------------------------------------------- following playback

    @Test fun wordsAreWokenForOnTimeAndTouchNoLine() = runTest {
        for (speed in listOf(1f, 1.5f, 2f)) {
            val start = currentTime
            fun pos() = 4_000 + ((currentTime - start) * speed.toDouble()).toLong()
            val words = ArrayList<Long>(); val cues = ArrayList<Int>(); val warm = ArrayList<Long>()
            var reads = 0
            val all = example.mapIndexed { i, l -> if (l.spans.isEmpty()) null else LineWords(l, example.getOrNull(i + 1)?.timeMs) }
            followLyrics(
                PlaybackTiming(progressing = true, speed = speed), { reads++; pos() }, { cueAt(example, it) }, { cues += it.index },
                warmUp = { 350L }, onWarm = { warm += pos() },
                words = { cue, at -> words += at; all.getOrNull(cue.index)?.nextAfter(at) },
            )
            for (t in listOf(5_000L, 10_000L, 10_600L, 14_000L, 14_500L, 16_000L)) {
                val at = words.firstOrNull { it >= t } ?: error("$t never came")
                assertTrue("$t at ${speed}x was seen at $at", at - t <= 2)
            }
            assertEquals("each line once", listOf(-1, 0, 1, 2, 3), cues)
            assertEquals("one warm-up per line, also in one with words", 4, warm.size)
            listOf(5_000L, 10_000L, 14_000L, 16_000L).zip(warm).forEach { (line, at) -> assertTrue("$at before $line", (line - at) / speed in 345.0..355.0) }
            assertTrue("$reads reads", reads <= 16)
        }
    }

    @Test fun theLastLineIsSungToItsEndAndAStoppedClockLightsNothing() = runTest {
        val last = parseLrc("[00:01.00]<00:01.00>a <00:02.00>b <00:09.00>c")
        val w = LineWords(last.single(), null)
        val seen = ArrayList<Long>()
        followLyrics(PlaybackTiming(progressing = true), { currentTime }, { cueAt(last, it) }, {}, words = { c, at -> seen += at; if (c.index == 0) w.nextAfter(at) else null })
        assertEquals(9_000L, seen.last())
        seen.clear()
        followLyrics(PlaybackTiming(progressing = false), { 1_500 }, { cueAt(last, it) }, {}, words = { _, at -> seen += at; w.nextAfter(at) })
        assertEquals("paused: looked once, nothing waits", listOf(1_500L), seen)
        var reads = 0
        val job = launch { followLyrics(PlaybackTiming(progressing = true), { reads++; 1_990 }, { cueAt(last, it) }, {}, words = { _, at -> w.nextAfter(at) }) }
        testScheduler.advanceTimeBy(60_000); job.cancel()
        assertTrue("$reads reads in a stalled minute", reads in 60..160)
    }

    @Test fun theFramesBeforeAWordTouchNoWord() = runTest {
        for (speed in listOf(1f, 2f)) {
            val start = currentTime
            fun pos() = 9_000 + ((currentTime - start) * speed.toDouble()).toLong()
            val all = example.mapIndexed { i, l -> if (l.spans.isEmpty()) null else LineWords(l, example.getOrNull(i + 1)?.timeMs) }
            val seen = ArrayList<Long>(); val soon = ArrayList<Long>()
            followLyrics(PlaybackTiming(progressing = true, speed = speed), ::pos, { cueAt(example, it) }, {},
                words = { cue, at -> seen += at; all.getOrNull(cue.index)?.nextAfter(at) }, soon = { if (it > 30) 25 else 0 }, onSoon = { soon += pos() })
            for (t in listOf(10_000L, 10_600L, 14_000L, 14_500L, 16_000L)) assertTrue("$t at ${speed}x: $seen", seen.first { it >= t } - t <= 2)
            assertEquals("only before a word that is not its line's first: $soon", 2, soon.size)
            listOf(10_600L, 14_500L).zip(soon).forEach { (word, at) -> assertTrue("$at before $word", (word - at) / speed in 23.0..27.0) }
        }
    }

    @Test fun afterAPauseTheFramesBeginEarlyAndShowNothing() {
        words(at = 10_000)
        look(10_000)
        assertEquals("lit until 10150, then nothing for 70 ms: three frames early", 24L, w.lead(220))
        assertEquals("a pause that short isn't one", 0L, w.lead(175))
        assertEquals("nor does a long one need it", 0L, w.lead(600))
        after(500)
        assertFalse(w.fading)
        val before = bright(1)
        rule.runOnUiThread { w.soon() }
        repeat(2) { after(8); assertFalse(w.fading); assertEquals("nothing lights up before its time", before, bright(1)) }
        look(10_600); after(16)
        assertTrue("and then it does: ${bright(1)}", bright(1)[1] > .5f)
        after(1_000); assertFalse(w.fading)
        // Paused, or nothing left: no frames.
        look(10_610, playing = false); val at = w.beats; after(300); assertEquals(at, w.beats)
        w.on = false; assertEquals("Lines", 0L, w.lead(220))
    }

    // ---------------------------------------------------------------- brightness

    private lateinit var m: LyricMotion
    private lateinit var w: LyricWords
    private var pos = 0L

    private fun words(lines: List<LyricLine> = example, at: Long, still: Boolean = false) {
        pos = at
        rule.mainClock.autoAdvance = false
        rule.setContent {
            val scope = rememberCoroutineScope()
            m = remember { LyricMotion(lines.size, scope).also { for (i in lines.indices) { it.tops[i] = i * 100f; it.heights[i] = 100f }; it.start(cueAt(lines, at).index) } }
            w = remember { LyricWords(lines, m).also { m.onLeave = it::leave; m.onSettled = it::settled; it.start(m.active, at, still); it.setPace(1f, 1f, 8f) } }
            androidx.compose.runtime.LaunchedEffect(Unit) { w.frames { pos } }
        }
        rule.mainClock.advanceTimeByFrame()
    }

    /** What the loop does when it looks: the line first, then its words. */
    private fun look(at: Long, lines: List<LyricLine> = example, moved: Boolean = false, playing: Boolean = true) = rule.runOnUiThread {
        pos = at
        val cue = cueAt(lines, at)
        m.to(cue.index, if (moved) LyricMove(0, 120) else LyricRules.move(lines, m.active, cue, 1f, false), moved)
        w.follow(cue.index, at, cue.nextMs, playing, moved)
    }
    private fun after(ms: Long) { pos += ms; rule.mainClock.advanceTimeBy(ms) }
    private fun bright(line: Int) = List(example[line].spans.size) { w.alphaOf(line, it) }
    private fun near(want: List<Float>, got: List<Float>, why: String) = want.zip(got).forEach { (a, b) -> assertEquals("$why: $got", a, b, .012f) }

    @Test fun theExampleOfThePlan() {
        words(at = 9_000)
        assertFalse("not sung yet: a line like any other", w.own(1))
        look(10_000); after(16)
        assertTrue(bright(1)[0] < .6f && bright(1)[1] < .46f)
        after(320); near(listOf(1f, .45f), bright(1), "at 10,336")
        look(10_599); near(listOf(1f, .45f), bright(1), "at 10,599")
        look(10_600); after(48)
        assertTrue("${bright(1)}", bright(1)[0] == 1f && bright(1)[1] in .5f..0.99f)
        after(150); near(listOf(1f, 1f), bright(1), "both, until the next line")
        assertFalse("nothing draws any more", w.fading)
        look(11_400); near(listOf(1f, 1f), bright(1), "the end mark changes nothing")
        look(10_300, moved = true); near(listOf(1f, .45f), bright(1), "back: at once")
        assertFalse("and no fade is played again", w.fading)
    }

    @Test fun openedInTheMiddleTheFirstPictureIsRight() {
        words(at = 10_900)
        near(listOf(1f, 1f), bright(1), "both were sung")
    }

    @Test fun nothingFlashesWhenALineEndsEarly() {
        // The line is left while its second word was never sung.
        val lines = parseLrc("[00:10.00]<00:10.00>one <00:11.00>two <00:11.40>three\n[00:11.20]<00:11.20>next <00:11.60>line\n[00:15.00]end")
        words(lines, at = 10_000, still = true)
        fun of(line: Int) = List(lines[line].spans.size) { w.alphaOf(line, it) }
        look(11_000, lines); after(180)
        near(listOf(1f, 1f, .45f), of(0), "before")
        val waiting = m.alphaOf(1)
        look(11_200, lines)
        near(listOf(1f, 1f, .45f), of(0), "the frame of the change shows what was there")
        near(listOf(waiting, waiting), of(1), "and so does the new line")
        var dim = 1f
        repeat(24) {
            after(16)
            assertTrue("a dim word went up: ${of(0)}", !w.own(0) || of(0)[2] <= .451f)
            assertTrue("the first word fell: ${of(1)}", of(1)[0] >= waiting - .001f)
            dim = of(1)[1]
        }
        assertFalse("then it is a line like any other", w.own(0))
        assertTrue("$dim", dim <= 1f)
    }

    @Test fun aSeekInMidChangeStartsFromWhatIsShown() {
        words(at = 13_900, still = true)
        look(14_000); after(48)
        val out = bright(1); val inn = bright(2)
        look(10_100, moved = true)
        near(out, bright(1).mapIndexed { i, v -> if (i == 0) out[0] else v }, "the word that was sung stays")
        near(inn.map { it }, bright(2), "the line left behind starts from its own picture")
        after(200); near(listOf(1f, .45f), bright(1), "there")
        look(16_500, moved = true)
        assertFalse("a third line never waits", w.own(2))
    }

    @Test fun pausedNothingMovesAndTheWordBeingSungIsLit() {
        words(at = 10_000)
        look(10_610, playing = false)
        assertFalse(w.fading)
        near(listOf(1f, 1f), bright(1), "paused in a fade")
        look(10_605); after(16)
        near(listOf(1f, 1f), bright(1), "going on a few milliseconds back doesn't put it out")
        look(10_100, moved = true, playing = false); near(listOf(1f, .45f), bright(1), "a seek while paused")
    }

    @Test fun aClockThatStoppedLightsNoFurtherWord() {
        val fast = parseLrc("[00:01.00]<00:01.00>a <00:01.90>b<00:02.00> <00:01.02>(c <00:01.95>d)\n[00:05.00]x")
        words(fast, at = 1_000, still = true)
        rule.runOnUiThread { w.follow(0, 1_000, 5_000, true, true) }
        pos = 1_000 // the player stands still, the frames go on
        rule.mainClock.advanceTimeBy(500)
        assertEquals("c waits for the player's word", .45f, w.alphaOf(0, 2), .012f)
        assertFalse("and no frame is asked for meanwhile", w.fading)
    }

    // ---------------------------------------------------------------- on screen

    private var at by mutableIntStateOf(0)
    private var auto by mutableStateOf(true)
    private var direction by mutableStateOf(LayoutDirection.Ltr)

    private fun show(lines: List<LyricLine>) = rule.setContent {
        ClearPlayTheme(reduceMotion = true) {
            CompositionLocalProvider(LocalLayoutDirection provides direction) {
                androidx.compose.runtime.key(at) {
                    Box(Modifier.size(300.dp, 640.dp).background(Color.Black).testTag("box")) {
                        SyncedLyrics(lines, { at.toLong() }, playing = false, onSeek = {}, fixedPositionMs = at.toLong(), words = auto)
                    }
                }
            }
        }
    }

    private fun picture(): Array<FloatArray> {
        rule.waitForIdle()
        val p = rule.onNodeWithTag("box").captureToImage().toPixelMap()
        return Array(p.height) { y -> FloatArray(p.width) { x -> p[x, y].red } }
    }

    @Test fun everyLetterIsWhereItWasAndHasOneBrightness() {
        val texts = listOf(
            "[00:10.00]<00:10.00>Кръв <00:10.50>и сос по <00:11.00>новите маратонки, а навън е още тъмно",
            "[00:10.00]<00:10.00>Won<00:10.50>der<00:11.00>ful ÉÀÜ Żółć fjord office waffle",
            "[00:10.00]<00:10.00>أنا قلبي <00:10.50>دليلي <00:11.00>قالي حتحبي",
            "[00:10.00]<00:10.00>أنا قلبي and <00:10.50>I follow <00:11.00>قالي حتحبي",
            "[00:10.00]<00:10.00>夜空ノムコウ<00:10.50>にはもう明日が<00:11.00>待っている、そんな気がした",
            "[00:10.00]<00:10.00>love 👩‍👩‍👧‍👦 <00:10.50>love 🇧🇬 <00:11.00>tonight",
        )
        show(texts.flatMapIndexed { i, t -> parseLrc(t).map { l -> l.copy(timeMs = l.timeMs!! + i * 10_000, spans = l.spans.map { it.copy(startMs = it.startMs + i * 10_000) }) } })
        for (d in LayoutDirection.entries) {
            direction = d
            for (i in texts.indices) {
                val top = 640 * 2 * 3 / 10
                fun shot(ms: Int, words: Boolean): Array<FloatArray> { auto = words; at = 10_000 + i * 10_000 + ms; return picture() }
                val plain = shot(1_500, false)
                val all = shot(1_500, true)
                val half = shot(600, true)
                val none = shot(100, true)
                var ink = 0; var dim = 0; var lit = 0
                // The line itself: around its place, above and below half of what the next one starts at.
                for (y in top - 150 until top + 60) for (x in plain[y].indices) {
                    val a = plain[y][x]
                    assertEquals("$d ${texts[i]}: all sung is the plain line ($x, $y)", a, all[y][x], .004f)
                    if (a < .5f) continue
                    ink++
                    val h = half[y][x] / a
                    when { abs(h - 1f) < .02f -> lit++; abs(h - .45f) < .02f -> dim++; else -> error("$d ${texts[i]}: $h at $x, $y") }
                    assertTrue("a sung word went out", none[y][x] <= half[y][x] + .004f)
                }
                assertTrue("$d ${texts[i]}: $lit lit, $dim dim of $ink", lit > ink / 10 && dim > ink / 20)
            }
        }
    }

    @Test fun aWordComposesAndMeasuresNothingAndATapSeeksToTheCorrectedTime() {
        val lines = parseLrc("[00:10.00]<00:10.00>one <00:10.50>two <00:11.00>three <00:11.50>four\n[00:20.00]next")
        val seeks = ArrayList<Long>()
        var composed = 0
        var now = 10_000L
        val timing = MutableStateFlow(PlaybackTiming(progressing = true))
        var delay by mutableIntStateOf(0)
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                Box(Modifier.size(300.dp, 640.dp).background(Color.Black).testTag("box")) {
                    SyncedLyrics(lines, { now }, playing = true, onSeek = { seeks += it }, timing = timing, delayMs = delay)
                    androidx.compose.runtime.SideEffect { composed++ }
                }
            }
        }
        fun play(ms: Long) { repeat((ms / 16).toInt()) { now += 16; rule.mainClock.advanceTimeBy(16, ignoreFrameDuration = true) } }
        play(320)
        val node = rule.onNode(hasText("one two three four"))
        fun layout() = ArrayList<androidx.compose.ui.text.TextLayoutResult>().also { l -> node.fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action!!(l) }.single()
        val first = layout(); val times = composed
        play(1_600)
        assertTrue("the same layout", first.multiParagraph === layout().multiParagraph)
        assertEquals("nothing composed", times, composed)
        // Later by 150 ms: a tap goes to where the line is heard, and a screen reader has one action.
        delay = 150; play(200)
        rule.onNodeWithTag("box").captureToImage()
        rule.onNodeWithTag("box").performTouchInput { click(androidx.compose.ui.geometry.Offset(60f, height * .3f)) }
        play(400)
        assertEquals(listOf(10_150L), seeks)
        rule.runOnUiThread { node.fetchSemanticsNode().config[SemanticsActions.OnClick].action!!() }
        assertEquals(listOf(10_150L, 10_150L), seeks)
        assertEquals(LyricCue(0, 20_000), cueAt(lines, now))
    }

    @Test fun aWordNeverTakesTheColumnFromTheFinger() {
        val lines = parseLrc("[00:10.00]<00:10.00>one <00:10.50>two <00:11.00>three\n[00:20.00]next\n[00:30.00]last")
        words(lines, at = 10_000)
        rule.runOnUiThread { m.grab(); m.drag(-120f) }
        val y = m.offset(0f)
        for (t in listOf(10_500L, 11_000L)) { look(t, lines); after(200); assertEquals(y, m.offset(0f), 0f) }
        rule.runOnUiThread { m.release(320) }
        look(11_100, lines); after(1_000)
        assertEquals("nor from where it was let go", y, m.offset(0f), 0f)
    }
}
