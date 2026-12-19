package com.tonihk00.clearplay

import com.tonihk00.clearplay.ui.liquid.PageHoldMs
import com.tonihk00.clearplay.ui.liquid.PageMotion
import com.tonihk00.clearplay.ui.liquid.PageSettleMs
import com.tonihk00.clearplay.ui.liquid.PageUnshareMs
import android.os.Looper
import androidx.compose.runtime.snapshots.Snapshot
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Liquid Glass page sharing (PageMotion): the page stops sharing one full-screen input with the
 * glass from a finger's down or any scroll until it has been still for PageSettleMs, and shares
 * again once a finger has been held still for PageHoldMs (a long press opens a menu over a still page).
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PageMotionTest {
    private fun TestScope.motion() = PageMotion(backgroundScope) { testScheduler.currentTime }

    /**
     * PageMotion writes Compose state outside a composition. Deliver those writes' apply
     * notifications and run what they posted on the main looper before Robolectric resets it:
     * left pending, they stalled Compose's global snapshot dispatch for the UI tests that ran
     * later in the same sandbox (V164LiveCoverUiTest never recomposed after its settings changed).
     */
    @After fun drainSnapshotWrites() {
        Snapshot.sendApplyNotifications()
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun TestScope.wait(ms: Long) {
        advanceTimeBy(ms)
        runCurrent()
    }

    @Test fun stillPageShares() = runTest {
        assertFalse(motion().moving)
    }

    @Test fun scrollStopsSharingUntilSettled() = runTest {
        val m = motion()
        m.step()
        runCurrent()
        assertTrue(m.moving)
        // A fling keeps stepping: each step restarts the settle time.
        repeat(10) { wait(100); m.step() }
        wait(PageSettleMs - 50)
        assertTrue(m.moving)
        wait(100)
        assertFalse(m.moving)
    }

    @Test fun downStopsSharingBeforeTheScroll() = runTest {
        val m = motion()
        m.down()
        runCurrent()
        assertTrue("switched while the page is still idle", m.moving)
        wait(30); m.step()
        wait(500); m.step()
        m.up()
        wait(PageSettleMs - 50)
        assertTrue(m.moving)
        wait(100)
        assertFalse(m.moving)
    }

    @Test fun heldFingerSharesForTheLongPressMenu() = runTest {
        val m = motion()
        m.down()
        wait(PageHoldMs - 20)
        assertTrue(m.moving)
        wait(40)
        assertFalse("a long press shares again before its menu opens", m.moving)
        wait(600)
        m.up()
        runCurrent()
        assertFalse("lifting after a long press keeps sharing", m.moving)
    }

    @Test fun tapSettlesAfterLifting() = runTest {
        val m = motion()
        m.down()
        wait(70)
        m.up()
        wait(PageSettleMs - 50)
        assertTrue("a tap's page change runs unshared", m.moving)
        wait(100)
        assertFalse(m.moving)
    }

    @Test fun dragAfterAHoldStopsSharingAgain() = runTest {
        val m = motion()
        m.down()
        wait(PageHoldMs + 50)
        assertFalse(m.moving)
        m.step()
        runCurrent()
        assertTrue(m.moving)
        wait(400)
        assertTrue("still while the finger stays down", m.moving)
        m.up()
        wait(PageSettleMs + 50)
        assertFalse(m.moving)
    }

    // Sharing (PageMotion.shared): only while glass moves over the still page.

    @Test fun stillPageDoesNotShare() = runTest {
        val m = motion()
        wait(5_000)
        assertFalse(m.shared)
    }

    @Test fun scrollingNeverShares() = runTest {
        val m = motion()
        m.down(); runCurrent()
        wait(30); m.step()
        repeat(20) { wait(50); m.step(); assertFalse("shared mid-scroll", m.shared) }
        m.up()
        wait(PageSettleMs + PageUnshareMs + 100)
        assertFalse(m.shared)
    }

    @Test fun longPressSharesUntilLiftedAndUnsharesLater() = runTest {
        val m = motion()
        m.down(); runCurrent()
        wait(PageHoldMs - 20)
        assertFalse(m.shared)
        wait(40)
        assertTrue("held still for a long press", m.shared)
        m.up(); runCurrent()
        wait(PageUnshareMs - 50)
        assertTrue(m.shared)
        wait(100)
        assertFalse(m.shared)
    }

    @Test fun aMenuKeepsSharingAfterTheLongPress() = runTest {
        val m = motion()
        m.down(); runCurrent()
        wait(PageHoldMs + 20)
        m.overlay(true)
        m.up()
        wait(5_000)
        assertTrue("the menu is still over the page", m.shared)
        m.overlay(false)
        wait(PageUnshareMs + 50)
        assertFalse(m.shared)
    }

    @Test fun dockFingerSharesAtOnce() = runTest {
        val m = motion()
        m.dock(true); runCurrent()
        assertTrue(m.shared)
        wait(3_000)
        assertTrue(m.shared)
        m.dock(false)
        wait(PageUnshareMs - 50)
        assertTrue("the lens settles over a shared page", m.shared)
        m.dock(true); runCurrent()
        m.dock(false)
        wait(PageUnshareMs + 50)
        assertFalse(m.shared)
    }
}
