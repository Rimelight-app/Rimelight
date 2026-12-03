package com.tonihk00.clearplay

import android.content.ComponentName
import android.content.Intent
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaBrowser
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.auto.FakeAutoSource
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlaybackService
import com.tonihk00.clearplay.player.QueueStore
import com.tonihk00.clearplay.player.SavedPlayback
import com.tonihk00.clearplay.player.SimilarFiller
import com.tonihk00.clearplay.player.SimilarSource
import com.tonihk00.clearplay.player.queueItems
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.util.concurrent.TimeUnit

/** Answers from canned lists and records every request. */
internal class FakeSimilar(
    val by2: List<Song> = emptyList(), val by: List<Song> = emptyList(),
    val genre: List<Song> = emptyList(), val random: List<Song> = emptyList(), val fail: Boolean = false,
) : SimilarSource {
    val calls = ArrayList<String>()
    override suspend fun similarSongs(id: String, count: Int): List<Song> { calls += "similar:$id:$count"; if (fail) error("down"); return by }
    override suspend fun similarSongs2(artistId: String, count: Int): List<Song> { calls += "similar2:$artistId:$count"; if (fail) error("down"); return by2 }
    override suspend fun randomSongs(size: Int, genre: String?): List<Song> { calls += "random:$genre:$size"; if (fail) error("down"); return if (genre != null) this.genre else random }
}

