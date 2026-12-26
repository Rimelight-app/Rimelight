package com.tonihk00.clearplay

import android.os.Looper
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.QueueStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.guava.await
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** 1.7.3 (U5): a song removed from the queue comes back once, in its place, and only into the same queue. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V173UndoTest {
    private val app get() = RuntimeEnvironment.getApplication()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var exo: ExoPlayer
    private lateinit var session: MediaSession
    private lateinit var conn: PlayerConnection
    private var server = "one"

    private fun song(id: String) = Song(id = id, title = "T $id", duration = 100)
    private fun idle() = repeat(20) { ShadowLooper.idleMainLooper(); Thread.sleep(2) }
    /** The session tells the controller a moment later, on a busy machine a longer one. */
    private fun <T> soon(want: T, what: String? = null, now: () -> T) { repeat(250) { if (now() != want) idle() }; assertEquals(what, want, now()) }
    private fun ids() = (0 until exo.mediaItemCount).map { exo.getMediaItemAt(it).mediaId }.joinToString("")

    @Before fun setUp() {
        exo = ExoPlayer.Builder(app).setLooper(Looper.getMainLooper()).build()
        // As PlaybackService: items cross to the session without their address and get it back there.
        session = MediaSession.Builder(app, exo).setId("undo-${System.nanoTime()}").setCallback(object : MediaSession.Callback {
            override fun onAddMediaItems(s: MediaSession, c: MediaSession.ControllerInfo, items: MutableList<androidx.media3.common.MediaItem>) =
                com.google.common.util.concurrent.Futures.immediateFuture(items.map { it.buildUpon().setUri(it.requestMetadata.mediaUri).build() }.toMutableList())
        }).build()
        conn = PlayerConnection(app, scope, { null }, serverKey = { server }, buildController = {
            MediaController.Builder(app, session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync().await()
        })
        conn.connect()
        repeat(200) { if (!conn.isConnected) idle() }
        assertTrue(conn.isConnected)
    }

    @After fun tearDown() { scope.cancel(); session.release(); exo.release() }

    private fun queue(s: String, at: Int = 0) { conn.play(s.map { song(it.toString()) }, at); idle(); exo.pause(); soon(s) { ids() } }
    private fun undo() { conn.undoRemove(conn.removed.value!!); idle() }

    @Test fun backInItsPlaceOnce() {
        queue("abcd", at = 1)
        conn.removeAt(2); idle()
        soon("abd") { ids() }; assertEquals("T c", conn.removed.value!!.title)
        val token = conn.removed.value!!
        undo()
        soon("abcd") { ids() }; assertEquals(1, exo.currentMediaItemIndex); assertNull(conn.removed.value)
        conn.undoRemove(token); idle()
        assertEquals("twice does nothing", "abcd", ids())
    }

    @Test fun firstLastAndTheRightCopy() {
        queue("abab", at = 1)
        conn.removeAt(0); idle(); undo(); soon("abab") { ids() }
        conn.removeAt(3); idle(); undo(); soon("abab") { ids() }
        conn.removeAt(2); idle(); soon("abb") { ids() }; undo(); soon("abab") { ids() }
        assertEquals(1, exo.currentMediaItemIndex)
    }

    @Test fun aRowDrawnBeforeTheQueueMovedStillMeansItsSong() {
        queue("abcd")
        exo.removeMediaItem(0); idle()
        conn.removeAt(2, "c"); idle()
        soon("bd") { ids() }
        conn.removeAt(0, "zz"); idle()
        assertEquals("a song that is gone: nothing", "bd", ids())
    }

    @Test fun thePlayingSongComesBackWithoutTakingOver() {
        queue("abc", at = 1)
        conn.removeAt(1); idle()
        assertEquals("c", exo.currentMediaItem!!.mediaId)
        undo()
        soon("abc") { ids() }; assertEquals("c", exo.currentMediaItem!!.mediaId); assertFalse(exo.playWhenReady)
    }

    @Test fun anEmptiedQueueComesBackPaused() {
        queue("a")
        conn.removeAt(0); idle(); soon("") { ids() }
        undo()
        soon("a") { ids() }; assertFalse(exo.playWhenReady)
    }

    @Test fun aSecondRemovalReplacesTheFirst() {
        queue("abcd")
        conn.removeAt(1); idle(); conn.removeAt(2); idle()
        assertEquals("T d", conn.removed.value!!.title)
        undo(); soon("acd") { ids() }
    }

    @Test fun otherChangesEndIt() {
        for (change in listOf<(ExoPlayer) -> Unit>(
            { it.removeMediaItem(0) }, { it.moveMediaItem(1, 0) }, { it.clearMediaItems() }, { it.shuffleModeEnabled = true },
        )) {
            exo.shuffleModeEnabled = false; queue("abcd"); conn.removeAt(2); idle()
            assertNotNull(conn.removed.value)
            change(exo)
            soon(null) { conn.removed.value }
        }
        queue("abcd"); conn.removeAt(2); idle(); queue("abcd")
        soon(null, "started again") { conn.removed.value }
        queue("abc"); conn.removeAt(2); idle(); queue("abc")
        soon(null, "started again, the last one") { conn.removed.value }
        queue("abc"); conn.removeAt(1); idle(); val t = conn.removed.value!!
        server = "two"; conn.undoRemove(t); idle()
        assertEquals("another account", "ac", ids())
    }

    @Test fun songsAddedAtTheEndDoNot() {
        queue("abc"); conn.removeAt(1); idle()
        exo.addMediaItem(exo.getMediaItemAt(0).buildUpon().setMediaId("z").build()); idle()
        undo()
        soon("abcz") { ids() }
    }

    @Test fun theSavedRangeIsWhatItWas() {
        fun old(size: Int, index: Int): Pair<IntRange, Int> {
            if (size <= 1000 || index !in 0 until size) return (0 until size) to index
            val before = minOf(index, 100); val start = index - before
            return (start until minOf(size, start + 1000)) to before
        }
        for (size in listOf(1, 999, 1000, 1001, 10_000)) for (i in listOf(0, 1, 99, 100, 101, size / 2, size - 1).filter { it < size }) {
            val keep = QueueStore.windowOf(size, i)
            assertEquals("$size/$i", old(size, i), keep to i - keep.first)
        }
    }
}
