package com.tonihk00.clearplay

import android.os.Looper
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.QueueStore
import com.tonihk00.clearplay.player.QueueTitle
import com.tonihk00.clearplay.player.QueueWatcher
import com.tonihk00.clearplay.player.SongBook
import com.tonihk00.clearplay.player.named
import com.tonihk00.clearplay.player.queueName
import com.tonihk00.clearplay.player.toMediaItem
import com.tonihk00.clearplay.player.toSong
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.guava.await
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.nio.file.Files
import java.util.concurrent.Executors

/** 1.8.0 B1: queue items carry no song any more, the SongBook has them. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180SongBookTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var exo: ExoPlayer
    private lateinit var session: MediaSession
    private lateinit var conn: PlayerConnection
    private lateinit var watcher: QueueWatcher
    private var now = 0L
    private fun song(id: String, title: String = "T $id") = Song(id = id, title = title, artist = "A", album = "B", albumId = "b", bitDepth = 24, duration = 100, server = "http://nd.local")
    private fun songs(prefix: String, n: Int) = (0 until n).map { song("$prefix$it") }
    private fun settle() = ShadowLooper.idleMainLooper(300, java.util.concurrent.TimeUnit.MILLISECONDS)

    @Before fun setUp() {
        SongBook.clear()
        SongBook.clock = { now }
        exo = ExoPlayer.Builder(app).setLooper(Looper.getMainLooper()).build()
        watcher = QueueWatcher(exo, scope, QueueStore(Files.createTempDirectory("book").resolve("queue.json").toFile()), { "k" }, { false }, { false }, handoff = { null })
        exo.addListener(watcher)
        session = MediaSession.Builder(app, exo).setId("book-${System.nanoTime()}").setCallback(object : MediaSession.Callback {
            override fun onAddMediaItems(s: MediaSession, c: MediaSession.ControllerInfo, items: MutableList<androidx.media3.common.MediaItem>) =
                com.google.common.util.concurrent.Futures.immediateFuture(items.map { it.buildUpon().setUri(it.requestMetadata.mediaUri).build() }.toMutableList())
        }).build()
        conn = PlayerConnection(app, scope, { null }, buildController = {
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

    // ---------------------------------------------------------------- the item and the book

    @Test fun anItemCarriesNoSongButFindsIt() {
        val s = song("x").copy(userRating = 4, genre = "Folk", samplingRate = 96_000)
        val item = s.toMediaItem(null).named("Mix")
        assertEquals("only its server and the queue's name", setOf("cp.server", "cp.queue"), item.mediaMetadata.extras!!.keySet().toSet())
        assertSame(s, item.toSong())
        assertEquals("Mix", item.queueName)
        // For the notification, Bluetooth and the car.
        item.mediaMetadata.let { m ->
            assertEquals(listOf("T x", "A", "B", 100_000L), listOf(m.title, m.artist, m.albumTitle, m.durationMs))
        }
    }

    @Test fun theSameIdOnAnotherServerIsAnotherSong() {
        val here = song("1", "Here").toMediaItem(null)
        val there = song("1", "There").copy(server = "http://other").toMediaItem(null)
        val phone = song("local:1", "Phone").copy(server = null).toMediaItem(null)
        assertEquals(listOf("Here", "There", "Phone"), listOf(here, there, phone).map { it.toSong().title })
    }

    @Test fun unknownToTheBookThePlainDataCounts() {
        val item = song("x").toMediaItem(null)
        SongBook.clear()
        assertEquals(Song(id = "x", title = "T x", artist = "A", album = "B", duration = 100, server = "http://nd.local"), item.toSong())
    }

    @Test fun songsThatLeftTheQueueAreLetGo() {
        exo.setMediaItems(songs("a", 100).map { it.toMediaItem(null) })
        settle()
        assertEquals(100, SongBook.size)
        exo.removeMediaItems(10, 100)
        settle()
        assertEquals(10, SongBook.size)
        exo.setMediaItems(songs("b", 5).map { it.toMediaItem(null) })
        settle()
        assertEquals(5, SongBook.size)
        exo.clearMediaItems()
        settle()
        assertEquals(0, SongBook.size)
    }

    @Test fun songsOnTheirWayIntoTheQueueStay() {
        val coming = songs("new", 3).map { it.toMediaItem(null) }
        // Meanwhile the old queue changes; the new songs aren't in it yet.
        exo.setMediaItems(songs("a", 4).map { it.toMediaItem(null) })
        settle()
        assertEquals(7, SongBook.size)
        exo.setMediaItems(coming)
        settle()
        assertEquals(24, exo.getMediaItemAt(1).toSong().bitDepth)
        // Built, but never played: gone a minute later, with the next edit.
        songs("never", 3).forEach { it.toMediaItem(null) }
        now += 61_000
        exo.removeMediaItem(0)
        settle()
        assertEquals(2, SongBook.size)
    }

    @Test fun undoBringsTheWholeSongBack() {
        exo.setMediaItems(songs("a", 6).map { it.toMediaItem(null) })
        settle()
        conn.removeAt(2)
        settle()
        assertNull("let go with the queue", SongBook.get("a2", "http://nd.local"))
        now += 120_000
        conn.undoRemove(conn.removed.value!!)
        settle()
        assertEquals(songs("a", 6), conn.state.value.queue)
        assertEquals(24, exo.getMediaItemAt(2).toSong().bitDepth)
    }

    @Test fun theQueueTitleStillKnowsAnAlbum() {
        val album = songs("a", 12).map { it.toMediaItem(null) }
        assertEquals("B", QueueTitle.of(false, album.map(QueueTitle::entry)))
        val another = song("z").copy(albumId = "another B").toMediaItem(null)
        assertEquals("two albums of one name", QueueTitle.QUEUE, QueueTitle.of(false, (album + another).map(QueueTitle::entry)))
    }

    @Test fun anyThread() {
        val pool = Executors.newFixedThreadPool(4)
        val work = (0 until 4).map { t ->
            pool.submit { repeat(2_000) { i -> song("$t-$i").toMediaItem(null); if (i % 100 == 0) SongBook.queueIs(emptyList()) } }
        }
        work.forEach { it.get() }
        pool.shutdown()
        assertNotNull(SongBook.get("3-1999", "http://nd.local"))
    }
}
