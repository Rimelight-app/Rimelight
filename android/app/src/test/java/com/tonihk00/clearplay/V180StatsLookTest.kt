package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.text.TextLayoutResult
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs
import kotlin.math.roundToInt

/** Statistics: the rounded corners of what can be tapped cut the bars' ends and the first digit of an album's plays (also in 1.7.3). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class V180StatsLookTest : V180App() {
    private fun open() {
        nd.songs = listOf(nd.songs.first().copy(playCount = 88))
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        goTo("Stats"); await("the numbers") { sees("Top artists") }; settle(3_000)
    }

    /** The screen as it is drawn; the page's part of it stays clear of the tab bar. */
    private fun screen(): Bitmap {
        val v = rule.activity.window.decorView
        return Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888).also { b -> rule.runOnUiThread { v.draw(android.graphics.Canvas(b)) } }
    }
    private fun light(c: Int) = (Color.red(c) + Color.green(c) + Color.blue(c)) / 3
    private fun Bitmap.ink(r: Rect): Int { var n = 0; for (y in r.top until r.bottom) for (x in r.left until r.right) n += light(getPixel(x, y)); return n }

    @Test fun theDigitsOfAnAlbumsPlaysAreWhole() {
        open()
        val on = hasText("88 plays")
        repeat(8) {
            if (rule.onAllNodes(on, useUnmergedTree = true).fetchSemanticsNodes().any { it.boundsInRoot.height > 0 && it.boundsInRoot.bottom < 1_700 }) return@repeat
            rule.onAllNodes(scrolling).onLast().performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 200f) }; settle()
        }
        val text = rule.onAllNodes(on, useUnmergedTree = true).onLast().fetchSemanticsNode()
        val layouts = ArrayList<TextLayoutResult>()
        rule.runOnUiThread { text.config[SemanticsActions.GetTextLayoutResult].action!!(layouts) }
        val s = screen()
        val (first, second) = listOf(0, 1).map { i ->
            val g = layouts.single().getBoundingBox(i); val at = text.positionInRoot
            s.ink(Rect((at.x + g.left).roundToInt(), (at.y + g.top).roundToInt(), (at.x + g.right).roundToInt(), (at.y + g.bottom).roundToInt()))
        }
        assertTrue("the two eights are drawn alike: $first, $second", abs(first - second) < second * .04)
    }

    @Test fun aBarIsRoundAtBothItsEdges() {
        open()
        val row = rule.onAllNodes(hasText(nd.songs.single().artist!!), useUnmergedTree = true).onFirst().fetchSemanticsNode() // (Top artists stand first)
        val s = screen()
        // From the name down: the bar is the first run of light lines below it, 4 dp high.
        val x = row.boundsInRoot.left.toInt()
        val mid = x + 200
        val top = (row.boundsInRoot.bottom.toInt() until s.height).first { light(s.getPixel(mid, it)) > 150 }
        val lines = (top until top + 40).takeWhile { light(s.getPixel(mid, it)) > 150 }
        fun begins(y: Int) = (x until mid).first { light(s.getPixel(it, y)) > 150 } - x
        assertEquals("4 dp", 12, lines.size)
        assertTrue("as far in at the top as at the bottom: ${lines.map(::begins)}", abs(begins(lines.first()) - begins(lines.last())) <= 1)
    }
}
