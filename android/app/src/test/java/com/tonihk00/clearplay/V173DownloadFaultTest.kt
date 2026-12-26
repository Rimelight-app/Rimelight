package com.tonihk00.clearplay

import android.content.Context
import android.content.ContextWrapper
import android.os.Looper
import androidx.core.net.toUri
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.scheduler.Requirements
import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import com.tonihk00.clearplay.data.DownloadError
import com.tonihk00.clearplay.data.Downloads
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import org.junit.After
import org.junit.Assert.assertEquals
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
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** 1.7.3 (U6): what can go wrong while songs are downloaded, over a real download manager and a local server. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V173DownloadFaultTest {
    @get:Rule val folder = TemporaryFolder()
    private var scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var server: HttpServer
    private lateinit var downloads: Downloads
    private lateinit var context: Context
    private val asked = CopyOnWriteArrayList<String>()

    @Before fun setUp() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).apply { executor = java.util.concurrent.Executors.newCachedThreadPool(); start() }
        val files = folder.newFolder()
        context = object : ContextWrapper(RuntimeEnvironment.getApplication()) {
            override fun getFilesDir(): File = files
            override fun getApplicationContext(): Context = this
        }
        start()
    }

    private fun start() {
        downloads = Downloads(context, scope)
        downloads.manager.requirements = Requirements(0) // Robolectric has no network
        downloads.manager.minRetryCount = 0
    }

    /**
     * The app is gone, and all its threads with it. Here one that was saving a song lives on for a moment and writes
     * its last bytes; if the next start has looked at the files just before, it takes that song's for damaged.
     */
    private fun stop() {
        scope.cancel(); downloads.manager.release(); downloads.cache.release()
        val end = System.nanoTime() + 20_000_000_000
        while (Thread.getAllStackTraces().values.any { s -> s.any { "CacheWriter" in it.className } }) {
            check(System.nanoTime() < end) { "still saving" }
            Thread.sleep(2)
        }
    }

    @After fun tearDown() { stop(); server.stop(0) }

    private fun on(id: String, answer: (HttpExchange) -> Unit) = server.createContext("/$id") { x ->
        asked += "$id ${x.requestHeaders.getFirst("Range") ?: "whole"}"
        x.use { answer(it) }
    }

    private fun HttpExchange.send(type: String?, body: ByteArray, code: Int = 200) {
        type?.let { responseHeaders.add("Content-Type", it) }
        sendResponseHeaders(code, body.size.toLong()); responseBody.write(body)
    }

    private fun add(id: String) = downloads.manager.addDownload(
        DownloadRequest.Builder(id, "http://127.0.0.1:${server.address.port}/$id".toUri()).setCustomCacheKey("song:$id")
            .setData(SubsonicClient.json.encodeToString(Song.serializer(), Song(id = id, title = "T$id", albumId = "a")).toByteArray()).build(),
    )

    private fun waitFor(what: String, cond: () -> Boolean) {
        val end = System.nanoTime() + 20_000_000_000
        while (!cond()) {
            check(System.nanoTime() < end) { "$what: ${downloads.states.value} ${downloads.pending.value}" }
            shadowOf(Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(50))
            Thread.sleep(5)
        }
    }

    private fun failed() = downloads.pending.value.failed.associate { it.first.id to it.second }

    /** A Subsonic server says no with "200 OK" and a few words; a hotel's network answers with its login page. */
    @Test fun anAnswerThatIsNotMusicIsNeverSavedAsASong() {
        fun error(code: Int) = """{"subsonic-response":{"status":"failed","version":"1.16.1","error":{"code":$code,"message":"no"}}}""".toByteArray()
        on("login") { it.send("application/json", error(40)) }
        on("loginxml") { it.send("application/xml", """<subsonic-response xmlns="http://subsonic.org/restapi" status="failed" version="1.16.1"><error code="40" message="Wrong username or password"></error></subsonic-response>""".toByteArray()) }
        on("missing") { it.send("application/json", error(70)) }
        on("other") { it.send("application/json; charset=utf-8", error(0)) }
        on("portal") { it.send("text/html", "<html>Welcome to the hotel".toByteArray()) }
        on("flac") { it.send("audio/flac", ByteArray(5_000)) }
        on("plain") { it.send(null, ByteArray(5_000)) }
        on("binary") { it.send("application/octet-stream", ByteArray(5_000)) }
        val all = listOf("login", "loginxml", "missing", "other", "portal", "flac", "plain", "binary")
        all.forEach(::add)
        waitFor("each done or failed") { all.all { downloads.states.value[it]?.let { s -> s.done || s.failed } == true } && downloads.pending.value.running.isEmpty() }
        assertEquals(setOf("flac", "plain", "binary"), downloads.songs.value.map { it.id }.toSet())
        assertEquals(
            mapOf("login" to DownloadError.Login, "loginxml" to DownloadError.Login, "missing" to DownloadError.Missing, "other" to DownloadError.Network, "portal" to DownloadError.Network),
            failed(),
        )
    }

    /** The phone is full: said so, and what was saved before still plays. */
    @Test fun aFullPhoneIsSaid() {
        val full = android.system.ErrnoException("write", android.system.OsConstants.ENOSPC)
        assertEquals(DownloadError.NoSpace, DownloadError.of(androidx.media3.datasource.cache.CacheDataSink.CacheDataSinkException(java.io.IOException(full))))
    }

    /** The app is killed half-way through a song: it goes on where it was, once, and the finished one isn't loaded again. */
    @Test fun afterTheAppIsKilledADownloadGoesOnWhereItWas() {
        val body = ByteArray(8_000_000) { (it % 251).toByte() }
        val hold = CountDownLatch(1)
        var first = true
        on("done") { it.send("audio/flac", ByteArray(5_000)) }
        on("half") { x ->
            val from = x.requestHeaders.getFirst("Range")?.removePrefix("bytes=")?.substringBefore('-')?.toInt() ?: 0
            x.responseHeaders.add("Content-Type", "audio/flac")
            if (from > 0) x.responseHeaders.add("Content-Range", "bytes $from-${body.size - 1}/${body.size}")
            x.sendResponseHeaders(if (from > 0) 206 else 200, (body.size - from).toLong())
            runCatching {
                if (first) { first = false; x.responseBody.write(body, 0, 6_000_000); x.responseBody.flush(); hold.await(20, TimeUnit.SECONDS) }
                else x.responseBody.write(body, from, body.size - from)
            }
        }
        add("done"); waitFor("the first one") { downloads.states.value["done"]?.done == true }
        add("half"); waitFor("some of it is saved") { downloads.cache.getCachedBytes("song:half", 0, -1) > 4_000_000 }
        stop(); hold.countDown()
        scope = CoroutineScope(SupervisorJob() + Dispatchers.Main); start()
        waitFor("it goes on by itself") { downloads.states.value["half"]?.done == true && downloads.songs.value.size == 2 }
        assertEquals("asked for twice, the finished one once: $asked", listOf(1, 2), listOf("done", "half").map { id -> asked.count { it.startsWith("$id ") } })
        assertTrue("from where it was: $asked", asked.last().substringAfter("bytes=").substringBefore('-').toInt() >= 4_000_000)
        val read = androidx.media3.datasource.cache.CacheDataSource(downloads.cache, null).let { s ->
            s.open(androidx.media3.datasource.DataSpec.Builder().setUri("http://x/".toUri()).setKey("song:half").build())
            androidx.media3.datasource.DataSourceUtil.readToEnd(s).also { _ -> s.close() }
        }
        assertTrue("the song is whole", read.contentEquals(body))
        assertEquals(emptyMap<String, DownloadError>(), failed())
    }
}
