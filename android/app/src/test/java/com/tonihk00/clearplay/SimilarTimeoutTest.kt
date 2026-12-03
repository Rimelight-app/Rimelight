package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.SubsonicClient
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockEngineConfig
import io.ktor.client.engine.mock.respond
import io.ktor.client.plugins.HttpRequestTimeoutException
import io.ktor.client.plugins.HttpTimeout
import io.ktor.http.HttpHeaders
import io.ktor.http.headersOf
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Navidrome's first similar-songs answer for a seed can take longer than the app's usual 20 s request limit
 * (seen on the owner's server: the app cancelled getSimilarSongs2, Start radio said "No similar music found" and
 * only the second try worked). Similar songs now wait up to SIMILAR_TIMEOUT_MS; every other call keeps 20 s.
 */
class SimilarTimeoutTest {

    private fun client(scope: TestScope, answerAfterMs: Long): SubsonicClient {
        val config = MockEngineConfig().apply {
            dispatcher = StandardTestDispatcher(scope.testScheduler)
            addHandler { req ->
                val endpoint = req.url.encodedPath.substringAfterLast('/')
                delay(answerAfterMs)
                val body = when (endpoint) {
                    "getSimilarSongs" -> """"similarSongs":{"song":[{"id":"s1","title":"A","artist":"B","albumId":"al1","album":"X","duration":100}]}"""
                    "getSimilarSongs2" -> """"similarSongs2":{"song":[{"id":"s2","title":"C","artist":"D","albumId":"al2","album":"Y","duration":100}]}"""
                    else -> """"randomSongs":{"song":[]}"""
                }
                respond(
                    """{"subsonic-response":{"status":"ok","version":"1.16.1",$body}}""",
                    headers = headersOf(HttpHeaders.ContentType, "application/json"),
                )
            }
        }
        // The same limits as the app's own client (SubsonicClient.defaultHttp).
        val http = HttpClient(MockEngine(config)) {
            install(HttpTimeout) { requestTimeoutMillis = SubsonicClient.REQUEST_TIMEOUT_MS }
            expectSuccess = false
        }
        return SubsonicClient(ServerConfig("http://fake.local", "demo", "t", "s"), http)
    }

    @Test fun similarSongsWaitForASlowFirstAnswer() = runTest {
        val c = client(this, answerAfterMs = 35_000)
        assertEquals(listOf("s1"), c.similarSongs("song1", 40).map { it.id })
        assertEquals(listOf("s2"), c.similarSongs2("artist1", 40).map { it.id })
    }

    @Test fun otherRequestsKeepTheUsualLimit() = runTest {
        val c = client(this, answerAfterMs = 35_000)
        val failed = runCatching { c.randomSongs(10, null) }.exceptionOrNull()
        assertTrue("expected a timeout, got $failed", failed is HttpRequestTimeoutException)
    }

    @Test fun similarSongsStillGiveUpEventually() = runTest {
        val c = client(this, answerAfterMs = SubsonicClient.SIMILAR_TIMEOUT_MS + 5_000)
        val failed = runCatching { c.similarSongs2("artist1", 40) }.exceptionOrNull()
        assertTrue("expected a timeout, got $failed", failed is HttpRequestTimeoutException)
    }
}
