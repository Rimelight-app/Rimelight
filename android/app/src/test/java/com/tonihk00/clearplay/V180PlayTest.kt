package com.tonihk00.clearplay

import android.os.Looper
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.QueueStore
import com.tonihk00.clearplay.player.QueueWatcher
import com.tonihk00.clearplay.player.SongBook
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.guava.await
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.nio.file.Files

/** 1.8.0 B2: a long queue is built off the main thread, and of two quick taps the last one wins. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180PlayTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var exo: ExoPlayer
    private lateinit var session: MediaSession
    private lateinit var conn: PlayerConnection
    private lateinit var watcher: QueueWatcher
    private var now = 0L
    /** The thread that long queues are built on: runs a build only when told to. */
    private val waiting = java.util.concurrent.LinkedBlockingQueue<Runnable>()
    private val builder = object : kotlinx.coroutines.CoroutineDispatcher() {
        override fun dispatch(context: kotlin.coroutines.CoroutineContext, block: Runnable) { waiting += block }
    }

    private fun song(id: String, title: String = "T $id") = Song(id = id, title = title, artist = "A", album = "B", albumId = "b", bitDepth = 24, duration = 100, server = "http://nd.local")
    private fun songs(prefix: String, n: Int) = (0 until n).map { song("$prefix$it") }
    private fun settle() = ShadowLooper.idleMainLooper(300, java.util.concurrent.TimeUnit.MILLISECONDS)
    /** Lets every build run, also those that start only after the one before them. */
    private fun build() { settle(); while (true) { (waiting.poll() ?: break).run(); settle() } }
    private fun ids() = (0 until exo.mediaItemCount).map { exo.getMediaItemAt(it).mediaId }

    @Before fun setUp() {
        SongBook.clear()
        SongBook.clock = { now }
        exo = ExoPlayer.Builder(app).setLooper(Looper.getMainLooper()).build()
        watcher = QueueWatcher(exo, scope, QueueStore(Files.createTempDirectory("book").resolve("queue.json").toFile()), { "k" }, { false }, { false }, handoff = { null })
        exo.addListener(watcher)
        session = MediaSession.Builder(app, exo).setId("play-${System.nanoTime()}").setCallback(object : MediaSession.Callback {
            override fun onAddMediaItems(s: MediaSession, c: MediaSession.ControllerInfo, items: MutableList<androidx.media3.common.MediaItem>) =
                com.google.common.util.concurrent.Futures.immediateFuture(items.map { it.buildUpon().setUri(it.requestMetadata.mediaUri).build() }.toMutableList())
        }).build()
        conn = PlayerConnection(app, scope, { null }, builder = builder, buildController = {
            MediaController.Builder(app, session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync().await()
        })
        conn.connect()
        settle()
        assertTrue(conn.isConnected)
    }

    @After fun tearDown() {
        scope.cancel(); session.release(); exo.release()
        SongBook.clock = { System.nanoTime() / 1_000_000 }
        SongBook.clear()
    }

    // ---------------------------------------------------------------- building

    @Test fun aLongQueueIsBuiltOffTheMainThread() {
        conn.play(songs("a", 1_000), 700)
        settle()
        assertEquals("nothing on the main thread yet", 0, exo.mediaItemCount)
        assertEquals(1, waiting.size)
        build()
        assertEquals(1_000, exo.mediaItemCount)
        assertEquals("a700", exo.currentMediaItem?.mediaId)
        assertEquals("a700", conn.state.value.current?.id)
    }

    @Test fun ofTwoQuickTapsTheLastOneWins() {
        conn.play(songs("a", 1_000))
        settle()
        conn.play(songs("b", 500))
        build()
        assertEquals("b0" to 500, ids().first() to ids().size)
        // A long queue, then a short one that needs no building.
        conn.play(songs("c", 1_000))
        settle()
        conn.play(songs("d", 3))
        build()
        assertEquals(listOf("d0", "d1", "d2"), ids())
    }

    @Test fun additionsKeepTheirOrder() {
        conn.play(songs("a", 30))
        conn.addToQueue(songs("b", 2))
        conn.addToQueue(songs("c", 40))
        conn.playNext(songs("d", 1))
        build()
        assertEquals(listOf("a0", "d0") + (1 until 30).map { "a$it" } + listOf("b0", "b1") + (0 until 40).map { "c$it" }, ids())
    }

    @Test fun nothingComesAfterSignOutOrClear() {
        conn.play(songs("a", 3))
        settle()
        conn.addToQueue(songs("b", 100))
        settle()
        conn.clearQueue()
        build()
        assertEquals(listOf("a0"), ids())
        conn.play(songs("c", 100))
        settle()
        conn.reset()
        build()
        assertEquals(emptyList<String>(), ids())
        assertFalse(exo.playWhenReady && exo.mediaItemCount > 0)
    }

    /** Shuffle library asks the server first: an album tapped meanwhile stays. */
    @Test fun aSlowShuffleLibraryDoesNotReplaceALaterTap() {
        val answer = CompletableDeferred<List<Song>>()
        conn.library = { object : com.tonihk00.clearplay.data.api.MusicLibrary by FakeServer.client {
            override suspend fun randomSongs(size: Int, genre: String?) = answer.await()
        } }
        conn.shuffleLibrary()
        settle()
        conn.play(songs("tapped", 2))
        settle()
        answer.complete(songs("random", 100))
        build()
        assertEquals(listOf("tapped0", "tapped1"), ids())
    }

    @Test fun resumeAsksOnce() {
        val dir = Files.createTempDirectory("resume")
        val store = QueueStore(dir.resolve("queue.json").toFile())
        store.save(com.tonihk00.clearplay.player.SavedPlayback("k", songs("a", 300), 7, 4_000, shuffle = true))
        val c2 = PlayerConnection(app, scope, { null }, store = store, serverKey = { "k" }, builder = builder, buildController = {
            MediaController.Builder(app, session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync().await()
        })
        c2.connect()
        settle()
        assertTrue(c2.resume(play = false))
        settle()
        // The widget's tap asks again while the queue is still being built: it isn't started over.
        assertTrue(c2.resume(play = false))
        assertEquals(1, waiting.size)
        build()
        assertEquals(300, exo.mediaItemCount)
        assertEquals("a7", exo.currentMediaItem?.mediaId)
        assertTrue(exo.shuffleModeEnabled)
        assertFalse(exo.playWhenReady)
    }

    /** 1.8.1: the saved queue is read off the main thread; a song tapped while it is being read stays. */
    @Test fun resumeReadsInTheBackgroundAndGivesWayToATap() {
        val dir = Files.createTempDirectory("resume")
        val store = QueueStore(dir.resolve("queue.json").toFile())
        store.save(com.tonihk00.clearplay.player.SavedPlayback("k", songs("a", 300), 7, 4_000))
        val c2 = PlayerConnection(app, scope, { null }, store = store, serverKey = { "k" }, builder = builder, buildController = {
            MediaController.Builder(app, session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync().await()
        })
        c2.connect()
        settle()
        fun ask(): kotlinx.coroutines.Deferred<Boolean> = scope.async(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { c2.resumeSoon(play = false) }
        fun answer(d: kotlinx.coroutines.Deferred<Boolean>): Boolean {
            val end = System.currentTimeMillis() + 10_000
            while (!d.isCompleted && System.currentTimeMillis() < end) { settle(); Thread.sleep(5) }
            @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class) return d.getCompleted()
        }
        val first = ask()
        assertFalse("not read while the main thread waits", first.isCompleted)
        c2.play(songs("tapped", 2))
        assertTrue(answer(first))
        build()
        assertEquals(listOf("tapped0", "tapped1"), ids())

        exo.clearMediaItems()
        settle()
        assertTrue(answer(ask()))
        build()
        assertEquals(300, exo.mediaItemCount)
        assertEquals("a7", exo.currentMediaItem?.mediaId)

        exo.clearMediaItems()
        settle()
        store.clear()
        assertFalse("nothing saved", answer(ask()))
    }
}
