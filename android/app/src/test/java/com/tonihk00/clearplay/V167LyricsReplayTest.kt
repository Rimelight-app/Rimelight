package com.tonihk00.clearplay

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.shell.AppRoot
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.guava.await
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.util.concurrent.atomic.AtomicInteger

/**
 * 1.6.7 §2: the lyrics are asked for again every time a song starts, also when it is the same song
 * (played again from its list, repeat-one): a change on the server since it started then shows.
 * Not on pause/resume or a seek. The whole app (AppRoot) runs over a real ExoPlayer behind an
 * in-process MediaSession and the app's own PlayerConnection; the fake server's lyrics answer
 * changes between the two starts.
 */
@UnstableApi
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V167LyricsReplayTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val app get() = ClearPlayApp.instance
    private val asked = AtomicInteger(0)
    @Volatile private var words = "Old words on the server"
    private val song = FakeServer.songs[0]
    private lateinit var exo: ExoPlayer
    private lateinit var session: MediaSession
    private lateinit var conn: PlayerConnection
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var original: PlayerConnection

    private fun lyricsJson(text: String) =
        """{"subsonic-response":{"status":"ok","version":"1.16.1","type":"navidrome","openSubsonic":true,""" +
            """"lyricsList":{"structuredLyrics":[{"displayArtist":"${song.artist}","displayTitle":"${song.title}","lang":"xxx","synced":false,"line":[{"value":"$text"}]}]}}}"""

    @Before fun setUp() {
        val client = FakeServer.faultyClient { endpoint, _ ->
            if (endpoint == "getLyricsBySongId") { asked.incrementAndGet(); 200 to lyricsJson(words) } else null
        }
        ClearPlayApp::class.java.getDeclaredField("session").apply { isAccessible = true }
            .set(app, MutableStateFlow<Session>(Session.Active(client)))
        // What the screens read (lazy; online-only under Robolectric's network): the fake server.
        ClearPlayApp::class.java.getDeclaredField("library\$delegate").apply { isAccessible = true }
            .set(app, lazyOf(MutableStateFlow<com.tonihk00.clearplay.data.api.MusicLibrary?>(client)))
        exo = ExoPlayer.Builder(app).setLooper(Looper.getMainLooper()).build()
        session = MediaSession.Builder(app, exo).setId("v167-lyrics-${System.nanoTime()}").build()
        original = app.player
        conn = PlayerConnection(app, scope, { client }, buildController = {
            MediaController.Builder(app, session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync().await()
        })
        setPlayer(conn)
        conn.connect()
    }

    @After fun tearDown() {
        setPlayer(original)
        scope.cancel()
        session.release()
        exo.release()
    }

    /** ClearPlayApp.player has a private setter: the test's player goes in by reflection. */
    private fun setPlayer(p: PlayerConnection) =
        ClearPlayApp::class.java.getDeclaredField("player").apply { isAccessible = true }.set(app, p)

    private fun settle(ms: Long = 1_500) {
        rule.mainClock.advanceTimeBy(ms)
        rule.waitForIdle()
    }

    /** Advances the clock (and with it the player's looper) until [cond] holds; fails after [ms]. */
    private fun waitFor(ms: Long, cond: () -> Boolean) {
        var t = 0L
        while (!cond()) {
            check(t < ms) { "still not true after $ms ms" }
            settle(100); t += 100
        }
    }

    /**
     * The server's answer is read on IO threads, on real time, not on the test clock (run 3: a slow CI moment
     * showed the new words only after the check). Advances the clock a frame at a time until [cond] holds,
     * for at most [ms] of real time.
     */
    private fun waitReal(ms: Long = 10_000, cond: () -> Boolean) {
        val end = System.nanoTime() + ms * 1_000_000
        while (!cond()) {
            check(System.nanoTime() < end) { "still not true after $ms ms of real time" }
            Thread.sleep(10)
            settle(16)
        }
    }

    private fun shows(text: String) = rule.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()

    /** Plays [song] from its list (the album page's tap), waits until the player has it. */
    private fun playSong() {
        rule.runOnUiThread { conn.play(listOf(song)) }
        waitFor(10_000) { conn.state.value.current?.id == song.id }
        settle()
    }

    /** The app, the song playing, the full player open on its lyrics: the first answer shows. */
    private fun startOnLyrics() {
        rule.setContent { ClearPlayTheme(reduceMotion = true) { AppRoot() } }
        settle(3_000)
        waitFor(10_000) { conn.isConnected }
        playSong()
        waitFor(10_000) { asked.get() >= 1 }
        settle()
        // The mini player's title opens the full player; then its Lyrics panel.
        rule.onAllNodesWithText(song.title)[0].performClick()
        settle()
        waitFor(5_000) { rule.onAllNodesWithContentDescription("Lyrics").fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithContentDescription("Lyrics").performClick()
        settle()
        waitReal { shows("Old words on the server") }
        assertTrue("the first answer shows", shows("Old words on the server"))
        assertEquals(1, asked.get())
    }

    @Test fun theSameSongStartedAgainShowsTheServersNewLyrics() {
        startOnLyrics()
        words = "New words on the server"
        playSong()
        waitFor(5_000) { asked.get() >= 2 }
        settle()
        waitReal { shows("New words on the server") }
        assertEquals("asked again for the restarted song", 2, asked.get())
        assertTrue("the new answer shows", shows("New words on the server"))
    }

    @Test fun theSameSongRestartedNeverShowsLoadingInBetween() {
        startOnLyrics()
        words = "New words on the server"
        rule.mainClock.autoAdvance = false
        rule.runOnUiThread { conn.play(listOf(song)) }
        // Frame by frame until the new words show: the old ones stay on screen meanwhile. The answer comes on
        // real time (IO threads): at least 400 frames, and on until it has come, at most 10 s of real time.
        var frames = 0
        val end = System.nanoTime() + 10_000_000_000L
        while (!shows("New words on the server") && (frames < 400 || System.nanoTime() < end)) {
            assertTrue("frame $frames: the old words stay until the new ones come", shows("Old words on the server"))
            rule.mainClock.advanceTimeByFrame()
            if (frames % 10 == 0) org.robolectric.shadows.ShadowLooper.idleMainLooper()
            if (frames >= 400) Thread.sleep(10)
            frames++
        }
        rule.mainClock.autoAdvance = true
        settle()
        assertTrue("the new answer shows", shows("New words on the server"))
    }

    @Test fun pauseResumeAndSeekAskNothing() {
        startOnLyrics()
        words = "New words on the server"
        rule.runOnUiThread { conn.togglePlay() }
        settle()
        rule.runOnUiThread { conn.togglePlay() }
        settle()
        rule.runOnUiThread { conn.seekTo(20_000) }
        settle(2_000)
        assertEquals("no second request", 1, asked.get())
        assertTrue(shows("Old words on the server"))
    }
}
