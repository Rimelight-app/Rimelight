package com.tonihk00.clearplay

import android.os.Looper
import androidx.media3.common.FlagSet
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.Timeline
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.player.Handoff
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.QueueHandoff
import com.tonihk00.clearplay.player.QueueStore
import com.tonihk00.clearplay.player.QueueTitleKeeper
import com.tonihk00.clearplay.player.QueueWatcher
import com.tonihk00.clearplay.player.toMediaItem
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.lang.reflect.Proxy
import java.nio.file.Files

/** A queue for the player's listeners, without a player: counts how often one of its items is read. */
@UnstableApi
internal class CountedQueue(var items: List<MediaItem>, var index: Int = 0) {
    var reads = 0
    var playing = false
    var position = 0L

    val player: Player = Proxy.newProxyInstance(javaClass.classLoader, arrayOf(Player::class.java)) { _, m, args ->
        when (m.name) {
            "getMediaItemCount" -> items.size
            "getMediaItemAt" -> { reads++; items[args[0] as Int] }
            "getCurrentMediaItemIndex" -> index
            "getCurrentMediaItem" -> items.getOrNull(index)
            "getNextMediaItemIndex" -> if (index + 1 < items.size) index + 1 else -1
            "getPlayWhenReady", "isPlaying" -> playing
            "getCurrentPosition" -> position
            "getPlaybackState" -> Player.STATE_READY
            "getRepeatMode" -> Player.REPEAT_MODE_OFF
            "getPlaylistMetadata" -> androidx.media3.common.MediaMetadata.EMPTY
            "getCurrentTimeline" -> Timeline.EMPTY
            "toString" -> "CountedQueue"
            "hashCode" -> 1
            "equals" -> false
            else -> when (m.returnType) {
                Boolean::class.javaPrimitiveType -> false
                Int::class.javaPrimitiveType -> 0
                Long::class.javaPrimitiveType -> 0L
                else -> null
            }
        }
    } as Player

    /** Tells [l] what the player would: first the single callbacks, then the summary. */
    fun tell(l: Player.Listener, vararg events: Int, transition: Int? = null, timeline: Int? = null) {
        transition?.let { l.onMediaItemTransition(items.getOrNull(index), it) }
        timeline?.let { l.onTimelineChanged(Timeline.EMPTY, it) }
        l.onEvents(player, Player.Events(FlagSet.Builder().addAll(*events).build()))
    }

    fun next(l: Player.Listener) {
        index++
        position = 0
        tell(l, Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_POSITION_DISCONTINUITY, transition = Player.MEDIA_ITEM_TRANSITION_REASON_AUTO)
    }

    /** The player learned the length of a song: a timeline change that leaves the queue as it was. */
    fun learnedALength(l: Player.Listener) = tell(l, Player.EVENT_TIMELINE_CHANGED, timeline = Player.TIMELINE_CHANGE_REASON_SOURCE_UPDATE)
}

