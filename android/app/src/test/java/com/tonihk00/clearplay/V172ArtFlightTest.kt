package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.performTouchInput
import coil3.asImage
import coil3.memory.MemoryCache
import com.tonihk00.clearplay.ui.components.coverRequest
import com.tonihk00.clearplay.ui.player.ArtFlight
import com.tonihk00.clearplay.ui.player.LocalArtFlight
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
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

/** 1.7.2 (M1): the cover travelling between the mini and the full player, in the whole app. */
@UnstableApi
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V172ArtFlightTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val app get() = ClearPlayApp.instance
    private val song = FakeServer.songs.first { it.coverArt != null }
    private val flight = ArtFlight()
    private lateinit var client: com.tonihk00.clearplay.data.api.SubsonicClient
    private lateinit var exo: ExoPlayer
    private lateinit var session: MediaSession
    private lateinit var conn: PlayerConnection
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var original: PlayerConnection

    @Before fun setUp() {
        val client = FakeServer.faultyClient { _, _ -> null }
        this.client = client
        ClearPlayApp::class.java.getDeclaredField("session").apply { isAccessible = true }
            .set(app, MutableStateFlow<Session>(Session.Active(client)))
        // What the screens read (lazy; online-only under Robolectric's network): the fake server.
        ClearPlayApp::class.java.getDeclaredField("library\$delegate").apply { isAccessible = true }
            .set(app, lazyOf(MutableStateFlow<com.tonihk00.clearplay.data.api.MusicLibrary?>(client)))
        exo = ExoPlayer.Builder(app).setLooper(Looper.getMainLooper()).build()
        session = MediaSession.Builder(app, exo).setId("v172-flight-${System.nanoTime()}").build()
        original = app.player
        conn = PlayerConnection(app, scope, { client }, buildController = {
            MediaController.Builder(app, session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync().await()
        })
        setPlayer(conn)
        conn.connect()
    }

    @After fun tearDown() {
        coil3.SingletonImageLoader.reset()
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


    private fun picture(px: Int) = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.RED) }

    private fun start(pictures: Boolean = true, reduce: Boolean = false) {
        coil3.SingletonImageLoader.setUnsafe(coil3.ImageLoader.Builder(app).memoryCache { MemoryCache.Builder().maxSizeBytes(40_000_000).build() }.build())
        if (pictures) FakeServer.songs.mapNotNull { it.coverArt }.distinct().forEach { art ->
            for (px in listOf(150, 600)) coil3.SingletonImageLoader.get(app).memoryCache!![MemoryCache.Key(coverRequest(app, client, art, px)!!.memoryCacheKey!!)] =
                MemoryCache.Value(picture(px).asImage())
        }
        rule.setContent { ClearPlayTheme(reduceMotion = reduce) { CompositionLocalProvider(LocalArtFlight provides flight) { AppRoot() } } }
        settle(3_000)
        waitFor(10_000) { conn.isConnected }
        rule.runOnUiThread { conn.play(FakeServer.songs.filter { it.coverArt != null }.take(3)) }
        waitFor(10_000) { conn.state.value.current?.id == song.id }
        rule.runOnUiThread { exo.pause() }
        settle()
        assertTrue("the mini player's cover is measured", flight.mini != null)
        rule.mainClock.autoAdvance = false
    }

    private fun tapMini() = rule.onAllNodesWithText(song.title)[0].performClick()
    private fun close() = rule.onNodeWithContentDescription("Close").performClick()
    private fun frame() = rule.mainClock.advanceTimeByFrame()
    private fun frames(n: Int) = repeat(n) { frame() }
    /** Tapped: on until the cover is a good part of the way (a tap takes a frame or more itself). */
    private fun midway() { waitFrames { flight.flying && flight.progress > .35f } }

    /** Steps frames until the player rests; returns the progress of every frame that flew. */
    private fun fly(max: Int = 60): List<Float> {
        val seen = mutableListOf<Float>()
        repeat(max) { frame(); if (flight.flying) seen += flight.progress }
        return seen
    }

    private fun rising(p: List<Float>) = p.zipWithNext().all { (a, b) -> b >= a }
    private fun falling(p: List<Float>) = p.zipWithNext().all { (a, b) -> b <= a }
    private fun open() { tapMini(); fly(); assertEquals(1f, flight.progress); assertFalse(flight.flying) }

    @Test fun openingAndClosingFlyOnceAndLeaveNothing() {
        start()
        tapMini()
        val up = fly()
        assertTrue("flew up: $up", up.size > 8 && rising(up))
        assertEquals(1f, flight.progress); assertFalse(flight.flying); assertNull("let go of the picture", flight.art)
        close()
        val down = fly()
        assertTrue("flew down: $down", down.size > 8 && falling(down))
        assertFalse(flight.flying); assertNull(flight.art); assertNull(flight.full)
    }

    @Test fun theEndsAreTheRealCovers() {
        start()
        val d = rule.density.density
        tapMini(); midway()
        assertTrue(flight.flying)
        val (mini, full) = flight.ends()!!
        val live = flight.mini!!
        assertEquals("the mini cover's size", live.size.width.toFloat(), mini.width, 1f)
        fly()
        val rest = flight.root!!.localBoundingBoxOf(flight.full!!, false)
        assertEquals("lands on the full cover", rest.left, full.left, 1f)
        assertEquals(rest.top, full.top, 1f)
        assertEquals(rest.width, full.width, 1f)
        assertTrue(full.width > 160 * d)
    }

    @Test fun turnedRoundHalfwayGoesOnFromWhereItIs() {
        start()
        tapMini(); midway()
        val at = flight.progress
        assertTrue(flight.flying)
        close(); frame()
        assertTrue("no jump: $at to ${flight.progress}", kotlin.math.abs(flight.progress - at) < .35f)
        val down = fly()
        assertTrue(falling(down)); assertEquals(0f, flight.progress); assertNull(flight.art)
    }

    @Test fun aPullDrivesItAndLettingGoEarlyReturns() {
        start(); open()
        val root = rule.onNodeWithContentDescription("Close")
        root.performTouchInput { down(center); moveBy(androidx.compose.ui.geometry.Offset(0f, 60f)); moveBy(androidx.compose.ui.geometry.Offset(0f, 120f)) }
        frames(3)
        assertTrue("pulled", flight.flying && flight.progress < 1f)
        val held = flight.progress
        frames(5)
        assertEquals("still while held", held, flight.progress, .001f)
        root.performTouchInput { advanceEventTime(300); up() }
        val back = fly()
        assertTrue("returns: $back", rising(back)); assertEquals(1f, flight.progress); assertNull(flight.art)
    }

    @Test fun aLongPullClosesInTheTimeThatIsLeft() {
        start(); open()
        val root = rule.onNodeWithContentDescription("Close")
        root.performTouchInput { down(center); repeat(12) { moveBy(androidx.compose.ui.geometry.Offset(0f, 80f)) } }
        frames(3)
        val held = flight.progress
        assertTrue(flight.flying)
        root.performTouchInput { advanceEventTime(300); up() }
        frame(); frame()
        assertTrue("no jump: $held to ${flight.progress}", flight.progress <= held && flight.progress > held - .35f)
        assertTrue("shorter: ${flight.closeMs}", flight.closeMs < 300 && flight.closeMs > 100)
        val down = fly()
        assertTrue(falling(down)); assertNull(flight.art); assertNull(flight.shown)
    }

    @Test fun anotherSongHalfwayGivesTheRealCoversBack() {
        start()
        tapMini(); midway()
        assertTrue(flight.flying)
        rule.runOnUiThread { conn.next() }
        waitFrames { conn.state.value.current?.id != song.id }
        frame()
        assertFalse(flight.flying)
        assertEquals("none again until it rests", emptyList<Float>(), fly())
    }

    @Test fun lyricsAndTheirBackNeverFly() {
        start(); open()
        rule.onNodeWithContentDescription("Lyrics").performClick()
        assertEquals(emptyList<Float>(), fly())
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        assertEquals("Back to the cover", emptyList<Float>(), fly())
        rule.onNodeWithContentDescription("Lyrics").performClick(); fly()
        close()
        assertEquals("closed from the lyrics", emptyList<Float>(), fly())
    }

    @Test fun withoutAPictureOrMotionNothingFlies() {
        start(pictures = false)
        tapMini(); assertEquals(emptyList<Float>(), fly())
        close(); assertEquals(emptyList<Float>(), fly())
    }

    @Test fun reducedMotionNeverFlies() {
        start(reduce = true)
        tapMini(); assertEquals(emptyList<Float>(), fly())
        close(); assertEquals(emptyList<Float>(), fly())
    }

    @Test fun fiftyRoundsLeaveNothingBehind() {
        start()
        repeat(50) {
            tapMini(); fly(26); assertEquals("round $it open", 1f, flight.progress); assertNull(flight.art)
            close(); fly(26); assertFalse(flight.flying); assertNull("round $it closed", flight.art)
        }
    }

    private fun waitFrames(cond: () -> Boolean) {
        var n = 0
        while (!cond()) { check(n++ < 120) { "not true after 120 frames" }; frame(); org.robolectric.shadows.ShadowLooper.idleMainLooper() }
    }

    /** 1.7.3: the overlay kept asking for the song that played when the app started. */
    @Test fun aLargerCoverOfAnEarlierSongIsNeverTaken() {
        start(pictures = false)
        val cache = coil3.SingletonImageLoader.get(app).memoryCache!!
        fun put(art: String, px: Int, side: Int = px) = picture(side).also {
            cache[MemoryCache.Key(coverRequest(app, client, art, px)!!.memoryCacheKey!!)] = MemoryCache.Value(it.asImage())
        }
        val next = FakeServer.songs.first { it.coverArt != null && it.coverArt != song.coverArt }
        put(song.coverArt!!, 600)
        val small = put(next.coverArt!!, 150)
        rule.mainClock.autoAdvance = true
        rule.runOnUiThread { conn.play(listOf(next)) }
        waitFor(10_000) { conn.state.value.current?.id == next.id }
        rule.runOnUiThread { exo.pause() }
        settle()
        rule.mainClock.autoAdvance = false
        val titles = rule.onAllNodesWithText(next.title)
        titles[titles.fetchSemanticsNodes().lastIndex].performClick()
        frames(3)
        midway()
        assertTrue("its own small cover", flight.art!!.images.first() === small)
        val big = put(next.coverArt!!, 600, side = 420)
        frames(2)
        assertTrue("its own larger one, when it is there", flight.flying && flight.art!!.images.first() === big)
        assertTrue("420 px is all there is: no more asking", flight.art!!.best)
        fly()
        assertNull(flight.art)
    }
}
