package com.tonihk00.clearplay

import android.content.Context
import android.content.ContextWrapper
import android.os.Looper
import androidx.core.net.toUri
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.WritableDownloadIndex
import com.sun.net.httpserver.HttpServer
import com.tonihk00.clearplay.data.Downloads
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File
import java.net.InetSocketAddress

/** 1.7.2 (C8): the download list after a burst of changes, over a real download manager and a local server. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V172DownloadsTest {
    @get:Rule val folder = TemporaryFolder()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var server: HttpServer
    private lateinit var downloads: Downloads

    @Before fun setUp() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply {
            createContext("/") { x -> val b = ByteArray(5_000); x.sendResponseHeaders(200, b.size.toLong()); x.responseBody.use { it.write(b) } }
            start()
        }
        val files = folder.newFolder()
        val context = object : ContextWrapper(RuntimeEnvironment.getApplication()) {
            override fun getFilesDir(): File = files
            override fun getApplicationContext(): Context = this
        }
        downloads = Downloads(context, scope)
        downloads.manager.requirements = androidx.media3.exoplayer.scheduler.Requirements(0) // Robolectric has no network
    }

    @After fun tearDown() {
        scope.cancel()
        downloads.manager.release()
        downloads.cache.release()
        server.stop(0)
    }

    private fun request(id: String, album: String, track: Int, data: ByteArray? = null) =
        DownloadRequest.Builder(id, "http://127.0.0.1:${server.address.port}/$id".toUri()).setCustomCacheKey("song:$id")
            .setData(data ?: SubsonicClient.json.encodeToString(Song.serializer(), Song(id = id, title = "T$id", albumId = album, track = track)).toByteArray()).build()

    private fun waitFor(what: String, cond: () -> Boolean) {
        val end = System.nanoTime() + 20_000_000_000
        while (!cond()) {
            check(System.nanoTime() < end) { "$what: ${downloads.states.value}" }
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(50))
            Thread.sleep(5)
        }
    }

    @Test fun aBurstOfDownloadsEndsCompleteInOrderAndRemovalShows() {
        // One finished earlier, and one whose saved song can't be read: listed as done, never a row.
        val index = downloads.manager.downloadIndex as WritableDownloadIndex
        index.putDownload(Download(request("old", "a0", 1), Download.STATE_COMPLETED, 1, 1, 10, 0, 0))
        index.putDownload(Download(request("odd", "a0", 2, "not a song".toByteArray()), Download.STATE_COMPLETED, 1, 1, 10, 0, 0))
        for (t in 12 downTo 1) downloads.manager.addDownload(request("n$t", "a1", t))
        waitFor("all done") { (1..12).all { downloads.states.value["n$it"]?.done == true } && downloads.songs.value.size == 13 }
        assertEquals((1..12).map { "n$it" } + "old", downloads.songs.value.map { it.id })
        assertTrue(downloads.states.value["odd"]?.done == true)
        waitFor("the space used") { downloads.bytes.value == 60_000L }

        val kept = downloads.songs.value.first { it.id == "n5" }
        downloads.manager.removeDownload("n1")
        waitFor("removed") { "n1" !in downloads.states.value && downloads.songs.value.size == 12 }
        assertSame("the other songs aren't decoded again", kept, downloads.songs.value.first { it.id == "n5" })
    }

    /** 1.7.3 (U6): a failed download shows with its song and reason, apart from the ones that play. */
    @Test fun aFailedDownloadIsKeptApartWithItsReason() {
        server.createContext("/gone") { x -> x.sendResponseHeaders(404, -1); x.close() }
        downloads.manager.minRetryCount = 0
        downloads.manager.addDownload(request("ok", "a1", 1))
        downloads.manager.addDownload(request("gone", "a1", 2))
        waitFor("one done, one failed") { downloads.states.value["ok"]?.done == true && downloads.pending.value.failed.isNotEmpty() }
        waitFor("nothing running") { downloads.pending.value.running.isEmpty() }
        // The index knows of the failure a moment before the reason is told: a look in between says "Other".
        waitFor("its reason") { downloads.pending.value.failed.none { it.second == com.tonihk00.clearplay.data.DownloadError.Other } }
        assertEquals(listOf("ok"), downloads.songs.value.map { it.id })
        assertEquals(listOf("gone" to com.tonihk00.clearplay.data.DownloadError.Missing), downloads.pending.value.failed.map { it.first.id to it.second })
    }

    @Test fun reasonsNeverCarryTheAddress() {
        val e = java.io.IOException("write failed: ENOSPC http://x/rest/stream?t=secret")
        assertEquals(com.tonihk00.clearplay.data.DownloadError.NoSpace, com.tonihk00.clearplay.data.DownloadError.of(RuntimeException(e)))
        assertTrue(com.tonihk00.clearplay.data.DownloadError.entries.none { "http" in it.text })
        assertEquals(com.tonihk00.clearplay.data.DownloadError.Other, com.tonihk00.clearplay.data.DownloadError.of(null))
    }
}
