package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.tonihk00.clearplay.player.Handoff
import com.tonihk00.clearplay.player.QueueHandoff
import com.tonihk00.clearplay.ui.player.HandoffPills
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * 1.6.7 §1: the pill tells AppRoot its height only when its animation has settled: once when it
 * has finished appearing, once (0) when it has finished leaving, never per frame. AppRoot sets
 * pages.bottom = dock + that height (+ the gap), so the pages' padding changes twice per pill.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V167PillInsetTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val app get() = ClearPlayApp.instance

    @Suppress("UNCHECKED_CAST")
    private val offerFlow get() = Handoff::class.java.getDeclaredField("_offer").apply { isAccessible = true }.get(app.handoff) as MutableStateFlow<Handoff.OfferState?>

    private fun offer(): Handoff.OfferState {
        val song = FakeServer.songs[2]
        val queue = QueueHandoff.SavedQueue(listOf(song), 0, 61_000, fiveMinutesAgo(), "Rimelight")
        return Handoff.OfferState(QueueHandoff.Offer(QueueHandoff.Kind.paused, "Rimelight desktop", song, 0, 61_000L, queue.changed), queue)
    }

    @Test fun theHeightIsReportedOnceWhenShownAndOnceWhenGoneNeverPerFrame() {
        rule.runOnUiThread { offerFlow.value = null }
        val calls = mutableListOf<Int>()
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) { HandoffPills(app.handoff, null, onError = {}, onSettledHeight = { calls += it }) }
        }
        rule.waitForIdle()
        assertEquals("nothing reported without a pill", emptyList<Int>(), calls)

        rule.mainClock.autoAdvance = false
        rule.runOnUiThread { offerFlow.value = offer() }
        // Frame by frame through the enter animation (240 ms): nothing until it has settled.
        var frames = 0
        while (calls.isEmpty() && frames < 60) { rule.mainClock.advanceTimeByFrame(); frames++ }
        assertTrue("reported only after the enter animation (${frames * 16} ms)", frames * 16 >= 240)
        val h = calls.single()
        val pill = rule.onNodeWithText("Continue", useUnmergedTree = true).fetchSemanticsNode()
        assertTrue("the height is the pill's ($h px)", h > pill.boundsInRoot.height)
        // Shown and idle: more frames, no more calls.
        repeat(30) { rule.mainClock.advanceTimeByFrame() }
        assertEquals(listOf(h), calls)

        rule.runOnUiThread { offerFlow.value = null }
        frames = 0
        while (calls.size < 2 && frames < 60) { rule.mainClock.advanceTimeByFrame(); frames++ }
        assertTrue("0 only after the exit animation (${frames * 16} ms)", frames * 16 >= 200)
        repeat(30) { rule.mainClock.advanceTimeByFrame() }
        assertEquals("exactly twice across one pill", listOf(h, 0), calls)
        rule.mainClock.autoAdvance = true
    }
}
