package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.player.SeekBar
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.7.3 (U3): a drag on the seek bar belongs to the playing it began on, and accessibility can seek. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V173SeekTest {
    @get:Rule val rule = createComposeRule()
    private val seeks = ArrayList<Long>()
    private var starts by mutableIntStateOf(1)
    private var duration by mutableLongStateOf(200_000L)
    private var target by mutableStateOf("a")
    private var at = 40_000L

    private fun show() = rule.setContent {
        ClearPlayTheme(reduceMotion = true) {
            Box(Modifier.padding(40.dp)) {
                val who = target
                SeekBar({ at }, duration, playing = false, songKey = "same#$starts", onSeek = { seeks += it; at = it; heard += who }, modifier = Modifier.width(300.dp))
            }
        }
    }
    private val heard = ArrayList<String>()
    private val bar get() = rule.onNodeWithContentDescription("Song position")
    private fun state() = bar.fetchSemanticsNode().config[SemanticsProperties.StateDescription]

    @Test fun aDragSeeksOnceAndACancelledOneDoesNot() {
        show()
        bar.performTouchInput { down(centerLeft); moveTo(center); moveTo(Offset(width * .75f, centerY)); up() }
        assertEquals(1, seeks.size); assertEquals(150_000f, seeks[0].toFloat(), 1_500f)
        bar.performTouchInput { down(centerLeft); moveTo(center); cancel() }
        assertEquals(1, seeks.size)
        bar.performTouchInput { click(center) }
        assertEquals(2, seeks.size); assertEquals(100_000f, seeks[1].toFloat(), 1_500f)
    }

    @Test fun anotherSongOfTheSameLengthUnderTheFingerEndsTheDrag() {
        show()
        bar.performTouchInput { down(centerLeft); moveTo(center); moveTo(Offset(width * .8f, centerY)) }
        at = 0; starts++ ; rule.waitForIdle()
        bar.performTouchInput { up() }
        assertTrue("no seek in the new song: $seeks", seeks.isEmpty())
        rule.onAllNodesWithText("2:40").assertCountEquals(0)
        bar.performTouchInput { down(centerLeft); moveTo(center); moveTo(Offset(width * .5f, centerY)); up() }
        assertEquals("the next drag works", 1, seeks.size)
    }

    @Test fun theLatestCallbackIsUsed() {
        show(); target = "b"; rule.waitForIdle()
        bar.performTouchInput { click(center) }
        assertEquals(listOf("b"), heard)
    }

    @Test fun accessibilityReadsAndSetsIt() {
        show()
        assertEquals("0:30 of 3:20", state())
        bar.assertHeightIsAtLeast(48.dp)
        bar.performSemanticsAction(SemanticsActions.SetProgress) { it(200_000f) }
        assertEquals(listOf(200_000L), seeks)
        at = 0; starts++; rule.waitForIdle()
        bar.requestFocus()
        bar.performKeyInput { pressKey(Key.DirectionRight) }
        assertEquals(5_000L, seeks.last())
        bar.performKeyInput { pressKey(Key.DirectionLeft); pressKey(Key.DirectionLeft) }
        assertEquals("not before the start", 0L, seeks.last())
    }

    @Test fun anUnknownLengthCannotBeSeeked() {
        duration = 0; show()
        bar.assertIsNotEnabled()
        bar.performTouchInput { click(center) }
        bar.performTouchInput { down(centerLeft); moveTo(center); up() }
        assertTrue(seeks.isEmpty())
    }
}
