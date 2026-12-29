package com.tonihk00.clearplay

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProviderInfo
import android.content.ComponentName
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.captureRoboImage
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import androidx.test.ext.junit.runners.AndroidJUnit4

import com.tonihk00.clearplay.player.Handoff
import com.tonihk00.clearplay.player.QueueHandoff
import com.tonihk00.clearplay.ui.shell.AppRoot
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import com.tonihk00.clearplay.widget.RimelightWidgetWide
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * 1.6.7 §1: while the Continue pill shows ("Paused on Rimelight desktop … Continue"), every page
 * still scrolls far enough that its last row is fully above the pill and can be tapped. The whole
 * app (AppRoot) is drawn, signed in to the fake server, with an offer set on the real Handoff.
 * Also the 1.6.1 regression the old comment in AppRoot guards: the pill appearing or leaving
 * while a page slides in or while a back gesture is under way must not break Back or the tabs.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V167ContinueBarTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val app get() = ClearPlayApp.instance

    @Suppress("UNCHECKED_CAST")
    private val offerFlow get() = Handoff::class.java.getDeclaredField("_offer").apply { isAccessible = true }.get(app.handoff) as MutableStateFlow<Handoff.OfferState?>

    @Before fun setUp() {
        // Signed in to the fake server, set directly (as V165WidgetTest does: the DataStore the
        // session normally comes from can be left unusable by an earlier test in the same JVM).
        ClearPlayApp::class.java.getDeclaredField("session").apply { isAccessible = true }
            .set(app, MutableStateFlow<Session>(Session.Active(FakeServer.client)))
    }

    private fun showOffer() {
        val song = FakeServer.songs[2]
        val queue = QueueHandoff.SavedQueue(listOf(song), 0, 61_000, fiveMinutesAgo(), "Rimelight")
        val offer = QueueHandoff.Offer(QueueHandoff.Kind.paused, "Rimelight desktop", song, 0, 61_000L, queue.changed)
        rule.runOnUiThread { offerFlow.value = Handoff.OfferState(offer, queue) }
    }

    private fun hideOffer() = rule.runOnUiThread { offerFlow.value = null }

    private fun settle(ms: Long = 1_500) {
        rule.mainClock.advanceTimeBy(ms)
        rule.waitForIdle()
    }

    private fun start() {
        rule.setContent { ClearPlayTheme(reduceMotion = false) { AppRoot() } }
        settle(3_000)
        rule.waitUntil(10_000) { rule.onAllNodesWithText("Settings").fetchSemanticsNodes().isNotEmpty() }
    }

    /** The bottom tab called [label] (the lowest node with that text). */
    private fun tab(label: String): SemanticsNodeInteraction {
        val nodes = rule.onAllNodesWithText(label).fetchSemanticsNodes()
        val i = nodes.indices.maxBy { nodes[it].boundsInRoot.top }
        return rule.onAllNodesWithText(label)[i]
    }

    private fun bounds(text: String): Rect = rule.onNodeWithText(text).fetchSemanticsNode().boundsInRoot

    /** The pill's top edge: its text, its button and its × are inside it, 6 dp below its top. */
    private fun pillTop(): Float {
        val inner = listOf(
            rule.onNodeWithText("Paused on Rimelight desktop", substring = true, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.top,
            rule.onNodeWithText("Continue", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.top,
        ).min()
        return inner - 6f * rule.density.density
    }

    /** Scrolls the page's scrolling column all the way down. */
    private fun scrollToEnd() {
        repeat(3) {
            rule.onAllNodes(hasScrollAction()).fetchSemanticsNodes().indices.forEach { i ->
                runCatching { rule.onAllNodes(hasScrollAction())[i].performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 100_000f) } }
            }
            settle(600)
        }
    }

    private fun assertAbovePill(rowText: String) {
        val row = bounds(rowText)
        val top = pillTop()
        assertTrue("\"$rowText\" ends at ${row.bottom}, the pill starts at $top: the pill covers it", row.bottom <= top + 0.5f)
    }

    @Test fun settingsLastRowIsAboveThePillAndTappable() {
        start()
        tab("Settings").performClick()
        settle()
        showOffer()
        settle(2_000)
        scrollToEnd()
        assertAbovePill("About Rimelight")
        rule.onRoot().captureRoboImage("build/screens/v167-settings-end-pill.png")
        // A real tap at the row's centre (not a semantics click): the About window opens.
        rule.onNodeWithText("About Rimelight").performTouchInput { click(center) }
        settle()
        assertEquals("About opened", 1, rule.onAllNodesWithText("View on GitHub").fetchSemanticsNodes().size)
    }

    @Test fun widgetEditorLastRowIsAboveThePill() {
        val mgr = shadowOf(AppWidgetManager.getInstance(app))
        val cn = ComponentName(app, RimelightWidgetWide::class.java)
        mgr.addInstalledProvider(AppWidgetProviderInfo().apply { provider = cn })
        mgr.bindAppWidgetId(41, cn)
        start()
        tab("Settings").performClick()
        settle()
        rule.onNodeWithText("Appearance").performClick()
        settle(2_000)
        scrollToEnd()
        rule.onNodeWithText("Widget").performClick()
        settle(2_000)
        // The page lists the placed widget; open its editor.
        val rows = rule.onAllNodesWithText("Wide", substring = true).fetchSemanticsNodes()
        assertTrue("the placed widget is listed", rows.isNotEmpty())
        rule.onAllNodesWithText("Wide", substring = true)[rows.indices.maxBy { rows[it].boundsInRoot.top }].performClick()
        settle(2_000)
        showOffer()
        settle(2_000)
        scrollToEnd()
        assertAbovePill("Reset to default")
    }

    @Test fun thePillDuringAPageTransitionLeavesBackAndTabsWorking() {
        start()
        tab("Settings").performClick()
        settle()
        scrollToEnd()
        rule.mainClock.autoAdvance = false
        rule.onNodeWithText("Storage and backup").performClick()
        // Mid-slide: the pill appears; a few frames later it goes again, still mid-slide.
        rule.mainClock.advanceTimeBy(80)
        showOffer()
        rule.mainClock.advanceTimeBy(120)
        hideOffer()
        rule.mainClock.advanceTimeBy(64)
        showOffer()
        rule.mainClock.autoAdvance = true
        settle(2_000)
        assertEquals("the storage page opened (Settings is gone)", 0, rule.onAllNodesWithText("About Rimelight").fetchSemanticsNodes().size)
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        settle(2_000)
        assertEquals("Back returned to Settings", 1, rule.onAllNodesWithText("About Rimelight").fetchSemanticsNodes().size)
        tab("Library").performClick()
        settle(2_000)
        assertEquals("the Library tab works", 0, rule.onAllNodesWithText("About Rimelight").fetchSemanticsNodes().size)
        tab("Settings").performClick()
        settle(2_000)
        assertEquals("the Settings tab works", 1, rule.onAllNodesWithText("About Rimelight").fetchSemanticsNodes().size)
    }

    @Test fun thePillDuringAPredictiveBackLeavesBackAndTabsWorking() {
        start()
        tab("Settings").performClick()
        settle()
        scrollToEnd()
        rule.onNodeWithText("Storage and backup").performClick()
        settle(2_000)
        // The back swipe is under way (finger down, half across) when the pill shows, then leaves.
        rule.runOnUiThread {
            val d = rule.activity.onBackPressedDispatcher
            d.dispatchOnBackStarted(BackEventCompat(10f, 900f, 0f, BackEventCompat.EDGE_LEFT))
            d.dispatchOnBackProgressed(BackEventCompat(200f, 900f, 0.4f, BackEventCompat.EDGE_LEFT))
        }
        settle(300)
        showOffer()
        settle(1_200)
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.dispatchOnBackProgressed(BackEventCompat(300f, 900f, 0.6f, BackEventCompat.EDGE_LEFT)) }
        hideOffer()
        settle(300)
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        settle(2_000)
        assertEquals("the swipe went back to Settings", 1, rule.onAllNodesWithText("About Rimelight").fetchSemanticsNodes().size)
        // And plain Back / the tabs still work after it.
        rule.onNodeWithText("Storage and backup").performClick()
        settle(2_000)
        showOffer()
        settle(2_000)
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        settle(2_000)
        assertEquals("Back works again", 1, rule.onAllNodesWithText("About Rimelight").fetchSemanticsNodes().size)
        tab("Library").performClick()
        settle(2_000)
        assertEquals("the Library tab works", 0, rule.onAllNodesWithText("About Rimelight").fetchSemanticsNodes().size)
    }
}

/** The offer's server time: always "5 min ago" on the pill (a fixed date would age with the clock). */
internal fun fiveMinutesAgo(): String = java.time.Instant.now().minusSeconds(300).truncatedTo(java.time.temporal.ChronoUnit.SECONDS).toString()
