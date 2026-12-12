package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.os.Looper
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.testing.unit.GlanceAppWidgetUnitTest
import androidx.glance.appwidget.testing.unit.runGlanceAppWidgetUnitTest
import androidx.glance.testing.unit.hasClickAction
import androidx.glance.testing.unit.hasContentDescriptionEqualTo
import androidx.glance.testing.unit.hasText
import androidx.glance.testing.unit.assertHasClickAction
import androidx.glance.testing.unit.assertHasNoClickAction
import androidx.glance.testing.unit.hasTextEqualTo
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.auto.FakeAutoSource
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.AutoBrowser
import com.tonihk00.clearplay.player.AutoPlay
import com.tonihk00.clearplay.player.AutoSource
import com.tonihk00.clearplay.player.SavedPlayback
import com.tonihk00.clearplay.widget.RecentQueue
import com.tonihk00.clearplay.widget.WidgetContent
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSize
import com.tonihk00.clearplay.widget.WidgetSnapshot
import com.tonihk00.clearplay.widget.WidgetStore
import com.tonihk00.clearplay.widget.WidgetUpdater
import com.tonihk00.clearplay.widget.WidgetView
import com.tonihk00.clearplay.widget.widgetSizeOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** §1 (1.6.4): the home-screen widget's faces, its update rule and the recently played queue. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V164WidgetTest {
    @get:Rule val tmp = TemporaryFolder()

    private val key = "toni@http://192.168.1.10:4533"
    private val songs = FakeServer.album("al1").song
    private val now = songs[1]
    private val nextSong = songs[2]

    private fun cover(): Bitmap = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFFE8873A.toInt()) }

    // ---------------------------------------------------------------------------------- faces

    private val small = DpSize(150.dp, 150.dp)
    private val wide = DpSize(320.dp, 80.dp)
    private val large = DpSize(320.dp, 190.dp)   // a 4×2 widget; Large needs LARGE_MIN_HEIGHT (180 dp)

    private fun face(size: DpSize, model: WidgetModel, check: GlanceAppWidgetUnitTest.() -> Unit) = runGlanceAppWidgetUnitTest {
        setAppWidgetSize(size)
        setContext(RuntimeEnvironment.getApplication())
        provideComposable { WidgetContent(model) }
        check()
    }

    private fun songView(playing: Boolean, online: Boolean = true, snapshot: WidgetSnapshot? = null, saved: SavedPlayback? = null, serviceRunning: Boolean = true) =
        WidgetRules.view(
            WidgetRules.Account.Server, key,
            snapshot ?: WidgetSnapshot(key, now, nextSong, playing, positionMs = 61_000, durationMs = 200_000),
            saved, online, serviceRunning,
        )

    private fun GlanceAppWidgetUnitTest.has(text: String) = onNode(hasText(text)).assertExists()
    private fun GlanceAppWidgetUnitTest.button(label: String) = onNode(hasContentDescriptionEqualTo(label))
    private fun GlanceAppWidgetUnitTest.noButton(label: String) = onAllNodes(hasContentDescriptionEqualTo(label)).assertCountEquals(0)

    @Test fun sizesPickTheirLayouts() {
        assertEquals(WidgetSize.Small, widgetSizeOf(small))
        assertEquals(WidgetSize.Wide, widgetSizeOf(wide))
        assertEquals(WidgetSize.Large, widgetSizeOf(large))
        // Launcher sizes of a phone in portrait / landscape (Trebuchet, 1080 px wide, 5 columns).
        assertEquals(WidgetSize.Small, widgetSizeOf(DpSize(166.dp, 230.dp)))
        assertEquals(WidgetSize.Wide, widgetSizeOf(DpSize(348.dp, 92.dp)))
        assertEquals(WidgetSize.Large, widgetSizeOf(DpSize(348.dp, 230.dp)))
        // A 4×1 widget on a launcher with tall cells (the owner's Trebuchet: 416 × 156 dp) is Wide: the
        // Large layout's buttons were cut off at that height.
        assertEquals(WidgetSize.Wide, widgetSizeOf(DpSize(416.dp, 156.dp)))
        assertEquals(WidgetSize.Wide, widgetSizeOf(DpSize(560.dp, 160.dp)))
        assertEquals(WidgetSize.Large, widgetSizeOf(DpSize(416.dp, 313.dp)))
        assertEquals(WidgetSize.Large, widgetSizeOf(DpSize(560.dp, 180.dp)))
    }

    @Test fun smallPlayingAndPaused() {
        face(small, WidgetModel(songView(playing = true), cover(), 0xFF8A4B2A.toInt())) {
            has(now.title)
            button("Pause").assertHasClickAction()
            noButton("Like"); noButton("Unlike")
        }
        face(small, WidgetModel(songView(playing = false), cover())) { button("Play").assertHasClickAction() }
    }

    @Test fun widePlayingAndPaused() {
        face(wide, WidgetModel(songView(playing = true), cover())) {
            has(now.title); has(now.artist!!)
            button("Previous").assertHasClickAction(); button("Pause").assertHasClickAction(); button("Next").assertHasClickAction()
            // Afterglow is starred in FakeServer.
            button("Unlike").assertHasClickAction()
        }
        face(wide, WidgetModel(songView(playing = false), cover())) { button("Play").assertExists() }
    }

    @Test fun largePlayingAndPaused() {
        face(large, WidgetModel(songView(playing = true), cover())) {
            has(now.title); has(now.artist!!); has(now.album!!)
            // 1.6.6 §1.5 a: while playing the time is a Chronometer the launcher counts (RemoteViews,
            // checked in V166WidgetTimeTest); the total stays text.
            onNode(hasTextEqualTo("3:20")).assertExists()
            has("Up next: ${nextSong.title}")
            button("Previous").assertExists(); button("Pause").assertExists(); button("Next").assertExists(); button("Unlike").assertExists()
        }
        face(large, WidgetModel(songView(playing = false), null)) {
            button("Play").assertExists()
            onNode(hasTextEqualTo("1:01")).assertExists()
            onNode(hasTextEqualTo("3:20")).assertExists()
        }
    }

    /** After a restart nothing plays: the last song from disk, paused, with its saved position. */
    @Test fun afterARestartTheStateComesFromDisk() {
        val store = WidgetStore(tmp.root.resolve("widget.json"))
        store.save(WidgetSnapshot(key, now, nextSong, playing = true, positionMs = 61_000, durationMs = 200_000))
        val v = WidgetRules.view(WidgetRules.Account.Server, key, WidgetStore(tmp.root.resolve("widget.json")).load(), null, online = false, serviceRunning = false)
        v as WidgetView.Song
        assertEquals(now.id, v.song.id)
        assertTrue("nothing plays after a restart", !v.playing)
        for (size in listOf(small, wide, large)) face(size, WidgetModel(v, null)) { has(now.title); button("Play").assertExists() }
        // Updated from 1.6.3 (no widget file yet): the saved queue.
        val fromQueue = WidgetRules.view(
            WidgetRules.Account.Server, key, null,
            SavedPlayback(key, songs, index = 4, positionMs = 30_000), online = true, serviceRunning = false,
        ) as WidgetView.Song
        assertEquals(songs[4].id, fromQueue.song.id)
        assertEquals(songs[5].id, fromQueue.next?.id)
        assertEquals(30_000, fromQueue.positionMs)
    }

    @Test fun offlineHasNoHeart() {
        val v = songView(playing = true, online = false)
        for (size in listOf(small, wide, large)) face(size, WidgetModel(v, null)) {
            has(now.title); noButton("Like"); noButton("Unlike")
        }
        // Music on this phone, and phone songs: no heart either.
        val local = WidgetRules.view(WidgetRules.Account.PhoneOnly, "local", WidgetSnapshot("local", now), null, true, true) as WidgetView.Song
        assertTrue(!local.showHeart)
        val phoneSong = WidgetRules.view(WidgetRules.Account.Server, key, WidgetSnapshot(key, Song("local:7", "Voice memo")), null, true, true) as WidgetView.Song
        assertTrue(!phoneSong.showHeart)
    }

    @Test fun nothingPlayedYet() {
        val v = WidgetRules.view(WidgetRules.Account.Server, key, null, null, online = true, serviceRunning = false)
        assertEquals(WidgetView.NothingYet, v)
        // A cleared queue (the service wrote "no song").
        assertEquals(WidgetView.NothingYet, WidgetRules.view(WidgetRules.Account.Server, key, WidgetSnapshot(key, null), null, true, true))
        face(small, WidgetModel(v)) { onNode(hasTextEqualTo("Rimelight")).assertExists(); has("Tap play for recently played"); button("Play").assertHasClickAction() }
        for (size in listOf(wide, large)) face(size, WidgetModel(v)) {
            onNode(hasTextEqualTo("Rimelight")).assertExists(); has("Tap play for recently played")
            button("Play").assertHasClickAction()
            // Previous / next dimmed: shown, nothing to do.
            button("Previous").assertHasNoClickAction(); button("Next").assertHasNoClickAction()
            noButton("Like"); noButton("Unlike")
        }
    }

    @Test fun signedOut() {
        val v = WidgetRules.view(WidgetRules.Account.SignedOut, null, WidgetSnapshot(key, now), null, true, true)
        assertEquals(WidgetView.SignedOut, v)
        face(small, WidgetModel(v)) {
            onNode(hasTextEqualTo("Rimelight")).assertExists(); has("Open Rimelight to sign in")
            noButton("Play"); noButton("Next")
            // Any tap opens the app: the whole card.
            onAllNodes(hasClickAction()).assertCountEquals(1)
        }
        for (size in listOf(wide, large)) face(size, WidgetModel(v)) {
            has("Open Rimelight to sign in")
            onNode(hasTextEqualTo("Open")).assertExists()
            noButton("Play"); noButton("Previous"); noButton("Next"); noButton("Like")
            onAllNodes(hasClickAction()).assertCountEquals(2)
        }
        // Another account's snapshot isn't shown.
        assertEquals(WidgetView.NothingYet, WidgetRules.view(WidgetRules.Account.Server, "other@http://x", WidgetSnapshot(key, now), null, true, true))
    }

    // ---------------------------------------------------------------------------------- updates

    /** A player whose state the test sets: position ticks, buffering and loading flips, songs, play/pause. */
    private class FakePlayer(items: List<Song>) : SimpleBasePlayer(Looper.getMainLooper()) {
        private val playlist = items.map { s -> MediaItemData.Builder(s.id).setMediaItem(MediaItem.Builder().setMediaId(s.id).build()).setDurationUs(200_000_000).build() }
        var st: State = State.Builder()
            .setAvailableCommands(Player.Commands.Builder().addAllCommands().build())
            .setPlaylist(playlist).setCurrentMediaItemIndex(0)
            .setPlaybackState(Player.STATE_READY)
            .setPlayWhenReady(false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .build()

        override fun getState(): State = st
        fun set(f: State.Builder.() -> Unit) {
            st = st.buildUpon().apply(f).build()
            invalidateState()
            shadowOf(Looper.getMainLooper()).idle()
        }
        override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> = Futures.immediateVoidFuture()
    }

    @Test fun widgetUpdatesOnlyOnSongChangeAndPlayPause() {
        val player = FakePlayer(songs)
        var written = 0
        var events = 0
        val updater = WidgetUpdater(player) { written++ }
        player.addListener(updater)
        player.addListener(object : Player.Listener { override fun onEvents(p: Player, e: Player.Events) { events++ } })
        var songChanges = 0
        var playPause = 0
        // 60 s of playback in 100 ms steps.
        for (step in 0 until 600) {
            val t = step * 100L
            when (t) {
                0L -> { player.set { setPlayWhenReady(true, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) }; playPause++ }
                20_000L -> { player.set { setCurrentMediaItemIndex(1).setContentPositionMs(0) }; songChanges++ }
                30_000L -> { player.set { setPlayWhenReady(false, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) }; playPause++ }
                35_000L -> { player.set { setPlayWhenReady(true, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) }; playPause++ }
                45_000L -> { player.set { setCurrentMediaItemIndex(2).setContentPositionMs(0) }; songChanges++ }
            }
            // Position ticks every second, loading flips, a short buffering every 5 s: no widget update.
            if (t % 1_000 == 500L) player.set { setContentPositionMs(t % 20_000).setIsLoading(t % 2_000 == 500L) }
            if (t % 5_000 == 2_500L) {
                player.set { setPlaybackState(Player.STATE_BUFFERING) }
                player.set { setPlaybackState(Player.STATE_READY) }
            }
        }
        assertTrue("the player did send other events ($events)", events > 60)
        assertEquals(songChanges + playPause, written)
        assertEquals(songChanges + playPause, updater.updates)
    }

    // ---------------------------------------------------------------------------------- recently played

    private fun album(id: String) = FakeServer.album(id)

    @Test fun recentQueueIsTheRecentAlbumsInOrderCappedAt100() = runBlocking {
        val order = listOf("al3", "al1", "al4")
        val q = RecentQueue.songs({ n -> assertEquals(RecentQueue.ALBUMS, n); order.map(::album) }, { id -> album(id).song })
        assertEquals(order.flatMap { album(it).song.map { s -> s.id } }, q.map { it.id })
        // Many albums: at most 100 songs, newest album first, each album's songs in order.
        val many = (1..40).map { i -> Album("a$i", "A$i", song = (1..7).map { t -> Song("a$i-$t", "S$t") }) }
        val big = RecentQueue.songs({ many }, { id -> many.first { it.id == id }.song })
        assertEquals(RecentQueue.MAX, big.size)
        assertEquals("a1-1", big.first().id)
        assertEquals(listOf("a1-1", "a1-2", "a1-3"), big.take(3).map { it.id })
        assertEquals("a15-2", big.last().id)
        // An album that fails is skipped; a song twice is played once; the server down → nothing.
        val skip = RecentQueue.songs({ listOf(album("al2"), album("al3")) }, { id -> if (id == "al2") error("500") else album(id).song + album(id).song.take(1) })
        assertEquals(album("al3").song.map { it.id }, skip.map { it.id })
        assertTrue(RecentQueue.songs({ error("down") }, { emptyList() }).isEmpty())
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    @After fun stop() = scope.cancel()

    private fun autoPlay(source: FakeAutoSource) = AutoPlay(
        source, AutoBrowser(RuntimeEnvironment.getApplication(), scope, source),
        setEndless = {}, setShuffle = {}, resume = { null as MediaSession.MediaItemsWithStartPosition? }, afterSet = {},
    )

    /** A server whose recently played albums are [recent]. */
    private class RecentLibrary(val recent: List<String>) : MusicLibrary by FakeServer.client {
        override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?): List<Album> =
            if (type == "recent") recent.map { FakeServer.album(it) } else FakeServer.client.albumList(type, size, offset, genre)
    }

    @Test fun widgetPlayWithNothingSavedStartsRecentlyPlayed() = runBlocking {
        val source = FakeAutoSource()
        source.override = AutoSource.Where.Online(RecentLibrary(listOf("al4", "al2")), FakeServer.client, "Demo server")
        val p = autoPlay(source).plan("recent-queue")!!
        assertEquals(album("al4").song.map { it.id } + album("al2").song.map { it.id }, p.songs.map { it.id })
        assertEquals(0, p.index)
        assertTrue(!p.shuffle && !p.endless)
    }

    @Test fun nothingPlayedOnTheServerOrOfflineShufflesTheLibrary() = runBlocking {
        val source = FakeAutoSource(downloads = album("al3").song)
        source.override = AutoSource.Where.Online(RecentLibrary(emptyList()), FakeServer.client, "Demo server")
        val nothing = autoPlay(source).plan("recent-queue")!!
        assertTrue("shuffle library", nothing.endless)
        source.goOffline()
        val offline = autoPlay(source).plan("recent-queue")!!
        assertTrue(offline.endless)
        assertTrue("offline: downloads", offline.songs.all { it.albumId == "al3" })
        source.signOut()
        assertNull(autoPlay(source).plan("recent-queue"))
    }
}
