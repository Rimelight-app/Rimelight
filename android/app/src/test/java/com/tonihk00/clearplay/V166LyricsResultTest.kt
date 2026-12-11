package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.LyricsResult
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockEngineConfig
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.HttpRequestData
import io.ktor.client.request.HttpResponseData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.headersOf
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 1.6.6 §1.6 step 1: lyrics() tells "the server has none" (None) from "no answer" (Failed), so a
 * downloaded song's saved copy can follow the server. Navidrome 0.64.2's answers (checked on the rig): getLyricsBySongId without lyrics →
 * "lyricsList":{}; legacy getLyrics without a match → "lyrics":{"value":""}.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V166LyricsResultTest {
    private val song = Song("s1", "Night Drive", artist = "Neon Tides")
    private val synced = """{"lyricsList":{"structuredLyrics":[{"displayArtist":"Neon Tides","displayTitle":"Night Drive","lang":"xxx","synced":true,"line":[{"start":1000,"value":"First line"},{"start":5000,"value":"Second line"}]}]}}"""
    private val emptyList = """{"lyricsList":{}}"""

    private fun ok(body: String) = """{"subsonic-response":{"status":"ok","version":"1.16.1","type":"navidrome","serverVersion":"0.64.2","openSubsonic":true${if (body.isEmpty()) "" else "," + body.trim().removePrefix("{").removeSuffix("}")}}}"""

    private fun client(handler: suspend MockRequestHandleScope.(HttpRequestData, String) -> HttpResponseData): SubsonicClient {
        val config = MockEngineConfig().apply {
            addHandler { req -> handler(req, req.url.encodedPath.substringAfterLast('/')) }
        }
        val http = HttpClient(MockEngine(config)) {
            install(HttpTimeout) { requestTimeoutMillis = 300 }
            expectSuccess = false
        }
        return SubsonicClient(ServerConfig("http://fake.local", "demo", "t", "s"), http)
    }

    private fun json(@Suppress("UNUSED_PARAMETER") s: String) = headersOf(HttpHeaders.ContentType, "application/json")

    private fun result(c: SubsonicClient) = runBlocking { c.lyrics(song) }

    // ------------------------------------------------------------------ step 1: the result type

    @Test fun syncedLyricsAreFound() {
        val r = result(client { _, ep -> respond(ok(if (ep == "getLyricsBySongId") synced else """{"lyrics":{"value":""}}"""), headers = json("")) })
        assertEquals(LyricsResult.Found(Lyrics(listOf(LyricLine(1000, "First line"), LyricLine(5000, "Second line")))), r)
    }

    @Test fun plainLyricsFromTheLegacyCallAreFound() {
        val r = result(client { _, ep -> respond(ok(if (ep == "getLyricsBySongId") emptyList else """{"lyrics":{"artist":"Neon Tides","title":"Night Drive","value":"Only line"}}"""), headers = json("")) })
        assertEquals(LyricsResult.Found(Lyrics(listOf(LyricLine(null, "Only line")))), r)
    }

    @Test fun anEmptyLyricsListAndAnEmptyValueAreNone() {
        val r = result(client { _, ep -> respond(ok(if (ep == "getLyricsBySongId") emptyList else """{"lyrics":{"value":""}}"""), headers = json("")) })
        assertEquals(LyricsResult.None, r)
    }

    @Test fun aServerWithoutStructuredLyricsIsAskedTheLegacyWay() {
        val r = result(client { _, ep ->
            if (ep == "getLyricsBySongId") respond("""{"subsonic-response":{"status":"failed","version":"1.16.1","error":{"code":0,"message":"not implemented"}}}""", headers = json(""))
            else respond(ok("""{"lyrics":{"value":""}}"""), headers = json(""))
        })
        assertEquals(LyricsResult.None, r)
    }

    @Test fun http500IsFailed() {
        val r = result(client { _, _ -> respond("Internal Server Error", HttpStatusCode.InternalServerError) })
        assertTrue("$r", r is LyricsResult.Failed)
    }

    @Test fun anErrorStatusOfTheLegacyCallIsFailed() {
        val r = result(client { _, ep ->
            if (ep == "getLyricsBySongId") respond(ok(emptyList), headers = json(""))
            else respond("""{"subsonic-response":{"status":"failed","version":"1.16.1","error":{"code":0,"message":"database is locked"}}}""", headers = json(""))
        })
        assertTrue("$r", r is LyricsResult.Failed)
    }

    @Test fun aTimeoutIsFailed() {
        // the client's request limit is 300 ms here (SubsonicClient's own: REQUEST_TIMEOUT_MS)
        val r = result(client { _, _ -> delay(5_000); respond(ok(synced), headers = json("")) })
        assertTrue("$r", r is LyricsResult.Failed)
    }

    @Test fun badJsonIsFailed() {
        val r = result(client { _, _ -> respond("""{"subsonic-response":{"status":"ok", "lyricsList":""", headers = json("")) })
        assertTrue("$r", r is LyricsResult.Failed)
    }
}
