package com.tonihk00.clearplay.auto

import android.content.ComponentName
import android.content.Intent
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaBrowser
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.player.AutoBrowser
import com.tonihk00.clearplay.player.AutoPlay
import com.tonihk00.clearplay.player.AutoSource
import com.tonihk00.clearplay.player.PlaybackService
import com.tonihk00.clearplay.player.QueueStore
import com.tonihk00.clearplay.player.QueueTitle
import com.tonihk00.clearplay.player.SavedPlayback
import com.tonihk00.clearplay.player.named
import com.tonihk00.clearplay.player.queueItems
import com.tonihk00.clearplay.player.queueName
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.util.concurrent.TimeUnit

/** 1.6.3 §2: Android Auto's queue has a title (the session's playlist metadata). */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class QueueTitleTest {
    private val app = RuntimeEnvironment.getApplication()

    private data class E(override val queueName: String?, override val albumName: String?, val key: String? = albumName) : QueueTitle.Entry {
        override fun albumKey() = key
    }

    @Test fun theRule() {
        assertNull("empty queue: no title", QueueTitle.of(false, emptyList()))
        val album = List(5) { E(null, "Neon Tides", "al1") }
        assertEquals("Neon Tides", QueueTitle.of(false, album))
        assertEquals("shuffle library wins", QueueTitle.SHUFFLE_LIBRARY, QueueTitle.of(true, album))
        assertEquals("Late drive", QueueTitle.of(false, List(3) { E("Late drive", "Album $it") }))
        assertEquals(QueueTitle.FAVOURITES, QueueTitle.of(false, List(3) { E(QueueTitle.FAVOURITES, "Album $it") }))
        assertEquals("a song added by hand", QueueTitle.QUEUE, QueueTitle.of(false, List(3) { E("Late drive", "Album $it") } + E(null, "Album 0")))
        assertEquals("two albums", QueueTitle.QUEUE, QueueTitle.of(false, album + E(null, "Paper Moons", "al2")))
        assertEquals("same name, another album", QueueTitle.QUEUE, QueueTitle.of(false, album + E(null, "Neon Tides", "other")))
        assertEquals("no album name", QueueTitle.QUEUE, QueueTitle.of(false, listOf(E(null, null), E(null, null))))
        assertEquals("one song is its album", "Neon Tides", QueueTitle.of(false, album.take(1)))
    }

    @Test fun namesTravelOnTheItems() {
        val items = queueItems(FakeServer.album("al1").song, FakeServer.client, null)
        assertNull(QueueTitle.sharedName(items))
        val named = items.named("Late drive")
        assertEquals("Late drive", QueueTitle.sharedName(named))
        assertEquals("the song is kept", items.map { it.mediaId }, named.map { it.mediaId })
        assertEquals(items[0].mediaMetadata.title, named[0].mediaMetadata.title)
        assertNull(QueueTitle.sharedName(named + items.take(1)))
        assertEquals(listOf("Neon Tides"), named.map { QueueTitle.entry(it).albumName }.distinct())
        assertEquals("al1", QueueTitle.entry(named[0]).albumKey())
        assertNull(items.named(null)[0].queueName)
    }

    @Test fun theNameSurvivesARestart() {
        val dir = java.nio.file.Files.createTempDirectory("qt").toFile()
        val store = QueueStore(dir.resolve("queue.json"))
        store.save(SavedPlayback("u@s", FakeServer.album("al4").song, 2, 1000, queueName = "Late drive"))
        assertEquals("Late drive", store.load()!!.queueName)
        store.save(SavedPlayback("u@s", FakeServer.album("al4").song, 2, 1000))
        assertNull(store.load()!!.queueName)
        dir.deleteRecursively()
    }

    @Test fun carPlaylistAndFavouritesPlansCarryTheirName() = runBlocking {
        val lib = object : MusicLibrary by FakeServer.client {
            val late = Playlist("p1", "Late drive", 3, entry = FakeServer.songs.takeLast(3))
            override suspend fun playlist(id: String) = late
        }
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val source = FakeAutoSource().apply { override = AutoSource.Where.Online(lib, FakeServer.client, "Demo") }
        val play = AutoPlay(source, AutoBrowser(app, scope, source), {}, {}, resume = { null }, afterSet = { it() })
        assertEquals("Late drive", play.plan("playlist/p1")!!.queue)
        assertEquals("Late drive", play.plan("song/playlist/p1/${lib.late.entry[1].id}")!!.queue)
        assertEquals(QueueTitle.FAVOURITES, play.plan("fav")!!.queue)
        assertNull("an album is named by its songs", play.plan("album/al1")!!.queue)
        val set = play.apply(play.plan("playlist/p1")!!)
        assertEquals(listOf("Late drive"), set.mediaItems.map { it.queueName }.distinct())
        scope.cancel()
    }

    // ---- the real service: what a car sees as the queue title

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

    private fun waitFor(browser: MediaBrowser, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + 10_000
        while (!cond() && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS); Thread.sleep(2) }
        idle()
    }

    @Test fun theServiceSetsTheTitleForWhatPlays() {
        PlaybackService.sourceForTests = FakeAutoSource()
        val service = Robolectric.buildService(PlaybackService::class.java).create()
        try {
            val component = ComponentName(app, PlaybackService::class.java)
            val binder = service.get().onBind(Intent(MediaLibraryService.SERVICE_INTERFACE).setComponent(component))
            shadowOf(app).setComponentNameAndServiceForBindServiceForIntent(
                Intent(MediaLibraryService.SERVICE_INTERFACE).setClassName(app.packageName, component.className), component, binder,
            )
            shadowOf(app).setComponentNameAndServiceForBindService(component, binder)
            val browser = await(MediaBrowser.Builder(app, SessionToken(app, component)).buildAsync())
            fun title() = browser.playlistMetadata.title?.toString()

            browser.setMediaItem(MediaItem.Builder().setMediaId("song/album/al1/al1-s3").build())
            waitFor(browser) { browser.mediaItemCount == 7 && title() != null }
            assertEquals("Neon Tides", title())

            browser.setMediaItem(MediaItem.Builder().setMediaId("fav").build())
            waitFor(browser) { title() == QueueTitle.FAVOURITES }
            assertEquals(QueueTitle.FAVOURITES, title())

            // A song added by hand: a plain queue.
            browser.addMediaItems(queueItems(FakeServer.album("al3").song.take(1), FakeServer.client, null))
            waitFor(browser) { title() == QueueTitle.QUEUE }
            assertEquals(QueueTitle.QUEUE, title())

            browser.setMediaItem(MediaItem.Builder().setMediaId("shuffle").build())
            waitFor(browser) { title() == QueueTitle.SHUFFLE_LIBRARY }
            assertEquals(QueueTitle.SHUFFLE_LIBRARY, title())
            browser.release()
        } finally {
            runCatching { service.destroy() }
            PlaybackService.sourceForTests = null
            ClearPlayApp.instance.queueFiller.setEndless(false)
            idle()
        }
    }
}
