package com.tonihk00.clearplay

import android.os.Looper
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.toMediaItem
import com.tonihk00.clearplay.player.toSong
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.guava.await
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** 1.7.2 (C3, L2): the queue is read again only when it can have changed; every seek is announced. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V172PlayerStateTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var exo: ExoPlayer
    private lateinit var session: MediaSession
    private lateinit var controller: MediaController
    private lateinit var conn: PlayerConnection
    private val songs get() = FakeServer.songs
    private val queue get() = conn.state.value.queue

    private fun settle() = ShadowLooper.idleMainLooper(300, java.util.concurrent.TimeUnit.MILLISECONDS)

    @Before fun setUp() {
        val app = RuntimeEnvironment.getApplication()
        exo = ExoPlayer.Builder(app).setLooper(Looper.getMainLooper()).build()
        session = MediaSession.Builder(app, exo).setId("v172-${System.nanoTime()}").build()
        conn = PlayerConnection(app, scope, { FakeServer.client }, buildController = {
            MediaController.Builder(app, session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync().await().also { controller = it }
        })
        conn.connect()
        settle()
        assertTrue(conn.isConnected)
    }

    @After fun tearDown() {
        scope.cancel()
        session.release()
        exo.release()
    }

    /** What a full read of the controller gives. */
    private fun oracle(): List<Song> = (0 until controller.mediaItemCount).map { controller.getMediaItemAt(it).toSong() }

    private fun load(list: List<Song> = songs.take(6) + songs[0]) {
        exo.setMediaItems(list.map { it.toMediaItem(FakeServer.client) })
        settle()
        assertEquals(list, queue)
    }

    @Test fun pauseAndSeekKeepTheQueue() {
        load()
        val before = queue
        controller.playWhenReady = true
        settle()
        controller.playWhenReady = false
        settle()
        controller.seekTo(0, 5_000)
        settle()
        controller.setPlaybackSpeed(1.25f)
        settle()
        assertSame("not read again", before, queue)
        assertEquals(oracle(), queue)
    }

    @Test fun everyEditOfTheQueueIsSeen() {
        load()
        fun edit(what: String, block: () -> Unit) {
            val before = queue
            block()
            settle()
            assertEquals(what, oracle(), queue)
            assertNotSame(what, before, queue)
        }
        edit("move") { controller.moveMediaItem(0, 3) }
        edit("remove a duplicate") { controller.removeMediaItem(6) }
        edit("add") { controller.addMediaItem(songs[9].toMediaItem(FakeServer.client)) }
        edit("replace, same count") { controller.replaceMediaItem(2, songs[12].toMediaItem(FakeServer.client)) }
        edit("another list, same count") { exo.setMediaItems(songs.takeLast(controller.mediaItemCount).map { it.toMediaItem(FakeServer.client) }) }
        edit("clear") { controller.clearMediaItems() }
        assertEquals(emptyList<Song>(), queue)
    }

    @Test fun aPausedSeekIsAnnouncedAlthoughTheStateIsEqual() {
        load()
        val state = conn.state.value
        val t = conn.timing.value
        // By item: nothing is prepared here, and seeking within an unprepared item isn't offered.
        controller.seekTo(0, 9_000)
        settle()
        assertEquals("the screens' state can't tell", state, conn.state.value)
        assertTrue("$t, then ${conn.timing.value}", conn.timing.value.revision > t.revision)
        assertTrue("a seek is a jump", conn.timing.value.jumps > t.jumps)
        assertEquals(9_000, conn.positionMs)
        val next = conn.timing.value
        controller.setPlaybackSpeed(1.5f)
        settle()
        assertEquals(1.5f, conn.timing.value.speed, 0f)
        assertEquals("a speed change is no jump", next.jumps, conn.timing.value.jumps)
        controller.repeatMode = Player.REPEAT_MODE_ONE
        settle()
        assertEquals(Player.REPEAT_MODE_ONE, conn.state.value.repeat)
    }
}
