package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.unit.dp
import coil3.asImage
import coil3.memory.MemoryCache
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicException
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.LocalConnectionLost
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.components.coverRequest
import com.tonihk00.clearplay.ui.components.rememberBlurredCover
import com.tonihk00.clearplay.ui.library.AlbumsTab
import com.tonihk00.clearplay.ui.library.SongsTab
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException

/** 1.7.3: Songs and Albums whose first page failed can be tried again; the backdrop belongs to the playing song. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V173RecoveryTest {
    @get:Rule val rule = createComposeRule()

    private class Pages(private val total: Int = 450) : MusicLibrary by OfflineLibrary(emptyList()) {
        override val hasServer = true
        override val serverAnswers = true
        val asked = ArrayList<Int>()
        var gate = CompletableDeferred(Unit)
        var error: Exception? = null
        private suspend fun <T> page(size: Int, offset: Int, make: (Int) -> T): List<T> {
            asked += offset
            gate.await()
            error?.let { throw it }
            return (offset until minOf(total, offset + size)).map(make)
        }
        override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?) = page(size, offset) { Album(id = "al$it", name = "Album $it") }
        override suspend fun songs(size: Int, offset: Int) = page(size, offset) { Song(id = "s$it", title = "Song $it") }
    }

    private var lib by mutableStateOf(Pages())
    private var shown by mutableStateOf(true)
    private var lost = 0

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

    private fun has(text: String) = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
    private fun retry() { rule.onNodeWithText("Retry").performClick(); rule.waitForIdle() }
    private fun scrollTo(i: Int) { rule.onNode(hasScrollToIndexAction()).performScrollToIndex(i); rule.waitForIdle() }

    @Test fun songsComeBackAfterAFailedFirstPage() {
        lib.error = IOException("timeout")
        show { SongsTab(PaddingValues(0.dp), null) }
        assertEquals("no loop", listOf(0), lib.asked)
        assertEquals("the connection is checked", 1, lost)
        retry()
        assertEquals("one request for one tap", listOf(0, 0), lib.asked)
        assertTrue("still failing: still offered", has("Retry"))
        lib.error = null
        retry()
        assertEquals(listOf(0, 0, 0), lib.asked)
        assertTrue(has("Song 0"))
        assertTrue(!has("Retry"))
    }

    @Test fun tapsWhileItLoadsAskOnce() {
        lib.error = IOException("timeout")
        show { SongsTab(PaddingValues(0.dp), null) }
        lib.error = null
        lib.gate = CompletableDeferred()
        retry()
        assertTrue("nothing to tap while it loads", !has("Retry"))
        lib.gate.complete(Unit); rule.waitForIdle()
        assertEquals(listOf(0, 0), lib.asked)
    }

    @Test fun albumsComeBackToo() {
        lib.error = IOException("timeout")
        show { AlbumsTab(PaddingValues(0.dp)) }
        assertTrue(has("Can't reach your server") && has("Downloads"))
        lib.error = null
        retry()
        assertEquals(listOf(0, 0), lib.asked)
        assertTrue(has("Album 0"))
    }

    @Test fun anAnswerFromTheServerIsNotALostConnection() {
        lib.error = SubsonicException(0, "database is locked")
        show { SongsTab(PaddingValues(0.dp), null) }
        assertEquals(0, lost)
        assertTrue(has("Couldn't load this page") && has("Retry"))
    }

    @Test fun anEmptyLibraryIsNotAnError() {
        lib = Pages(total = 0)
        show { SongsTab(PaddingValues(0.dp), null) }
        assertEquals(listOf(0), lib.asked)
        assertTrue(has("No songs yet") && !has("Retry"))
    }

    @Test fun aLaterPageKeepsTheRowsAndOffersRetry() {
        show { SongsTab(PaddingValues(0.dp), null) }
        lib.error = IOException("timeout")
        scrollTo(200)
        assertEquals(listOf(0, 200), lib.asked)
        scrollTo(201)
        assertTrue("the rows stay", has("Song 199"))
        lib.error = null
        retry()
        assertEquals(listOf(0, 200, 200), lib.asked)
        scrollTo(300)
        assertTrue(has("Song 299"))
    }

    @Test fun comingBackAsksAgain() {
        lib.error = IOException("timeout")
        show { AlbumsTab(PaddingValues(0.dp)) }
        shown = false; rule.waitForIdle()
        lib.error = null
        shown = true; rule.waitForIdle()
        assertTrue(has("Album 0"))
    }

    @Test fun anotherServerStartsAfresh() {
        lib.error = IOException("timeout")
        show { SongsTab(PaddingValues(0.dp), null) }
        val old = lib
        lib = Pages(total = 3); rule.waitForIdle()
        assertEquals(listOf(0), lib.asked)
        assertEquals(listOf(0), old.asked)
        assertTrue(has("Song 2") && !has("Retry"))
    }

    // ------------------------------------------------------------------------ the backdrop

    @OptIn(coil3.annotation.DelicateCoilApi::class)
    @Test fun theBackdropNeverKeepsAnotherSongsColours() {
        val app = ClearPlayApp.instance
        val client = FakeServer.faultyClient { _, _ -> null }
        val loader = coil3.ImageLoader.Builder(app).memoryCache { MemoryCache.Builder().maxSizeBytes(4_000_000).build() }.build()
        coil3.SingletonImageLoader.setUnsafe(loader)
        val key = coverRequest(app, client, "bright", 150)!!.memoryCacheKey!!
        loader.memoryCache!![MemoryCache.Key(key)] = MemoryCache.Value(Bitmap.createBitmap(150, 150, Bitmap.Config.ARGB_8888).asImage())
        var art by mutableStateOf<String?>("bright")
        var seen: ImageBitmap? = null
        try {
            rule.setContent { CompositionLocalProvider(LocalClient provides client) { seen = rememberBlurredCover(art) } }
            rule.waitUntil(10_000) { rule.waitForIdle(); seen != null }
            art = null
            rule.waitUntil(10_000) { rule.waitForIdle(); seen == null }
            art = "bright"
            rule.waitUntil(10_000) { rule.waitForIdle(); seen != null }
            assertNotNull(seen)
            art = "broken" // not in memory, and nothing answers for it
            rule.waitUntil(10_000) { rule.waitForIdle(); seen == null }
            assertNull(seen)
        } finally { coil3.SingletonImageLoader.reset() }
    }
}