/** 1.6.3 §4 Keep playing similar music (the desktop's rules, v0.6.3). */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SimilarMusicTest {
    private val app = RuntimeEnvironment.getApplication()
    private val all = FakeServer.songs
    private val seed = all.first { it.albumId == "al1" }

    private fun others(n: Int, from: Int = 0) = all.filter { it.albumId != "al1" }.drop(from).take(n)

    // ---- §4 the trigger and the seed

    @Test fun refillsOnlyWhenTheLastSongStarts() {
        val off = Player.REPEAT_MODE_OFF
        assertTrue(SimilarFiller.shouldFill(true, false, off, 3, hasNext = false, seed, null))
        assertFalse("not the last song", SimilarFiller.shouldFill(true, false, off, 3, hasNext = true, seed, null))
        assertFalse("setting off", SimilarFiller.shouldFill(false, false, off, 3, false, seed, null))
        assertFalse("shuffle library wins", SimilarFiller.shouldFill(true, true, off, 3, false, seed, null))
        assertFalse("repeat all", SimilarFiller.shouldFill(true, false, Player.REPEAT_MODE_ALL, 3, false, seed, null))
        assertFalse("repeat one", SimilarFiller.shouldFill(true, false, Player.REPEAT_MODE_ONE, 3, false, seed, null))
        assertFalse("once per song", SimilarFiller.shouldFill(true, false, off, 3, false, seed, seed.id))
        assertTrue("another song", SimilarFiller.shouldFill(true, false, off, 3, false, seed, "other"))
        assertFalse("a phone song (no server id)", SimilarFiller.shouldFill(true, false, off, 1, false, seed.copy(id = Song.LOCAL_PREFIX + "42"), null))
        assertFalse("empty queue", SimilarFiller.shouldFill(true, false, off, 0, false, null, null))
    }

    @Test fun theDesktopsRequestChain() = runBlocking {
        // artist first (similar2 40), then the song (40), then its genre (30), then anything (30)
        val src = FakeSimilar()
        assertEquals(emptyList<Song>(), SimilarFiller.pick(src, seed, emptySet()))
        assertEquals(listOf("similar2:${seed.artistId}:40", "similar:${seed.id}:40", "random:Synthpop:30", "random:null:30"), src.calls)
        // the first answer with 5 new songs wins
        val byArtist = FakeSimilar(by2 = others(4) + seed, by = others(6, 4))
        assertEquals(others(6, 4), SimilarFiller.pick(byArtist, seed, setOf(seed.id)))
        assertEquals(2, byArtist.calls.size)
        // never more than 25
        val many = FakeSimilar(by2 = List(40) { Song("x$it", "Song $it") })
        assertEquals(25, SimilarFiller.pick(many, seed, emptySet()).size)
        // no artist id or genre: those requests are skipped
        val bare = FakeSimilar(random = others(5))
        assertEquals(others(5), SimilarFiller.pick(bare, seed.copy(artistId = null, genre = null), emptySet()))
        assertEquals(listOf("similar:${seed.id}:40", "random:null:30"), bare.calls)
    }

    @Test fun duplicatesAreLeftOut() = runBlocking {
        val queue = others(3).map { it.id }.toSet() + seed.id
        val got = SimilarFiller.pick(FakeSimilar(by2 = others(9) + others(9) + seed), seed, queue)
        assertEquals(others(9).drop(3), got)
        assertTrue(got.none { it.id in queue })
        assertEquals(got.size, got.map { it.id }.toSet().size)
    }

    @Test fun failuresAndEmptyAnswersAddNothing() = runBlocking {
        val down = FakeSimilar(fail = true)
        assertEquals(emptyList<Song>(), SimilarFiller.pick(down, seed, emptySet()))
        assertEquals("each request once, no loop", 4, down.calls.size)
    }

    // ---- QueueStore: the refill's seed survives a restart like shuffle library

    @Test fun theSeedSurvivesARestart() {
        val dir = java.nio.file.Files.createTempDirectory("sim").toFile()
        val store = QueueStore(dir.resolve("queue.json"))
        store.save(SavedPlayback("u@s", FakeServer.album("al4").song, 2, 1000, endless = true, similarFor = "al4-s3"))
        val back = store.load()!!
        assertEquals("al4-s3", back.similarFor)
        assertTrue(back.endless)
        store.save(SavedPlayback("u@s", FakeServer.album("al4").song, 2, 1000))
        assertNull(store.load()!!.similarFor)
        dir.deleteRecursively()
    }

    // ---- the real service

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    private fun <T> await(f: ListenableFuture<T>): T {
        val end = System.currentTimeMillis() + 10_000
        while (!f.isDone) {
            shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS)
            if (System.currentTimeMillis() > end) throw AssertionError("timed out")
            Thread.sleep(2)
        }
        idle()
        return f.get()
    }

    private fun waitFor(cond: () -> Boolean): Boolean {
        val end = System.currentTimeMillis() + 10_000
        while (!cond() && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS); Thread.sleep(2) }
        idle()
        return cond()
    }

    private fun withService(similar: Boolean, block: (MediaBrowser) -> Unit) {
        val cp = app as ClearPlayApp
        PlaybackService.sourceForTests = FakeAutoSource()
        PlaybackService.similarForTests = FakeServer.client
        PlaybackService.similarOnForTests = similar
        val service = Robolectric.buildService(PlaybackService::class.java).create()
        try {
            val component = ComponentName(app, PlaybackService::class.java)
            val binder = service.get().onBind(Intent(MediaLibraryService.SERVICE_INTERFACE).setComponent(component))
            shadowOf(app).setComponentNameAndServiceForBindServiceForIntent(
                Intent(MediaLibraryService.SERVICE_INTERFACE).setClassName(app.packageName, component.className), component, binder,
            )
            shadowOf(app).setComponentNameAndServiceForBindService(component, binder)
            val browser = await(MediaBrowser.Builder(app, SessionToken(app, component)).buildAsync())
            block(browser)
            browser.release()
        } finally {
            runCatching { service.destroy() }
            PlaybackService.sourceForTests = null
            PlaybackService.similarForTests = null
            PlaybackService.similarOnForTests = null
            cp.queueFiller.setEndless(false)
            idle()
        }
    }

    private fun lastThree() = queueItems(FakeServer.album("al4").song.takeLast(3), FakeServer.client, null)

    @Test fun settingOnAddsSongsBeforeTheLastEnds() = withService(similar = true) { b ->
        b.setMediaItems(lastThree(), 0, 0L)
        b.prepare()
        waitFor { b.mediaItemCount == 3 }
        idle()
        assertEquals("not yet: two songs to go", 3, b.mediaItemCount)
        b.seekToDefaultPosition(2)
        assertTrue("added while the last song plays", waitFor { b.mediaItemCount > 3 })
        assertEquals(2, b.currentMediaItemIndex)
        val ids = (0 until b.mediaItemCount).map { b.getMediaItemAt(it).mediaId }
        assertEquals("no duplicates", ids.size, ids.toSet().size)
        assertTrue("at most 25", b.mediaItemCount - 3 <= SimilarFiller.MAX_ADD)
        // items built like the app's: stream URLs with the song's metadata (covers)
        val added = b.getMediaItemAt(3)
        assertTrue(added.mediaMetadata.artworkUri != null || added.mediaMetadata.artworkData != null)
    }

    @Test fun settingOffTheQueueEnds() = withService(similar = false) { b ->
        b.setMediaItems(lastThree(), 2, 0L)
        b.prepare()
        waitFor { b.mediaItemCount == 3 }
        assertFalse(waitFor { b.mediaItemCount > 3 })
        assertEquals(3, b.mediaItemCount)
    }

    /** Both refills on one player, as the service has them (a real ExoPlayer; no service). */
    private class TwoFillers(app: android.app.Application, val similarSrc: FakeSimilar, similarOn: Boolean = true) {
        private val scope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + kotlinx.coroutines.Dispatchers.Main.immediate)
        var random = 0
        val library = object : com.tonihk00.clearplay.data.api.MusicLibrary by FakeServer.client {
            override suspend fun randomSongs(size: Int, genre: String?) = List(size) { Song("r${random++}", "Random $random") }
        }
        val shuffle = com.tonihk00.clearplay.player.QueueFiller(scope, { library }) { queueItems(it, FakeServer.client, null) }
        val similar = SimilarFiller(scope, { similarOn }, { similarSrc }, { shuffle.endless.value }) { queueItems(it, FakeServer.client, null) }
        val player = androidx.media3.exoplayer.ExoPlayer.Builder(app).build().also { shuffle.attach(it); similar.attach(it) }
        fun release() { player.release(); scope.coroutineContext[kotlinx.coroutines.Job]?.cancel() }
    }

    @Test fun shuffleLibraryRefillsAndSimilarMusicStaysOut() {
        // The last song then is a random one without an artist id: its song's similar songs answer.
        val f = TwoFillers(app, FakeSimilar(by = others(10)))
        try {
            f.player.setMediaItems(queueItems(FakeServer.album("al4").song.take(6), FakeServer.client, null))
            f.shuffle.setEndless(true)
            f.player.seekTo(5, 0)
            assertTrue("shuffle library refills", waitFor { f.player.mediaItemCount > 6 })
            assertEquals(56, f.player.mediaItemCount)
            assertTrue("similar music did not ask", f.similarSrc.calls.isEmpty())
            // shuffle library off: now similar music fills at the last song
            f.shuffle.setEndless(false)
            f.player.seekTo(f.player.mediaItemCount - 1, 0)
            assertTrue(waitFor { f.player.mediaItemCount > 56 })
            assertEquals(1, f.similarSrc.calls.size)
            assertEquals(66, f.player.mediaItemCount)
        } finally { f.release() }
    }

    @Test fun anEmptyAnswerEndsTheQueueWithoutALoop() {
        val f = TwoFillers(app, FakeSimilar())
        try {
            f.player.setMediaItems(queueItems(FakeServer.album("al4").song.takeLast(3), FakeServer.client, null))
            f.player.seekTo(2, 0)
            waitFor { f.similarSrc.calls.size >= 4 }
            idle()
            assertEquals("each request once", 4, f.similarSrc.calls.size)
            assertEquals(3, f.player.mediaItemCount)
            f.player.seekTo(1, 0); idle(); f.player.seekTo(2, 0); idle()
            assertEquals("not asked again for the same song", 4, f.similarSrc.calls.size)
        } finally { f.release() }
    }

    @Test fun settingOffNothingIsAsked() {
        val f = TwoFillers(app, FakeSimilar(by2 = others(10)), similarOn = false)
        try {
            f.player.setMediaItems(queueItems(FakeServer.album("al4").song.takeLast(3), FakeServer.client, null))
            f.player.seekTo(2, 0); idle()
            assertTrue(f.similarSrc.calls.isEmpty())
            assertEquals(3, f.player.mediaItemCount)
        } finally { f.release() }
    }
}
