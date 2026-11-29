package com.tonihk00.clearplay.player

import android.util.Log
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionCommand
import androidx.media3.session.SessionCommands
import java.util.concurrent.ConcurrentHashMap

/**
 * Who may use PlaybackService's media session, decided when a controller connects
 * (LibraryCallback.onConnectAsync). Media3 1.11 decides this by itself when the callback isn't
 * overridden; this keeps its rules and only names who gets everything:
 *
 * - Full access (all player and library commands, as Media3 gives a trusted controller): this
 *   app, the media notification, Android Auto, Android Automotive, any controller Android trusts
 *   (system apps, apps with notification access), and in debug builds the fake-Auto test app.
 * - Everyone else: exactly Media3's untrusted defaults for the player (read only: what is playing),
 *   and of the library only the root (so a legacy MediaBrowserCompat still connects and gets the
 *   session token) — no browsing, no search. Never rejected.
 */
@UnstableApi
object AutoAccess {
    const val TAG = "RimelightAuto"
    const val AUTO_PACKAGE = "com.google.android.projection.gearhead"

    /** android/tools/autotest's "allowed" build. Counts as allowed in debug builds only. */
    const val TEST_APP_PACKAGE = "com.tonihk00.clearplay.autotest"

    enum class Rule(val full: Boolean) {
        OwnApp(true), MediaNotification(true), AndroidAuto(true), Automotive(true), Trusted(true), DebugTestApp(true), Untrusted(false),
    }

    /** The first rule that matches, in this order. */
    fun rule(
        ownApp: Boolean,
        mediaNotification: Boolean,
        androidAuto: Boolean,
        automotive: Boolean,
        trusted: Boolean,
        debugTestApp: Boolean,
    ): Rule = when {
        ownApp -> Rule.OwnApp
        mediaNotification -> Rule.MediaNotification
        androidAuto -> Rule.AndroidAuto
        automotive -> Rule.Automotive
        trusted -> Rule.Trusted
        debugTestApp -> Rule.DebugTestApp
        else -> Rule.Untrusted
    }

    fun ruleFor(session: MediaSession, c: MediaSession.ControllerInfo, ownPackage: String, debuggable: Boolean): Rule = rule(
        ownApp = c.packageName == ownPackage,
        mediaNotification = session.isMediaNotificationController(c),
        androidAuto = session.isAutoCompanionController(c),
        automotive = session.isAutomotiveController(c),
        trusted = c.isTrusted,
        debugTestApp = debuggable && c.packageName == TEST_APP_PACKAGE,
    )

    /** Untrusted controllers: Media3's untrusted session commands plus the library root only. */
    val LIMITED_SESSION_COMMANDS: SessionCommands =
        MediaSession.ConnectionResult.DEFAULT_UNTRUSTED_SESSION_COMMANDS.buildUpon()
            .add(SessionCommand.COMMAND_CODE_LIBRARY_GET_LIBRARY_ROOT)
            .build()

    fun result(session: MediaSession, c: MediaSession.ControllerInfo, rule: Rule): MediaSession.ConnectionResult {
        val b = MediaSession.ConnectionResult.AcceptedResultBuilder(session, c)
        return if (rule.full) {
            b.setAvailableSessionCommands(MediaSession.ConnectionResult.DEFAULT_SESSION_AND_LIBRARY_COMMANDS)
                .setAvailablePlayerCommands(MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS)
                .build()
        } else {
            b.setAvailableSessionCommands(LIMITED_SESSION_COMMANDS)
                .setAvailablePlayerCommands(MediaSession.ConnectionResult.DEFAULT_UNTRUSTED_PLAYER_COMMANDS)
                .build()
        }
    }

    /**
     * Controllers that connected with full access and haven't disconnected, by package. Read by
     * CoverProvider (who may read covers) and PlaybackService (who hears about playback errors).
     * Legacy browsers (Android Auto) aren't in MediaSession.connectedControllers, so they are kept here.
     */
    private val full = ConcurrentHashMap<String, Pair<Rule, MediaSession.ControllerInfo>>()

    fun connected(c: MediaSession.ControllerInfo, rule: Rule, debuggable: Boolean) {
        if (debuggable) Log.d(TAG, "connect ${c.packageName} (uid ${c.uid}, ${if (c.controllerVersion == MediaSession.ControllerInfo.LEGACY_CONTROLLER_VERSION) "legacy" else "media3"}, trusted ${c.isTrusted}): rule $rule → ${if (rule.full) "full access" else "limited"}")
        if (rule.full) full[c.packageName] = rule to c
    }

    fun disconnected(c: MediaSession.ControllerInfo) {
        full.remove(c.packageName)?.let { (rule, known) -> if (known != c) full[c.packageName] = rule to known }
    }

    /** Packages connected with full access now. */
    fun fullAccessPackages(): Set<String> = full.keys.toSet()

    /** Android Auto / Automotive (and the debug test app) controllers connected now. */
    fun carControllers(): List<MediaSession.ControllerInfo> =
        full.values.filter { (rule, _) -> rule == Rule.AndroidAuto || rule == Rule.Automotive || rule == Rule.DebugTestApp }.map { it.second }

    fun anyCarConnected(): Boolean = carControllers().isNotEmpty()

    /** Forget everyone (the service is gone). */
    fun clear() = full.clear()
}
