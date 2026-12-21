package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.dp
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import com.tonihk00.clearplay.data.LibraryCache
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.live.LiveCoverRules
import com.tonihk00.clearplay.live.LiveCovers
import com.tonihk00.clearplay.player.CoverBitmapLoader
import com.tonihk00.clearplay.player.CoverUris
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.components.fullCoverRequest
import com.tonihk00.clearplay.ui.library.AlbumsTab
import com.tonihk00.clearplay.ui.library.ArtistsTab
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.headersOf
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.nio.file.Files

/** 1.7.2 (C1, C6, C10, K2): what is on disk, read off the main thread and never stored after a clear. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V172DiskTest {
    @get:Rule val rule = createComposeRule()

    /** The app's own image loader: an earlier test in this JVM may have left its fake one. */
    @OptIn(coil3.annotation.DelicateCoilApi::class)
    @org.junit.Before fun realCovers() = coil3.SingletonImageLoader.setUnsafe(app.newImageLoader(app))
    private val app get() = ClearPlayApp.instance
    private val server = ServerConfig("http://disk.local", "demo", "t", "s")
    private val gate = CompletableDeferred<String>()

    /** Nothing is answered until [gate] is: what shows before came from disk. */
    private val client = SubsonicClient(server, HttpClient(MockEngine {
        respond(gate.await(), headers = headersOf(HttpHeaders.ContentType, "application/json"))
    }))

    private fun waitFor(text: String) = rule.waitUntil(10_000) { rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }

    @Test fun theSavedFirstPageShowsBeforeTheServerAnswers() {
        app.libraryCache.write(server, "albums-alphabeticalByName", ListSerializer(Album.serializer()), listOf(Album(id = "x", name = "Saved album")), null)
        rule.setContent { ClearPlayTheme(true) { CompositionLocalProvider(LocalLibrary provides client) { AlbumsTab(PaddingValues(0.dp)) } } }
        waitFor("Saved album")
        gate.complete("""{"subsonic-response":{"status":"ok","albumList2":{"album":[{"id":"y","name":"Fresh album"}]}}}""")
        waitFor("Fresh album")
        rule.onNodeWithText("Saved album").assertDoesNotExist()
    }

    @Test fun aSavedListShowsBeforeTheServerAnswers() {
        app.libraryCache.write(server, "artists", ListSerializer(Artist.serializer()), listOf(Artist(id = "a", name = "Saved artist")), null)
        rule.setContent { ClearPlayTheme(true) { CompositionLocalProvider(LocalLibrary provides client) { ArtistsTab(PaddingValues(0.dp)) } } }
        waitFor("Saved artist")
    }

    @Test fun anAnswerToAQuestionFromBeforeTheClearIsNotSaved() {
        val cache = LibraryCache(Files.createTempDirectory("lib").toFile())
        val ser = ListSerializer(Album.serializer())
        val asked = cache.generation
        cache.clear(server) // signed out while the list was on its way
        cache.write(server, "albums", ser, listOf(Album(id = "x", name = "x")), "v", asked)
        assertNull(cache.read(server, "albums", ser, null))
        cache.write(server, "albums", ser, listOf(Album(id = "x", name = "x")), "v")
        assertEquals(1, cache.read(server, "albums", ser, null)?.size)
    }

    @Test fun aLiveCoverFoundAfterClearIsNotRemembered() = runBlocking {
        LiveCovers.clearDisk(app)
        val answer = CompletableDeferred<Pair<Int, String>?>()
        val asked = CompletableDeferred<Unit>()
        val e = LiveCovers(app, "http://fake", fetch = { asked.complete(Unit); answer.await() }, playerFactory = { _, _ -> error("no player") }, watch = false, isMetered = { false })
        val q = LiveCoverRules.Query("Graduation", listOf("Kanye West"))
        val found = async { e.find(q) }
        yield()
        asked.await()
        e.clear()
        answer.complete(200 to """{"url":"http://fake/g.m3u8"}""")
        found.await()
        assertNull("not known after Clear", e.known(q))
        assertFalse(e.knownMissing(q))
        assertFalse("nor on disk", java.io.File(app.cacheDir, "live-covers.json").exists())
    }

    // ------------------------------------------------------------------------ the lock screen's cover

    @Test fun thePlayingSongAsksForTheOriginalAndTheListsDoNot() {
        val r = fullCoverRequest(app, client, "al-1", 1200)!!
        assertTrue(r.data.toString().contains("getCoverArt"))
        assertFalse("not resized by the server", r.data.toString().contains("size="))
        assertFalse("no credentials in the cache's names", r.diskCacheKey!!.contains("t=") || r.diskCacheKey!!.contains("demo"))
        assertTrue(fullCoverRequest(app, client, "al-1", 1200, resized = true)!!.data.toString().contains("size=1200"))
        assertNull("another server's cover: no address to ask", fullCoverRequest(app, client, "srv:http://other|al-1", 1200))
        assertNull(fullCoverRequest(app, null, "al-1", 1200))
        assertTrue(CoverUris.uri("p", "al-1", null).toString().contains("/300/"))
    }

    /** A server with one cover ([px] square); answers with it as stored, or at the size asked for. */
    private fun coverServer(px: Int, originals: Boolean = true): Pair<com.sun.net.httpserver.HttpServer, MutableList<String>> {
        val asked = java.util.Collections.synchronizedList(ArrayList<String>())
        val http = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
        http.createContext("/rest/getCoverArt") { x ->
            val size = Regex("size=(\\d+)").find(x.requestURI.query)?.groupValues?.get(1)?.toInt()
            asked += size?.toString() ?: "original"
            if (size == null && !originals) { x.sendResponseHeaders(500, -1); x.close(); return@createContext }
            val side = minOf(px, size ?: px)
            val out = java.io.ByteArrayOutputStream()
            Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, out)
            x.responseHeaders.add("Content-Type", "image/png")
            x.sendResponseHeaders(200, out.size().toLong())
            x.responseBody.use { it.write(out.toByteArray()) }
        }
        http.start()
        return http to asked
    }

    private var mobile = false
    private val max = 1200
    private fun loader() = CoverBitmapLoader(app, CoroutineScope(SupervisorJob() + Dispatchers.Main), max) { mobile }

    private fun signIn(http: com.sun.net.httpserver.HttpServer): SubsonicClient {
        val c = SubsonicClient(ServerConfig("http://127.0.0.1:${http.address.port}", "demo", "t", "s"), HttpClient(MockEngine { respond("{}") }))
        ClearPlayApp::class.java.getDeclaredField("session").apply { isAccessible = true }.set(app, MutableStateFlow<Session>(Session.Active(c)))
        online(true)
        return c
    }

    @Suppress("UNCHECKED_CAST")
    private fun online(on: Boolean) {
        (com.tonihk00.clearplay.data.ConnectionMonitor::class.java.getDeclaredField("_online").apply { isAccessible = true }.get(app.connection) as MutableStateFlow<Boolean>).value = on
    }

    private fun meta(c: SubsonicClient, art: String) =
        MediaMetadata.Builder().setArtworkUri(CoverUris.uri(app.packageName, art, c.server.baseUrl)).build()

    private fun <T> java.util.concurrent.Future<T>.await(): T {
        val end = System.nanoTime() + 15_000_000_000
        while (!isDone && System.nanoTime() < end) { org.robolectric.shadows.ShadowLooper.idleMainLooper(); Thread.sleep(10) }
        return get(1, java.util.concurrent.TimeUnit.MILLISECONDS)
    }

    @Test fun theLockScreenGetsTheOriginalAtTheSizeItCanShow() {
        val (http, asked) = coverServer(px = max + 700)
        try {
            val c = signIn(http)
            val loader = loader()
            val first = loader.loadBitmapFromMetadata(meta(c, "big"))!!
            assertTrue("session and notification share one load", first === loader.loadBitmapFromMetadata(meta(c, "big")))
            assertEquals(max, first.await().width)
            assertEquals(listOf("original"), asked.toList())
            println("Lock-screen cover: limit $max px, source ${max + 700} px, delivered ${first.get().width} px (300 px until 1.7.1)")
            // A list's or the car's cover through the same loader: small, as before.
            assertEquals(300, loader.loadBitmap(meta(c, "big").artworkUri!!).await().width)
        } finally { http.stop(0) }
    }

    @Test fun aSmallOriginalIsNotEnlargedAndMobileDataGetsAResizedOne() {
        val (http, asked) = coverServer(px = 420)
        try {
            val c = signIn(http)
            val loader = loader()
            assertEquals(420, loader.loadBitmapFromMetadata(meta(c, "small"))!!.await().width)
            mobile = true
            loader.loadBitmapFromMetadata(meta(c, "other"))!!.await()
            assertEquals(listOf("original", max.toString()), asked.toList())
            // Saved from Wi-Fi: the original again, nothing asked.
            assertEquals(420, loader.loadBitmapFromMetadata(meta(c, "small"))!!.await().width)
            assertEquals(2, asked.size)
            online(false)
            assertEquals("offline: the saved original", 420, loader().loadBitmapFromMetadata(meta(c, "small"))!!.await().width)
            assertEquals(2, asked.size)
        } finally { http.stop(0) }
    }

    @Test fun withoutTheOriginalTheLargestSizeOfTheAppIsUsed() {
        val (http, asked) = coverServer(px = 900, originals = false)
        try {
            val c = signIn(http)
            val loader = loader()
            assertEquals(600, loader.loadBitmapFromMetadata(meta(c, "broken"))!!.await().width)
            assertEquals(listOf("original", "600"), asked.toList())
        } finally { http.stop(0) }
    }
}
