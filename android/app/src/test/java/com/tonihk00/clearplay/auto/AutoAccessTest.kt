package com.tonihk00.clearplay.auto

import android.os.Bundle
import android.os.Looper
import androidx.media3.common.MediaLibraryInfo
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import com.tonihk00.clearplay.player.AutoAccess
import com.tonihk00.clearplay.player.AutoAccess.Rule
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** 1.6.2 section 2: who may connect to PlaybackService's session, and with what. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AutoAccessTest {
    private val app = RuntimeEnvironment.getApplication()
    private val player = ExoPlayer.Builder(app).setLooper(Looper.getMainLooper()).build()
    private val session = MediaLibrarySession.Builder(app, player, object : MediaLibrarySession.Callback {}).setId("access-test").build()

    @After fun release() {
        session.release()
        player.release()
        AutoAccess.clear()
    }

    private fun legacy(pkg: String, trusted: Boolean) = MediaSession.ControllerInfo.createTestOnlyControllerInfo(
        pkg, 1000, 10_500, MediaSession.ControllerInfo.LEGACY_CONTROLLER_VERSION,
        MediaSession.ControllerInfo.LEGACY_CONTROLLER_INTERFACE_VERSION, trusted, Bundle.EMPTY, true,
    )

    private fun media3(pkg: String, trusted: Boolean, hints: Bundle = Bundle.EMPTY) = MediaSession.ControllerInfo.createTestOnlyControllerInfo(
        pkg, 1001, 10_501, MediaLibraryInfo.VERSION_INT, 8, trusted, hints, true,
    )

    private val notification = media3(app.packageName, true, Bundle().apply { putBoolean(MediaController.KEY_MEDIA_NOTIFICATION_CONTROLLER_FLAG, true) })

    private fun ruleOf(c: MediaSession.ControllerInfo, debuggable: Boolean = false) = AutoAccess.ruleFor(session, c, app.packageName, debuggable)

    private fun resultOf(c: MediaSession.ControllerInfo, debuggable: Boolean = false) = AutoAccess.result(session, c, ruleOf(c, debuggable))

    private val libraryCodes = listOf(
        SessionCommand.COMMAND_CODE_LIBRARY_SUBSCRIBE, SessionCommand.COMMAND_CODE_LIBRARY_UNSUBSCRIBE,
        SessionCommand.COMMAND_CODE_LIBRARY_GET_CHILDREN, SessionCommand.COMMAND_CODE_LIBRARY_GET_ITEM,
        SessionCommand.COMMAND_CODE_LIBRARY_SEARCH, SessionCommand.COMMAND_CODE_LIBRARY_GET_SEARCH_RESULT,
    )

    private fun assertFull(c: MediaSession.ControllerInfo, expected: Rule, debuggable: Boolean = false) {
        assertEquals(c.packageName, expected, ruleOf(c, debuggable))
        val r = resultOf(c, debuggable)
        assertTrue(r.isAccepted)
        assertEquals(MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS, r.availableSessionCommands)
        assertEquals(MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS, r.availablePlayerCommands)
        assertTrue(r.availablePlayerCommands.contains(Player.COMMAND_PLAY_PAUSE))
        for (code in libraryCodes + SessionCommand.COMMAND_CODE_LIBRARY_GET_LIBRARY_ROOT) assertTrue("$code", r.availableSessionCommands.contains(code))
    }

    @Test fun ownAppNotificationAutoAutomotiveAndTrustedGetEverything() {
        assertFull(media3(app.packageName, true), Rule.OwnApp)
        assertTrue(session.isMediaNotificationController(notification))
        assertFull(notification, Rule.OwnApp) // own package comes first; the notification rule is the same access
        assertFull(legacy(AutoAccess.AUTO_PACKAGE, trusted = false), Rule.AndroidAuto)
        assertFull(legacy("com.android.car.media", trusted = false), Rule.Automotive)
        assertFull(media3("com.android.car.carlauncher", trusted = false), Rule.Automotive)
        assertFull(legacy("com.example.wear", trusted = true), Rule.Trusted)
        assertFull(legacy("com.android.bluetooth", trusted = true), Rule.Trusted)
    }

    @Test fun ruleOrder() {
        assertEquals(Rule.OwnApp, AutoAccess.rule(true, true, false, false, true, false))
        assertEquals(Rule.MediaNotification, AutoAccess.rule(false, true, false, false, false, false))
        assertEquals(Rule.AndroidAuto, AutoAccess.rule(false, false, true, false, false, false))
        assertEquals(Rule.Automotive, AutoAccess.rule(false, false, false, true, false, false))
        assertEquals(Rule.Trusted, AutoAccess.rule(false, false, false, false, true, false))
        assertEquals(Rule.DebugTestApp, AutoAccess.rule(false, false, false, false, false, true))
        assertEquals(Rule.Untrusted, AutoAccess.rule(false, false, false, false, false, false))
        assertTrue(Rule.entries.filter { it != Rule.Untrusted }.all { it.full })
        assertFalse(Rule.Untrusted.full)
    }

    @Test fun untrustedGetsMedia3sUntrustedDefaultsWithoutBrowsing() {
        for (c in listOf(legacy("com.example.other", false), media3("com.example.other", false))) {
            assertEquals(Rule.Untrusted, ruleOf(c))
            val r = resultOf(c)
            assertTrue("never rejected", r.isAccepted)
            val media3Default = MediaSession.ConnectionResult.AcceptedResultBuilder(session, c).build()
            assertEquals("player: exactly Media3's untrusted defaults", media3Default.availablePlayerCommands, r.availablePlayerCommands)
            assertEquals(MediaSession.ConnectionResult.DEFAULT_UNTRUSTED_PLAYER_COMMANDS, r.availablePlayerCommands)
            assertFalse(r.availablePlayerCommands.contains(Player.COMMAND_SET_MEDIA_ITEM))
            // Nothing Media3 wouldn't give: every command we allow is in its untrusted default.
            for (cmd in r.availableSessionCommands.commands) assertTrue("$cmd", media3Default.availableSessionCommands.contains(cmd))
            assertTrue("root only, so a legacy browser still connects", r.availableSessionCommands.contains(SessionCommand.COMMAND_CODE_LIBRARY_GET_LIBRARY_ROOT))
            for (code in libraryCodes) assertFalse("no browsing or search: $code", r.availableSessionCommands.contains(code))
        }
    }

    @Test fun theTestAppCountsOnlyInDebugBuilds() {
        val testApp = legacy(AutoAccess.TEST_APP_PACKAGE, trusted = false)
        assertFull(testApp, Rule.DebugTestApp, debuggable = true)
        assertEquals(Rule.Untrusted, ruleOf(testApp, debuggable = false))
        assertEquals(Rule.Untrusted, ruleOf(legacy(AutoAccess.TEST_APP_PACKAGE + ".denied", false), debuggable = true))
    }

    @Test fun fullAccessControllersAreRememberedUntilTheyLeave() {
        val auto = legacy(AutoAccess.AUTO_PACKAGE, false)
        val other = legacy("com.example.other", false)
        AutoAccess.connected(auto, ruleOf(auto), debuggable = false)
        AutoAccess.connected(other, ruleOf(other), debuggable = false)
        assertEquals(setOf(AutoAccess.AUTO_PACKAGE), AutoAccess.fullAccessPackages())
        assertEquals(listOf(auto), AutoAccess.carControllers())
        AutoAccess.disconnected(auto)
        assertTrue(AutoAccess.fullAccessPackages().isEmpty())
        assertFalse(AutoAccess.anyCarConnected())
    }
}
