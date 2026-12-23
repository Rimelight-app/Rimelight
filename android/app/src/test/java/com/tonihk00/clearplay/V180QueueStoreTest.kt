package com.tonihk00.clearplay

import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.QueueStore
import com.tonihk00.clearplay.player.QueueWatcher
import com.tonihk00.clearplay.player.SavedPlayback
import com.tonihk00.clearplay.player.SavedPosition
import com.tonihk00.clearplay.player.named
import com.tonihk00.clearplay.player.toMediaItem
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.nio.file.Files

/** 1.8.0 B4: queue.json holds the songs, position.json where playback is; one never speaks for the other's queue. */
@OptIn(ExperimentalCoroutinesApi::class)
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180QueueStoreTest {
    private val dir: File = Files.createTempDirectory("v180store").toFile()
    private val queueFile = dir.resolve("queue.json")
    private val positionFile = dir.resolve("position.json")
    private fun songs(n: Int, prefix: String = "s") = (0 until n).map { Song(id = "$prefix$it", title = "Song $it", album = "B", albumId = "b", duration = 100, server = "http://nd.local") }
    private fun load() = QueueStore(queueFile).load()

    private fun watcher(q: CountedQueue, scope: CoroutineScope, store: QueueStore = QueueStore(queueFile)) =
        QueueWatcher(q.player, scope, store, { "k" }, { true }, { false }, similarFor = { "seed" }, handoff = { null }, now = { 7L }, io = Dispatchers.Unconfined)

    /** What 1.7.3 does with queue.json: its class, its Json, no stamp. */
    private val old = Json { ignoreUnknownKeys = true; coerceInputValues = true; isLenient = true; encodeDefaults = true }

    @Test fun thePositionMovesOnWithoutTheSongs() {
        val store = QueueStore(queueFile)
        assertTrue(store.save(SavedPlayback("k", songs(5), 1, 10), "one"))
        val before = queueFile.readText()
        assertTrue(store.savePosition(SavedPosition(3, 42_000, shuffle = true, repeat = Player.REPEAT_MODE_ALL, endless = true, similarFor = "s3", savedAt = 9), "one"))
        assertEquals("the songs weren't written again", before, queueFile.readText())
        assertEquals(SavedPlayback("k", songs(5), 3, 42_000, shuffle = true, repeat = Player.REPEAT_MODE_ALL, endless = true, similarFor = "s3", savedAt = 9), load())
        assertFalse(dir.resolve("position.json.tmp").exists())
    }

    @Test fun killedBetweenTheTwoWritesTheSongsOwnPositionCounts() {
        val store = QueueStore(queueFile)
        store.save(SavedPlayback("k", songs(50), 40, 10), "one")
        store.savePosition(SavedPosition(41, 5_000), "one")
        // Another queue is written; then the process dies before its first position.
        store.save(SavedPlayback("k", songs(3, "new"), 1, 77), "two")
        assertEquals(1 to 77L, load()!!.let { it.index to it.positionMs })
        // A position for songs that aren't there (any more) is refused.
        assertFalse(store.savePosition(SavedPosition(41, 5_000), "one"))
        assertFalse("another process' file: write the songs first", QueueStore(queueFile).savePosition(SavedPosition(2, 1), "two"))
        assertEquals(1 to 77L, load()!!.let { it.index to it.positionMs })
        positionFile.writeText("{ half a fi")
        assertEquals("a damaged position is no position", 1 to 77L, load()!!.let { it.index to it.positionMs })
    }

    @Test fun aFileFrom173Loads() {
        val saved = SavedPlayback("k", songs(4), 2, 1_234, shuffle = true, queueName = "Mix", savedAt = 3)
        queueFile.writeText(old.encodeToString(SavedPlayback.serializer(), saved))
        assertEquals(saved, load())
    }

    @Test fun to173AndBackKeepsTheNewestQueue() {
        val store = QueueStore(queueFile)
        store.save(SavedPlayback("k", songs(9), 1, 0))
        store.savePosition(SavedPosition(8, 60_000), "")
        // 1.7.3 reads 1.8.0's file, plays something else and saves its way; position.json stays from 1.8.0.
        val there = old.decodeFromString(SavedPlayback.serializer(), queueFile.readText())
        assertEquals(songs(9), there.songs)
        queueFile.writeText(old.encodeToString(SavedPlayback.serializer(), SavedPlayback("k", songs(6, "old"), 5, 9_000)))
        assertEquals("old5" to 9_000L, load()!!.let { it.songs[it.index].id to it.positionMs })
    }

    @Test fun signOutDeletesBoth() {
        val store = QueueStore(queueFile)
        store.save(SavedPlayback("k", songs(3), 0, 0), "a")
        store.savePosition(SavedPosition(1, 5), "a")
        store.clear()
        assertFalse(queueFile.exists() || positionFile.exists())
        assertFalse("a late position brings nothing back", store.savePosition(SavedPosition(2, 5), "a"))
        assertNull(store.load())
    }

    @Test fun aBrokenEntryBeforeTheCurrentSongKeepsItCurrent() {
        queueFile.writeText("""{"server":"k","stamp":"x","songs":[{"id":"a"},{"title":"no id"},{"id":"b"},{"id":"c"}],"index":0,"positionMs":0}""")
        positionFile.writeText("""{"stamp":"x","index":3,"positionMs":5000}""")
        assertEquals("c" to 5_000L, load()!!.let { it.songs[it.index].id to it.positionMs })
    }

    // ---------------------------------------------------------------- with the watcher

    @Test fun songChangesAndPausesOnlyMoveThePosition() = runTest(UnconfinedTestDispatcher()) {
        val q = CountedQueue(songs(30).map { it.toMediaItem(null) }.named("Mix"), 2)
        val w = watcher(q, backgroundScope)
        w.save()?.join()
        val written = queueFile.readText()
        q.next(w)
        q.position = 33_000
        q.playing = true
        q.tell(w, Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED)
        q.playing = false
        q.tell(w, Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED)
        assertEquals("queue.json is as it was", written, queueFile.readText())
        val back = load()!!
        assertEquals(songs(30), back.songs)
        assertEquals(listOf(3, 33_000L, true, "seed", "Mix", 7L), listOf(back.index, back.positionMs, back.endless, back.similarFor, back.queueName, back.savedAt))
    }

    @Test fun thirtySecondsAreTheMostThatIsLost() = runTest(UnconfinedTestDispatcher()) {
        val q = CountedQueue(songs(30).map { it.toMediaItem(null) }, 2)
        val w = watcher(q, backgroundScope)
        q.playing = true
        q.tell(w, Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED)
        repeat(3) { q.position += 30_000; advanceTimeBy(30_001) }
        assertTrue("position ${load()?.positionMs}", load()!!.positionMs >= 60_000)
    }

    @Test fun anEditWritesTheSongsAgain() = runTest(UnconfinedTestDispatcher()) {
        val all = songs(8).map { it.toMediaItem(null) }
        val q = CountedQueue(all, 2)
        val w = watcher(q, backgroundScope)
        w.save()?.join()
        q.items = all.take(3) + all[1] + all.drop(3)
        q.tell(w, Player.EVENT_TIMELINE_CHANGED, timeline = Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED)
        advanceTimeBy(2_001)
        val back = load()!!
        assertEquals("the same song twice", listOf("s0", "s1", "s2", "s1", "s3", "s4", "s5", "s6", "s7"), back.songs.map { it.id })
        assertEquals(listOf("s0", "s1", "s2", "s1", "s3", "s4", "s5", "s6", "s7"), w.ids)
        // The second copy plays now: the place counts, not the song.
        q.index = 3
        q.tell(w, Player.EVENT_MEDIA_ITEM_TRANSITION, transition = Player.MEDIA_ITEM_TRANSITION_REASON_SEEK)
        assertEquals(3, load()!!.index)
        // The same songs under another name are another queue to the car.
        q.items = q.items.named("Mix")
        q.tell(w, Player.EVENT_TIMELINE_CHANGED, timeline = Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED)
        w.saveBlocking()
        assertEquals("Mix", load()!!.queueName)
    }

    @Test fun pastTheSavedPartANewPartIsWritten() = runTest(UnconfinedTestDispatcher()) {
        val q = CountedQueue(songs(3_000).map { it.toMediaItem(null) }, 0)
        val w = watcher(q, backgroundScope)
        w.save()?.join()
        assertEquals("s999", load()!!.songs.last().id)
        q.index = 998
        q.next(w)
        assertEquals("s999" to 999, load()!!.let { it.songs[it.index].id to it.index })
        q.next(w)
        val back = load()!!
        assertEquals("s1000" to 100, back.songs[back.index].id to back.index)
        assertEquals(1_000, back.songs.size)
        // Back before the part that is saved now.
        q.index = 500
        q.tell(w, Player.EVENT_MEDIA_ITEM_TRANSITION, transition = Player.MEDIA_ITEM_TRANSITION_REASON_SEEK)
        assertEquals("s500", load()!!.let { it.songs[it.index].id })
    }

    /** The service ends while the songs still wait for their turn to be written: both arrive. */
    @Test fun theServiceStopsBeforeTheSongsWereWritten() = runTest(UnconfinedTestDispatcher()) {
        val never = CoroutineScope(kotlinx.coroutines.test.StandardTestDispatcher(kotlinx.coroutines.test.TestCoroutineScheduler()))
        val store = QueueStore(queueFile)
        store.save(SavedPlayback("k", songs(40, "earlier"), 30, 1))
        val q = CountedQueue(songs(5).map { it.toMediaItem(null) }, 4)
        q.position = 9_000
        val w = watcher(q, never, store)
        w.save() // stays in the scope that ends
        w.saveBlocking()
        assertEquals("s4" to 9_000L, load()!!.let { it.songs[it.index].id to it.positionMs })
    }

    @Test fun aWriteThatFailedIsMadeUpFor() = runTest(UnconfinedTestDispatcher()) {
        val q = CountedQueue(songs(5).map { it.toMediaItem(null) }, 1)
        val w = watcher(q, backgroundScope)
        queueFile.mkdirs(); queueFile.resolve("in the way").writeText("x")
        w.save()?.join()
        assertNull(load())
        queueFile.deleteRecursively()
        q.next(w)
        assertEquals("s2", load()!!.let { it.songs[it.index].id })
    }
}
