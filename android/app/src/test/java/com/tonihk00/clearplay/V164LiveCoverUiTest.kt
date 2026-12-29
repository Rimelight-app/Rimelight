package com.tonihk00.clearplay

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.layout.Spacer
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.data.LiveCoverSettings
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.ArtistRef
import com.tonihk00.clearplay.live.LiveCoverRules
import com.tonihk00.clearplay.live.LiveCovers
import com.tonihk00.clearplay.live.LiveMode
import com.tonihk00.clearplay.live.LivePlace
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.AlbumCard
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.LiveCoverLayer
import com.tonihk00.clearplay.ui.components.LiveCoverSwitches
import com.tonihk00.clearplay.ui.components.LiveScene
import com.tonihk00.clearplay.ui.components.LocalGridLive
import com.tonihk00.clearplay.ui.components.LocalLiveCovers
import com.tonihk00.clearplay.ui.components.LocalLiveScene
import com.tonihk00.clearplay.ui.components.LocalLiveSettings
import com.tonihk00.clearplay.ui.components.rememberGridLive
import com.tonihk00.clearplay.ui.library.DetailHeader
import com.tonihk00.clearplay.ui.settings.LiveCoversScreen
import com.tonihk00.clearplay.ui.settings.SettingsActions
import com.tonihk00.clearplay.ui.settings.SettingsScreen
import com.tonihk00.clearplay.ui.settings.SettingsUi
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