/** 1.8.0 B: what a song change, a learned length and ten minutes of one song may cost, whatever the queue's length. */
@OptIn(ExperimentalCoroutinesApi::class)
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180QueueTest {
    private val dir = Files.createTempDirectory("v180queue").toFile()
    private fun songs(n: Int) = (0 until n).map { Song(id = "s$it", title = "Song $it", artist = "A", album = "B", duration = 100, server = "http://nd.local") }
    private fun items(n: Int) = songs(n).map { it.toMediaItem(null) }

    private fun watcher(q: CountedQueue, scope: CoroutineScope, store: QueueStore, handoff: Handoff? = null) = QueueWatcher(
        q.player, scope, store, { "k" }, { false }, { false }, handoff = { handoff }, now = { 5L }, io = Dispatchers.Unconfined,
    )

    @Test fun aSongChangeIn10000SongsReadsNoQueue() = runTest(UnconfinedTestDispatcher()) {
        val q = CountedQueue(items(10_000), 5_000)
        val w = watcher(q, backgroundScope, QueueStore(dir.resolve("queue.json")))
        w.save()?.join()
        q.reads = 0
        repeat(3) { q.next(w); q.learnedALength(w) }
        assertTrue("${q.reads} items read at three song changes", q.reads <= 30)
    }

    @Test fun theQueueTitleIsNotWorkedOutAgainForALearnedLength() = runTest(UnconfinedTestDispatcher()) {
        val q = CountedQueue(items(10_000))
        val keeper = QueueTitleKeeper(q.player, backgroundScope, MutableStateFlow(false))
        q.reads = 0
        q.learnedALength(keeper)
        assertEquals(0, q.reads)
        q.tell(keeper, Player.EVENT_TIMELINE_CHANGED, timeline = Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED)
        assertTrue("an edited queue is read", q.reads > 0)
    }

    @Test fun tenMinutesOfOneSongDoNotWriteTheSongsAgain() = runTest(UnconfinedTestDispatcher()) {
        val q = CountedQueue(items(600), 20)
        val file = dir.resolve("queue.json")
        val w = watcher(q, backgroundScope, QueueStore(file))
        q.playing = true
        q.tell(w, Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED)
        w.save()?.join()
        assertTrue(file.delete())
        repeat(20) { q.position += 30_000; advanceTimeBy(30_000) }
        assertFalse("queue.json written while one song played", file.exists())
        w.saveBlocking()
        assertFalse("nor when the service stops", file.exists())
    }

    /** Continue on other devices off: nothing it does may read the queue, whatever happens in the player. */
    @Test fun continueOffNeverReadsTheQueue() = runTest(UnconfinedTestDispatcher()) {
        var reads = 0
        val player = object : Handoff.Player {
            override fun songs(): List<Song> { reads++; return songs(12) }
            override fun currentIndex() = 3
            override fun positionMs() = 1_000L
            override fun isPlaying() = true
            override suspend fun startQueueAt(songs: List<Song>, index: Int, positionMs: Long) = false
            override fun pause() {}
        }
        val client = SubsonicClient(ServerConfig("http://127.0.0.1:9", "u", "t", "s"))
        val none = object : Handoff.HandledStore {
            override fun get(key: String): String? = null
            override fun set(key: String, value: String) {}
        }
        val h = Handoff(backgroundScope, { client }, { true }, { false }, player, none, now = { 0L }, elapsed = { 0L })
        h.songChanged(natural = true)
        h.songChanged(natural = false)
        h.queueEdited(auto = false)
        h.paused(songChanged = false)
        h.played()
        h.playingChanged(true)
        advanceTimeBy(130_000)
        h.saveNow(QueueHandoff.SaveEvent.quit)?.join()
        assertEquals(0, reads)
    }

    @Test fun aSongChangeKeepsTheAppsQueue() {
        val app = RuntimeEnvironment.getApplication()
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
        val exo = ExoPlayer.Builder(app).setLooper(Looper.getMainLooper()).build()
        val session = MediaSession.Builder(app, exo).setId("v180-${System.nanoTime()}").build()
        val conn = PlayerConnection(app, scope, { null }, buildController = {
            MediaController.Builder(app, session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync().await()
        })
        fun settle() = ShadowLooper.idleMainLooper(300, java.util.concurrent.TimeUnit.MILLISECONDS)
        try {
            conn.connect()
            settle()
            val list = songs(600)
            exo.setMediaItems(list.map { it.toMediaItem(null) })
            settle()
            assertEquals(list, conn.state.value.queue)
            val before = conn.state.value.queue
            repeat(3) { conn.next(); settle() }
            assertEquals(3, conn.state.value.index)
            assertEquals("s3", conn.state.value.current?.id)
            exo.shuffleModeEnabled = true
            exo.repeatMode = Player.REPEAT_MODE_ALL
            settle()
            assertTrue(conn.state.value.shuffle)
            assertSame("the queue was read again", before, conn.state.value.queue)
        } finally {
            scope.cancel(); session.release(); exo.release()
        }
    }
}
