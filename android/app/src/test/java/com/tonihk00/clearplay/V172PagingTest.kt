package com.tonihk00.clearplay

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.LocalConnectionLost
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.library.AlbumsTab
import com.tonihk00.clearplay.ui.library.SongsTab
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.CompletableDeferred
import io.ktor.client.engine.mock.respond
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException

/**
 * 1.7.2 (R2, C2): turning round near the end of Albums or Songs while the next page is on its way.
 * That used to cancel the request, take the cancellation for an empty last page (the list then never
 * grew again) and report the connection as lost.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V172PagingTest {
    @get:Rule val rule = createComposeRule()

    /** Answers page requests when the test says so; counts them by offset. */
    private class Paged : MusicLibrary by OfflineLibrary(emptyList()) {
        override val hasServer = true
        override val serverAnswers = true
        val asked = ArrayList<Int>()
        var gate = CompletableDeferred(Unit)
        var fail = false

        private suspend fun <T> page(size: Int, offset: Int, total: Int, make: (Int) -> T): List<T> {
            asked += offset
            gate.await()
            if (fail) throw IOException("no network")
            return (offset until minOf(total, offset + size)).map(make)
        }

        override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?) =
            page(size, offset, 150) { Album(id = "al$it", name = "Album $it") }

        override suspend fun songs(size: Int, offset: Int) =
            page(size, offset, 450) { Song(id = "s$it", title = "Song $it") }
    }

    private val lib = Paged()
    private var lost = 0
    private var shown by mutableStateOf(true)

    private fun show(tab: @Composable () -> Unit) {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLibrary provides lib, LocalConnectionLost provides { lost++ }) {
                    Box(Modifier.fillMaxSize()) { if (shown) tab() }
                }
            }
        }
        rule.waitForIdle()
    }

    private fun scrollTo(index: Int) {
        rule.onNode(hasScrollToIndexAction()).performScrollToIndex(index)
        rule.waitForIdle()
    }

    @Test fun albumsKeepGrowingAfterTurningRoundMidRequest() {
        show { AlbumsTab(PaddingValues(0.dp)) }
        assertEquals(listOf(0), lib.asked)
        lib.gate = CompletableDeferred()
        scrollTo(59)
        assertEquals(listOf(0, 60), lib.asked)
        scrollTo(0) // back up while the page is still on its way
        assertEquals("turning round isn't a lost connection", 0, lost)
        lib.gate.complete(Unit)
        rule.waitForIdle()
        assertEquals("one request for the page", listOf(0, 60), lib.asked)
        scrollTo(119)
        scrollTo(149)
        assertEquals(listOf(0, 60, 120), lib.asked)
        assertEquals(0, lost)
    }

    @Test fun songsKeepGrowingAfterTurningRoundMidRequest() {
        show { SongsTab(PaddingValues(0.dp), null) }
        lib.gate = CompletableDeferred()
        scrollTo(200)
        scrollTo(0)
        lib.gate.complete(Unit)
        rule.waitForIdle()
        assertEquals("one request for the page", listOf(0, 200), lib.asked)
        scrollTo(400)
        scrollTo(450)
        assertEquals(listOf(0, 200, 400), lib.asked)
    }

    @Test fun leavingMidRequestIsNotAnError() {
        lib.gate = CompletableDeferred()
        show { AlbumsTab(PaddingValues(0.dp)) }
        shown = false
        rule.waitForIdle()
        assertEquals(0, lost)
        lib.gate.complete(Unit)
        shown = true
        rule.waitForIdle()
        scrollTo(59) // the page is asked for again and shows
        assertEquals(0, lost)
    }

    @Test fun aPageThatReallyFailsIsReportedOnceAndAskedForAgainLater() {
        show { AlbumsTab(PaddingValues(0.dp)) }
        lib.fail = true
        scrollTo(59)
        assertEquals("a real error still reports", 1, lost)
        assertEquals("no retry loop", listOf(0, 60), lib.asked)
        lib.fail = false
        scrollTo(0)
        scrollTo(59)
        assertEquals("back at the end: asked again", listOf(0, 60, 60), lib.asked)
        scrollTo(119)
    }

    /**
     * First start, nothing saved yet: 1.7.1 saved the first page while the list's growing cancelled
     * the loader, which then counted as loading for ever: a spinner under the list and no more pages.
     */
    @Test fun theFirstStartWithAServerGetsPastTheFirstPage() {
        val offsets = java.util.Collections.synchronizedList(ArrayList<Int>())
        val http = io.ktor.client.HttpClient(io.ktor.client.engine.mock.MockEngine { r ->
            val offset = r.url.parameters["offset"]!!.toInt()
            offsets += offset
            val page = (offset until minOf(150, offset + 60)).joinToString(",") { """{"id":"al$it","name":"Album $it"}""" }
            respond("""{"subsonic-response":{"status":"ok","albumList2":{"album":[$page]}}}""",
                headers = io.ktor.http.headersOf(io.ktor.http.HttpHeaders.ContentType, "application/json"))
        })
        val client = com.tonihk00.clearplay.data.api.SubsonicClient(
            com.tonihk00.clearplay.data.api.ServerConfig("http://first-start.local", "demo", "t", "s"), http)
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLibrary provides client) { AlbumsTab(PaddingValues(0.dp)) }
            }
        }
        rule.waitUntil(10_000) { offsets.isNotEmpty() && runCatching { scrollTo(59) }.isSuccess }
        rule.waitUntil(10_000) { 60 in offsets }
        rule.waitUntil(10_000) { runCatching { scrollTo(119) }.isSuccess }
        rule.waitUntil(10_000) { 120 in offsets }
        assertEquals(listOf(0, 60, 120), offsets.toList())
    }
}
