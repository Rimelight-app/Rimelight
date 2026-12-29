package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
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
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** 1.7.3 (U1): on its side, with the camera left and three buttons right, everything one can tap is between them. In the whole app. */
@UnstableApi
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w880dp-h400dp-land-xhdpi")
class V173SideTest {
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
        session = MediaSession.Builder(app, exo).setId("v173-side-${System.nanoTime()}").build()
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


    private val left = 40; private val right = 48

    /** What Android tells the window: the camera's cutout left, the buttons' bar right, the clock's above. */
    private fun bars() {
        val d = app.resources.displayMetrics.density
        fun px(dp: Int) = (dp * d).toInt()
        val insets = androidx.core.view.WindowInsetsCompat.Builder()
            .setInsets(androidx.core.view.WindowInsetsCompat.Type.statusBars(), androidx.core.graphics.Insets.of(0, px(24), 0, 0))
            .setInsets(androidx.core.view.WindowInsetsCompat.Type.navigationBars(), androidx.core.graphics.Insets.of(0, 0, px(right), 0))
            .setInsets(androidx.core.view.WindowInsetsCompat.Type.displayCutout(), androidx.core.graphics.Insets.of(px(left), 0, 0, 0))
            .build()
        rule.runOnUiThread { androidx.core.view.ViewCompat.dispatchApplyWindowInsets(rule.activity.window.decorView, insets) }
        settle()
    }

    private fun check(where: String) {
        val out = mutableListOf<String>()
        val root = rule.onRoot().fetchSemanticsNode()
        val d = rule.density.density
        fun walk(n: SemanticsNode) {
            val b = n.boundsInRoot
            val name = n.config.getOrNull(SemanticsProperties.ContentDescription)?.joinToString() ?: n.config.getOrNull(SemanticsProperties.Text)?.joinToString()
            if (b.width > 0 && b.height > 0 && (SemanticsActions.OnClick in n.config || name != null) && (b.left < left * d - 1 || b.right > root.boundsInRoot.right - right * d + 1)) out += "$name ${b.left / d}..${b.right / d}"
            n.children.forEach(::walk)
        }
        walk(root)
        assertEquals(where, emptyList<String>(), out)
    }

    @Test fun nothingLiesUnderTheCameraOrTheButtons() {
        bars()
        check("Albums, with the mini player and the tab bar")
        for (tab in listOf("Songs", "Favourites")) { rule.onAllNodesWithText(tab).onFirst().performClick(); settle(); check(tab) }
        rule.onAllNodesWithText("Albums").onFirst().performClick(); settle()
        rule.onAllNodesWithText("Neon Tides").onFirst().performClick(); settle()
        check("an album")
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }; settle()
        for (tab in listOf("Search", "Stats", "Settings")) { rule.onAllNodesWithText(tab).onFirst().performClick(); settle(); check(tab) }
        rule.onAllNodesWithText(conn.state.value.current!!.title).onFirst().performClick(); settle()
        check("the player")
        for (panel in listOf("Lyrics", "Queue")) { rule.onNodeWithContentDescription(panel).performClick(); settle(); check(panel) }
    }
}