/** §3 (1.6.4): which places look up and play, and when (switches, visibility, the grid, Settings). */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h800dp-mdpi")
class V164LiveCoverUiTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    /** A player that records what the screen asks of it. */
    private class FakeVideo(val place: LivePlace) : SimpleBasePlayer(Looper.getMainLooper()) {
        var released = false
        private var st = State.Builder()
            .setAvailableCommands(Player.Commands.Builder().addAll(Player.COMMAND_PLAY_PAUSE, Player.COMMAND_SET_VIDEO_SURFACE, Player.COMMAND_RELEASE).build())
            .build()
        override fun getState(): State = st
        override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> {
            st = st.buildUpon().setPlayWhenReady(playWhenReady, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST).build()
            return Futures.immediateVoidFuture()
        }
        override fun handleSetVideoOutput(videoOutput: Any): ListenableFuture<*> = Futures.immediateVoidFuture()
        override fun handleClearVideoOutput(videoOutput: Any?): ListenableFuture<*> = Futures.immediateVoidFuture()
        override fun handleRelease(): ListenableFuture<*> { released = true; return Futures.immediateVoidFuture() }
    }

    private val asked = java.util.Collections.synchronizedList(ArrayList<String>())
    private val made = ArrayList<FakeVideo>()
    private var metered = false
    private var enginesAsked = 0

    /** Every album has a live cover, except those named "Still …". */
    private val engine by lazy {
        LiveCovers.clearDisk(RuntimeEnvironment.getApplication())
        LiveCovers(
            RuntimeEnvironment.getApplication(), "http://fake",
            fetch = { url -> asked += url; if ("Still" in url) 404 to "{}" else 200 to """{"url":"http://fake/${url.hashCode()}.m3u8"}""" },
            playerFactory = { place, _ -> FakeVideo(place).also { made += it } },
            watch = false, isMetered = { metered },
        )
    }
    private val engineFactory: () -> LiveCovers = { enginesAsked++; engine }

    private fun live(place: LivePlace) = made.filter { it.place == place && !it.released }

    private fun idle(ms: Long = 0) {
        rule.waitForIdle()
        if (ms > 0) {
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(ms))
            rule.mainClock.advanceTimeBy(ms)
        }
        rule.waitForIdle()
    }

    // Make external state writes visible to the recomposer before polling asynchronous players.
    private fun publishChange(change: () -> Unit) {
        rule.runOnUiThread {
            change()
            androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications()
        }
    }

    private fun until(what: String, cond: () -> Boolean) {
        try { rule.waitUntil(5_000) { shadowOf(Looper.getMainLooper()).idle(); cond() } } catch (e: Throwable) { throw AssertionError(what, e) }
    }

    private fun query(place: LivePlace) = LiveCoverRules.Query("${place.name} album", listOf("Artist"))

    private val scene = LiveScene()
    private val settings = mutableStateOf(LiveCoverSettings())

    /** The four places side by side, each always "visible". */
    private fun fourPlaces() {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(
                    LocalLiveSettings provides settings.value, LocalLiveCovers provides engineFactory, LocalLiveScene provides scene,
                ) {
                    LiveCoverSwitches(settings.value, { if (enginesAsked > 0) engine else null }, { if (enginesAsked > 0) engine.close() })
                    Column {
                        for (p in LivePlace.entries) Cover("c-$p", Modifier.size(60.dp), overlay = { LiveCoverLayer(p, query(p), LiveMode.Play) })
                    }
                }
            }
        }
        idle()
    }

    @Test fun eachSwitchOffMeansNoLookupAndNoPlayerThere() {
        settings.value = LiveCoverSettings(albumPage = true, nowPlayingBar = true, fullPlayer = true, albumsGrid = true)
        fourPlaces()
        until("all four play") { LivePlace.entries.all { live(it).size == 1 } }
        for (off in LivePlace.entries) {
            val before = asked.size
            settings.value = LiveCoverSettings(
                albumPage = off != LivePlace.AlbumPage, nowPlayingBar = off != LivePlace.NowPlayingBar,
                fullPlayer = off != LivePlace.FullPlayer, albumsGrid = off != LivePlace.AlbumsGrid,
            )
            idle()
            // Switched off mid-play: released at once (not after the 2 s a place keeps it when left).
            assertEquals("$off switched off", 0, live(off).size)
            assertTrue(asked.drop(before).none { "${off.name}+album" in it })
            for (other in LivePlace.entries - off) assertEquals(1, live(other).size)
            publishChange { settings.value = LiveCoverSettings(albumPage = true, nowPlayingBar = true, fullPlayer = true, albumsGrid = true) }
            until("$off back") { live(off).size == 1 }
        }
    }

    @Test fun allOffNeverMakesAPlayerNorAsksAnything() {
        settings.value = LiveCoverSettings.Off
        fourPlaces()
        idle(3_000)
        assertEquals("the engine was never even created", 0, enginesAsked)
        assertTrue(made.isEmpty())
        assertTrue(asked.isEmpty())
    }

    @Test fun meteredWithoutMobileDataAsksNothing() {
        metered = true
        settings.value = LiveCoverSettings()
        fourPlaces()
        idle(1_000)
        assertTrue(asked.isEmpty())
        assertTrue(made.isEmpty())
        // Allowed on mobile data: the places that are on start.
        publishChange { settings.value = LiveCoverSettings(mobileData = true) }
        until("the three default places start") { made.count { !it.released } == 3 }
    }

    @Test fun coveredPlacesLetGoAfterTwoSeconds() {
        settings.value = LiveCoverSettings()
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLiveSettings provides settings.value, LocalLiveCovers provides engineFactory, LocalLiveScene provides scene) {
                    Cover("c", Modifier.size(80.dp), overlay = {
                        LiveCoverLayer(LivePlace.AlbumPage, query(LivePlace.AlbumPage), if (scene.pageCovered) LiveMode.Off else LiveMode.Play)
                    })
                }
            }
        }
        until("album page plays") { live(LivePlace.AlbumPage).size == 1 }
        assertTrue(live(LivePlace.AlbumPage).single().playWhenReady)
        scene.pageCovered = true // the full player opened over the album page
        idle()
        val held = made.single()
        assertTrue("paused at once", !held.playWhenReady)
        idle(2_500)
        assertTrue("released after ~2 s", held.released)
        publishChange { scene.pageCovered = false }
        until("plays again") { live(LivePlace.AlbumPage).size == 1 }
    }

    @Test fun albumHeaderScrolledAwayLetsGo() {
        settings.value = LiveCoverSettings()
        val list = androidx.compose.foundation.lazy.LazyListState()
        val a = Album("al", "Graduation", artist = "Kanye West", artists = listOf(ArtistRef("1", "Kanye West")))
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(
                    LocalActions provides NoActions,
                    LocalLiveSettings provides settings.value, LocalLiveCovers provides engineFactory, LocalLiveScene provides scene,
                ) {
                    LazyColumn(Modifier.fillMaxSize().testTag("page"), state = list) {
                        item { DetailHeader("Album", a.name, "c", emptyList(), emptyList(), live = LiveCoverRules.forAlbum(a)) }
                        items(40) { Text("row $it", Modifier.height(60.dp)) }
                    }
                }
            }
        }
        until("header plays") { live(LivePlace.AlbumPage).size == 1 }
        assertEquals(listOf("http://fake/api/v1/artwork/search?artist=Kanye+West&album=Graduation"), asked.toList())
        rule.runOnIdle { kotlinx.coroutines.runBlocking { list.scrollToItem(12) } }
        idle(2_500)
        assertEquals("header scrolled away: no player", 0, live(LivePlace.AlbumPage).size)
        rule.runOnIdle { kotlinx.coroutines.runBlocking { list.scrollToItem(0) } }
        until("back on screen") { live(LivePlace.AlbumPage).size == 1 }
        assertEquals("found once, per album", 1, asked.size)
    }

    // ---------------------------------------------------------------------------------- the grid

    private val albums = (1..40).map { i -> Album("al$i", if (i % 5 == 0) "Still $i" else "Album $i", artist = "Artist $i", coverArt = "c$i") }

    private fun grid(state: androidx.compose.foundation.lazy.grid.LazyGridState) {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(
                    LocalActions provides NoActions,
                    LocalLiveSettings provides settings.value, LocalLiveCovers provides engineFactory, LocalLiveScene provides scene,
                ) {
                    LiveCoverSwitches(settings.value, { engine }, { engine.close() })
                    val gridLive = rememberGridLive(state) { albums }
                    CompositionLocalProvider(LocalGridLive provides gridLive) {
                        // The bar and tab bar cover the last 160 dp (the grid's bottom padding).
                        LazyVerticalGrid(GridCells.Adaptive(150.dp), state = state, contentPadding = PaddingValues(bottom = 160.dp), modifier = Modifier.fillMaxSize().testTag("grid")) {
                            items(albums, key = { it.id }) { AlbumCard(it, {}) }
                        }
                    }
                }
            }
        }
        idle(400)
    }

    private fun visibleIds(state: androidx.compose.foundation.lazy.grid.LazyGridState): Set<String> {
        val info = state.layoutInfo
        val tiles = info.visibleItemsInfo.map { LiveCoverRules.Tile(it.key as String, it.offset.y, it.offset.y + it.size.height) }
        return LiveCoverRules.visibleTiles(tiles, 0, info.viewportEndOffset - info.afterContentPadding).map { it.id }.toSet()
    }

    @Test fun gridPlaysOnlyVisibleTilesUpToTheCount() {
        settings.value = LiveCoverSettings(albumsGrid = true, gridCount = 4)
        val state = androidx.compose.foundation.lazy.grid.LazyGridState()
        grid(state)
        until("4 tiles play") { live(LivePlace.AlbumsGrid).size == 4 }
        val vis = visibleIds(state)
        val composed = state.layoutInfo.visibleItemsInfo.map { it.key as String }.toSet()
        assertTrue("tiles composed past the edge or under the bar exist", (composed - vis).isNotEmpty())
        // Only visible tiles were looked up (never one under the bar or past the edge).
        val lookedUp = asked.map { u -> albums.first { a -> "album=" + LiveCoverRules.formEncode(a.name) == u.substringAfter('&') }.id }.toSet()
        assertTrue("looked up $lookedUp, visible $vis", vis.containsAll(lookedUp))
        // Lowering the number releases the extra tiles at once.
        settings.value = settings.value.copy(gridCount = 1)
        idle()
        assertEquals(1, live(LivePlace.AlbumsGrid).size)
        settings.value = settings.value.copy(gridCount = 8)
        val most = minOf(8, vis.count { id -> albums.first { it.id == id }.name.startsWith("Album") })
        until("$most play") { live(LivePlace.AlbumsGrid).size == most }
    }

    @Test fun nothingStartsDuringAFlingAndTilesThatLeaveLetGoAtOnce() {
        settings.value = LiveCoverSettings(albumsGrid = true, gridCount = 4)
        val state = androidx.compose.foundation.lazy.grid.LazyGridState()
        grid(state)
        until("4 tiles play") { live(LivePlace.AlbumsGrid).size == 4 }
        val first = live(LivePlace.AlbumsGrid).toSet()
        val askedBefore = asked.size
        val madeBefore = made.size
        rule.mainClock.autoAdvance = false
        rule.onNodeWithTag("grid").performTouchInput { swipeUp(startY = bottom - 10f, endY = top + 10f, durationMillis = 120) }
        // Mid-fling, frame by frame: nothing new looked up or started; what plays is held.
        repeat(2) { rule.mainClock.advanceTimeByFrame() }
        repeat(12) {
            rule.mainClock.advanceTimeByFrame()
            assertEquals(madeBefore, made.size)
            assertEquals(askedBefore, asked.size)
            assertTrue(live(LivePlace.AlbumsGrid).all { !it.playWhenReady })
        }
        rule.mainClock.autoAdvance = true
        // The fling ends; ~300 ms later the new visible tiles start.
        idle(100)
        val gone = first.filter { it.released }
        assertTrue("the first tiles scrolled out and were released", gone.isNotEmpty())
        until("new visible tiles play") { live(LivePlace.AlbumsGrid).let { n -> n.size in 1..4 && n.all { it.playWhenReady } } }
    }

    @Test fun theAlbumPageAndTheBarOnTheSameAlbumShareOnePlayer() {
        settings.value = LiveCoverSettings()
        val same = LiveCoverRules.Query("Shared album", listOf("Artist"))
        var barOn by mutableStateOf(true)
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(
                    LocalLiveSettings provides settings.value, LocalLiveCovers provides engineFactory, LocalLiveScene provides scene,
                ) {
                    Column {
                        Cover("page", Modifier.size(200.dp), overlay = { LiveCoverLayer(LivePlace.AlbumPage, same, LiveMode.Play) })
                        if (barOn) Cover("bar", Modifier.size(48.dp), overlay = { LiveCoverLayer(LivePlace.NowPlayingBar, same, LiveMode.Play) })
                    }
                }
            }
        }
        until("the album plays") { made.any { !it.released && it.playWhenReady } }
        idle(300)
        // One lookup, one player (one download and one decoder) for both places: always the same frame.
        assertEquals(1, made.size)
        assertEquals(1, asked.size)
        // The bar leaves: the album page keeps the same player, playing.
        barOn = false
        idle(LiveCovers.PARK_MS + 500)
        assertEquals(1, made.size)
        assertTrue(made.single().let { !it.released && it.playWhenReady })
    }

    @Test fun gridSwitchOffIsNothingAtAll() {
        settings.value = LiveCoverSettings(albumsGrid = false)
        val state = androidx.compose.foundation.lazy.grid.LazyGridState()
        grid(state)
        idle(1_000)
        assertTrue(made.none { it.place == LivePlace.AlbumsGrid })
        assertTrue(asked.isEmpty())
    }

    // ---------------------------------------------------------------------------------- Settings

    @Test fun settingsRowShowsWhatIsOn() {
        var opened = 0
        val ui = SettingsUi(settings = com.tonihk00.clearplay.data.Settings(), version = "1.6.4")
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalActions provides NoActions) {
                    com.tonihk00.clearplay.ui.settings.SettingsSubpage(com.tonihk00.clearplay.ui.settings.SettingsPage.Appearance, ui, object : SettingsActions { override fun openLiveCovers() { opened++ } }, 0.dp) {}
                }
            }
        }
        rule.onNodeWithText("Live covers").performScrollTo().performClick()
        rule.onNodeWithText("Album page, now playing bar, full player").assertExists()
        assertEquals(1, opened)
    }

    @Test fun liveCoversPageShowsTheNumberOnlyWithTheGridOn() {
        val s = mutableStateOf(LiveCoverSettings())
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                LiveCoversScreen(s.value, { change -> s.value = change(s.value) }, 0.dp) {}
            }
        }
        for (t in listOf("Album page", "Now playing bar", "Full player", "Albums grid", "Use mobile data")) rule.onNodeWithText(t).assertExists()
        rule.onNodeWithText(com.tonihk00.clearplay.ui.settings.LIVE_COVERS_NOTE).assertExists()
        assertTrue(rule.onAllNodesWithText("Playing at once in the grid").fetchSemanticsNodes().isEmpty())
        rule.onNodeWithText("Albums grid").performClick()
        rule.waitForIdle()
        assertTrue(s.value.albumsGrid)
        rule.onNodeWithText("Playing at once in the grid").assertIsDisplayed()
        rule.onNodeWithText(com.tonihk00.clearplay.ui.settings.LIVE_GRID_NOTE).assertExists()
        rule.onNodeWithText("4").assertExists()
        rule.onNodeWithContentDescription("More").performClick()
        rule.waitForIdle()
        assertEquals(5, s.value.gridCount)
        repeat(10) { rule.onNodeWithContentDescription("More").performClick() }
        rule.waitForIdle()
        assertEquals(8, s.value.gridCount)
        repeat(10) { rule.onNodeWithContentDescription("Fewer").performClick() }
        rule.waitForIdle()
        assertEquals(1, s.value.gridCount)
        rule.onNodeWithText("Albums grid").performClick()
        rule.waitForIdle()
        assertTrue(rule.onAllNodesWithText("Playing at once in the grid").fetchSemanticsNodes().isEmpty())
        // Switches default as the brief says; mobile data off.
        assertTrue(!s.value.mobileData)
    }
}
