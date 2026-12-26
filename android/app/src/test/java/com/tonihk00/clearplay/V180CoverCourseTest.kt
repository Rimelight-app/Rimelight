package com.tonihk00.clearplay

import androidx.compose.animation.core.TweenSpec
import com.tonihk00.clearplay.ui.BackMotion
import com.tonihk00.clearplay.ui.shell.CoverCourse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** 1.8.0 (test 1b): the one movement of an album that opens from a grid, which the page's fade, the cover and its corners all follow. */
class V180CoverCourseTest {
    /** A frame at 120 Hz, as NavHost's fraction of the time. */
    private val frame = 1000f / 120 / BackMotion.MS
    private fun frames(from: Float, to: Float = 1f) = generateSequence(from) { it + frame }.takeWhile { it < to }.toList() + to
    /** What an animation with this spec shows, asked as Compose does (with a look a millisecond back). */
    private fun CoverCourse.follower() = (join<Float>() as TweenSpec<Float>).let { t -> { sinceItBegan: Float ->
        t.easing.transform((sinceItBegan * BackMotion.MS / t.durationMillis).coerceIn(0f, 1f))
    } }

    private fun assertEases(what: String, way: List<Float>) {
        assertEquals("$what ends", 1f, way.last(), 0.0001f)
        way.zipWithNext().forEach { (a, b) -> assertTrue("$what goes on: $way", b >= a) }
        assertTrue("$what: no leap at the start: $way", way.first() < 0.2f)
        way.zipWithNext().forEach { (a, b) -> assertTrue("$what: no leap: $way", b - a < 0.2f) }
    }

    @Test fun theSlowFirstFrameIsLeftOut() {
        val c = CoverCourse()
        assertEquals(0f, c.at(0f), 0f)
        c.ready()
        // Composing the page took 70 ms, which NavHost counted.
        assertEquals("nothing moves before the cover does", 0f, c.at(0.23f), 0f)
        assertEases("the fade", frames(0.23f + frame).map(c::at))
    }

    @Test fun whatIsUnderWayAlreadyMovesInTheNextFrame() {
        val c = CoverCourse()
        c.at(0f); c.ready(running = true)
        val cover = c.follower()
        val way = frames(frame).map { f -> c.at(f).also { assertEquals("together at $f", it, cover(f), 0.02f) } }
        assertTrue("it moves: $way", way.first() > 0f)
        assertEases("the fade", way)
    }

    @Test fun whatJoinsInMovesWithTheRest() {
        val c = CoverCourse()
        c.at(0f); c.ready()
        val early = c.follower()
        c.at(0.23f); c.ready()
        val cover = c.follower()
        assertEquals(0f, cover(0f), 0f)
        frames(0.23f + frame).forEach { f -> assertEquals("at $f", c.at(f), cover(f - 0.23f), 0.02f); assertEquals("at $f", c.at(f), early(f), 0.02f) }
    }

    @Test fun withoutTheCoverThePagesGoOn() {
        val c = CoverCourse()
        val way = (listOf(0f) + frames(0.2f)).map(c::at)
        assertTrue("it waits a moment: $way", way.take(3).all { it == 0f })
        assertEases("the fade", way.drop(3))
        // A cover that comes later still goes its whole way, and arrives with the rest.
        val late = CoverCourse()
        (listOf(0f) + frames(0.2f, 0.4f)).forEach(late::at)
        assertTrue(late.at(0.4f) > 0.2f)
        val cover = late.follower()
        assertEquals(0f, cover(0f), 0f)
        val rest = frames(0.4f + frame).map { f -> late.at(f); cover(f - 0.4f) }
        assertEquals(1f, rest.last(), 0.0001f)
        (listOf(0f) + rest).zipWithNext().forEach { (a, b) -> assertTrue("no leap: $rest", b - a in 0f..0.25f) }
    }

    @Test fun aLookBackIsNoFrame() {
        val c = CoverCourse()
        val ms = 1f / BackMotion.MS
        repeat(20) { c.at(0.1f); c.at(0.1f - ms); c.at(0.1f) }
        assertEquals("one frame waited", 0f, c.at(0.13f), 0f)
        c.ready()
        assertEquals(0f, c.at(0.16f), 0f)
        assertTrue(c.at(0.19f) > 0f)
    }

    @Test fun itFollowsTheFingerAndEasesTheRest() {
        var down = true
        val c = CoverCourse({ down })
        c.at(0f); c.ready()
        val cover = c.follower()
        // The finger's first steps are small.
        assertEquals(0f, c.at(0.004f), 0f)
        listOf(0.008f, 0.1f, 0.3f, 0.2f, 0.5f).forEach { f -> assertEquals(f, c.at(f), 0.005f); assertEquals(f, cover(f), 0.005f) }
        down = false
        val rest = frames(0.5f + frame).map { f -> c.at(f).also { assertEquals("together at $f", it, cover(f), 0.02f) } }
        assertEquals(1f, rest.last(), 0.0001f)
        (listOf(0.5f) + rest).zipWithNext().forEach { (a, b) -> assertTrue("on from where the finger was, without a leap: $rest", b - a in -0.0001f..0.06f) }
    }

    @Test fun calledOffItGoesBackToItsStart() {
        var down = true
        val c = CoverCourse({ down })
        c.at(0f); c.ready(); c.at(0.02f)
        listOf(0.2f, 0.4f).forEach(c::at)
        down = false
        val way = generateSequence(0.4f - frame) { it - frame }.takeWhile { it > 0f }.toList().plus(0f).map(c::at)
        assertEquals(0f, way.last(), 0f)
        way.zipWithNext().forEach { (a, b) -> assertTrue("only back: $way", b <= a) }
    }
}
