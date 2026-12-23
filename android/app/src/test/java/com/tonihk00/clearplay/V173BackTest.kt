package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.os.Looper
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.test.ext.junit.runners.AndroidJUnit4
import coil3.asImage
import coil3.memory.MemoryCache
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.shell.AppRoot
import com.tonihk00.clearplay.ui.components.coverRequest
import com.tonihk00.clearplay.ui.player.ArtFlight
import com.tonihk00.clearplay.ui.player.LocalArtFlight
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

/** 1.7.3 (U2, U4): Back closes one thing at a time and a swipe that is let go changes nothing; quick skips. In the whole app. */
@UnstableApi
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
class V173BackTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val app get() = ClearPlayApp.instance
    private val songs = FakeServer.songs.filter { it.coverArt != null }
    private val flight = ArtFlight()
    private lateinit var client: com.tonihk00.clearplay.data.api.SubsonicClient
    private lateinit var exo: ExoPlayer
    private lateinit var session: MediaSession
    private lateinit var conn: PlayerConnection
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var original: PlayerConnection

    @Before fun setUp() {
        client = FakeServer.faultyClient { _, _ -> null }
        val client = client
        ClearPlayApp::class.java.getDeclaredField("session").apply { isAccessible = true }
            .set(app, MutableStateFlow<Session>(Session.Active(client)))
        ClearPlayApp::class.java.getDeclaredField("library\$delegate").apply { isAccessible = true }
            .set(app, lazyOf(MutableStateFlow<com.tonihk00.clearplay.data.api.MusicLibrary?>(client)))
        exo = ExoPlayer.Builder(app).setLooper(Looper.getMainLooper()).build()
        session = MediaSession.Builder(app, exo).setId("v173-back-${System.nanoTime()}").build()
        original = app.player
        conn = PlayerConnection(app, scope, { client }, buildController = {
            MediaController.Builder(app, session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync().await()
        })
        setPlayer(conn)
        conn.connect()
        coil3.SingletonImageLoader.setUnsafe(coil3.ImageLoader.Builder(app).memoryCache { MemoryCache.Builder().maxSizeBytes(40_000_000).build() }.build())
        songs.mapNotNull { it.coverArt }.distinct().forEachIndexed { i, art ->
            for (px in listOf(150, 300, 600)) coil3.SingletonImageLoader.get(app).memoryCache!![MemoryCache.Key(coverRequest(app, client, art, px)!!.memoryCacheKey!!)] =
                MemoryCache.Value(Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.HSVToColor(floatArrayOf(i * 80f, 1f, 1f))) }.asImage())
        }
        rule.setContent { ClearPlayTheme { CompositionLocalProvider(LocalArtFlight provides flight) { AppRoot() } } }
        settle(3_000)
        waitFor(10_000) { conn.isConnected }
        rule.runOnUiThread { conn.play(songs) }
        waitFor(10_000) { conn.state.value.current?.id == songs.first().id }
        rule.runOnUiThread { exo.pause() }
        settle()
    }

    @After fun tearDown() {
        coil3.SingletonImageLoader.reset()
        setPlayer(original)
        scope.cancel()
        session.release()
        exo.release()
    }

    private fun setPlayer(p: PlayerConnection) =
        ClearPlayApp::class.java.getDeclaredField("player").apply { isAccessible = true }.set(app, p)

    private fun settle(ms: Long = 1_500) { rule.mainClock.advanceTimeBy(ms); rule.waitForIdle() }

    private fun waitFor(ms: Long, cond: () -> Boolean) {
        var t = 0L
        while (!cond()) { check(t < ms) { "still not true after $ms ms" }; settle(100); t += 100 }
    }

    private val back get() = rule.activity.onBackPressedDispatcher
    private fun event(p: Float) = BackEventCompat(10f + 300f * p, 900f, p, BackEventCompat.EDGE_LEFT)

    /** Back by its key or button: no gesture before it. */
    private fun press() { rule.runOnUiThread { back.onBackPressed() }; settle() }

    private fun swipe(to: Float, commit: Boolean) {
        rule.runOnUiThread { back.dispatchOnBackStarted(event(0f)) }; rule.mainClock.advanceTimeByFrame()
        for (i in 1..5) { rule.runOnUiThread { back.dispatchOnBackProgressed(event(to * i / 5)) }; rule.mainClock.advanceTimeByFrame() }
        rule.runOnUiThread { if (commit) back.onBackPressed() else back.dispatchOnBackCancelled() }
        settle()
    }

    private fun count(text: String) = rule.onAllNodesWithText(text).fetchSemanticsNodes().size
    private fun has(description: String) = rule.onAllNodesWithContentDescription(description).fetchSemanticsNodes().isNotEmpty()

    /** What is on top now, outermost first. */
    private fun where(): String = when {
        count("Play next") > 0 -> "menu"
        has("Close") && count("Clear") > 0 -> "queue"
        has("Close") -> if (flight.coverPanel) "player" else "lyrics"
        has("Back") -> "album"
        else -> "library"
    }

    private fun openAlbum() {
        rule.onAllNodesWithText("Field Notes").onFirst().performClick(); settle()
        assertEquals("album", where())
    }

    private fun openPlayer() {
        rule.onAllNodesWithText(conn.state.value.current!!.title).fetchSemanticsNodes()
        rule.runOnUiThread { }
        rule.onAllNodesWithText(conn.state.value.current!!.title).onFirst().performClick(); settle()
        assertEquals("player", where())
    }

    @Test fun oneThingAtATime() {
        openAlbum()
        openPlayer()
        rule.onNodeWithContentDescription("Lyrics").performClick(); settle(); assertEquals("lyrics", where())
        press(); assertEquals("player", where())
        rule.onNodeWithContentDescription("Queue").performClick(); settle(); assertEquals("queue", where())
        press(); assertEquals("player", where())
        press(); assertEquals("the page the player was opened from", "album", where())
        rule.onAllNodesWithText("Northern").onFirst().performTouchInput { longClick() }; settle()
        assertEquals("menu", where())
        press(); assertEquals("album", where())
        press(); assertEquals("library", where())
    }

    @Test fun aSwipeLetGoChangesNothing() {
        openAlbum()
        for (p in listOf(.1f, .5f, .9f)) { swipe(p, commit = false); assertEquals("album after a swipe let go at $p", "album", where()) }
        openPlayer()
        for (p in listOf(.1f, .5f, .9f)) {
            swipe(p, commit = false)
            assertEquals("player after a swipe let go at $p", "player", where())
            assertEquals("and it is back at the top", 1f, flight.progress)
        }
        for (panel in listOf("Lyrics", "Queue")) {
            rule.onNodeWithContentDescription(panel).performClick(); settle()
            for (p in listOf(.1f, .5f, .9f)) { swipe(p, commit = false); assertEquals("$panel after a swipe let go at $p", panel.lowercase(), where()) }
            swipe(.5f, commit = true); assertEquals("player", where())
        }
        swipe(.5f, commit = true); assertEquals("album", where())
        swipe(.9f, commit = true); assertEquals("one page back, not two", "library", where())
        rule.onAllNodesWithText("Field Notes").onFirst().assertIsDisplayed()
    }

    /** Swipe after swipe without waiting for the page to settle: each counts once. */
    @Test fun aSwipeDuringTheReturnCountsOnce() {
        openAlbum()
        swipe(.6f, commit = false)
        rule.runOnUiThread { back.dispatchOnBackStarted(event(0f)); back.dispatchOnBackProgressed(event(.4f)); back.dispatchOnBackCancelled() }
        rule.mainClock.advanceTimeBy(48)
        swipe(.4f, commit = true)
        assertEquals("library", where())
        assertEquals("and the app is still there", false, rule.activity.isFinishing)
    }

    /** Twenty skips as fast as a finger can: the last song's title, and the buttons never move. */
    @Test fun twentyQuickSkips() {
        openPlayer()
        val names = listOf("Play", "Next", "Previous", "Close", "Lyrics")
        val at = names.map { rule.onAllNodesWithContentDescription(it).onFirst().getBoundsInRoot() }
        rule.mainClock.autoAdvance = false
        val seen = mutableSetOf<String>()
        repeat(20) { n ->
            rule.runOnUiThread { conn.next() }
            repeat(5) {
                rule.mainClock.advanceTimeByFrame()
                org.robolectric.Shadows.shadowOf(Looper.getMainLooper()).idle()
                assertEquals("skip $n: the buttons stay where they are", at, names.map { rule.onAllNodesWithContentDescription(it).onFirst().getBoundsInRoot() })
                val now = conn.state.value.current!!
                seen += now.id
            }
        }
        rule.mainClock.autoAdvance = true
        settle(2_000)
        assertTrue("skipped through ${seen.size} songs", seen.size > 15)
        assertEquals(songs[20].id, conn.state.value.current!!.id)
        assertTrue(count(songs[20].title) > 0)
        for (s in songs.take(20)) if (s.title != songs[20].title && s.album != songs[20].album) assertEquals("no other song's title: ${s.title}", 0, count(s.title))
    }
}
