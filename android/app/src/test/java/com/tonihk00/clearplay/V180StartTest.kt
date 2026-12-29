package com.tonihk00.clearplay

import androidx.compose.ui.test.hasText
import androidx.media3.exoplayer.offline.Download
import com.tonihk00.clearplay.data.DownloadState
import com.tonihk00.clearplay.data.library.LibraryStore
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.0 (C4, D3, D7): the first start after the update, before the library was ever read, with and without the server. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V180StartTest : V180App(V180Server(V180Server.big(1_500))) {
    /** Holds the full read up at its songs, while the pages' own questions are answered. */
    private val reading = CompletableDeferred<Unit>()
    private fun slowRead() { nd.before = { e, p -> if (e == "search3" && p["query"].isNullOrEmpty() && p["songCount"] == "500") reading.await(); null } }

    @Test fun onlineTheServerAnswersUntilTheLibraryIsHere() {
        slowRead()
        signIn(stored = false); show()
        await("albums from the server") { sees(nd.albums[0].name) }
        val from = nd.log.size
        scrollTo(59); settle()
        await("grows as before") { nd.log.drop(from).any { "offset=60" in it } }
        tap(nd.albums.first { sees(it.name) }.name)
        await("an album from the server") { nd.log.drop(from).any { it.startsWith("getAlbum ") } && seesIcon("Back") }
        tapIcon("Back")
        val before = places()
        assertFalse(app.appLibrary!!.isStored)

        reading.complete(Unit)
        await("stored") { app.appLibrary!!.isStored }
        settle()
        assertEquals("the page stays where it is", before, places())
        val stored = nd.log.size
        scrollTo(nd.albums.size - 1)
        assertTrue("now it is whole", sees(nd.albums.last().name))
        assertEquals("without asking", emptyList<String>(), pageRequests(stored))
    }

    @Test fun offlineTheDownloadsShowAndTheLibraryComesWithTheServer() {
        nd.down = true
        signIn(stored = false); show()
        val here = nd.songs.filter { it.albumId == nd.albums[3].id }
        downloads(here.associate { it.id to DownloadState(Download.STATE_COMPLETED, 100f) }, here)
        await("offline") { !app.connection.online.value }
        await("the download") { sees(nd.albums[3].name) }
        assertTrue("only that", !sees(nd.albums[0].name) && sees("Offline"))
        tap(nd.albums[3].name)
        await("its songs") { sees(here[0].title) }
        tapIcon("Back")

        connection(true)
        await("the whole library") { app.appLibrary!!.isStored && sees(nd.albums[0].name) }
        assertTrue(rule.onAllNodes(hasText("Offline")).fetchSemanticsNodes().isEmpty())
    }

    @Test fun theOldPagesOnDiskAreDeleted() {
        // As 1.7.3 left them; this app started with an empty cache folder, so its first start is played again.
        val old = app.cacheDir.resolve("library/0123456789abcdef").apply { mkdirs(); resolve("albums.json").writeText("[]") }
        app.dropOldPages()
        await("gone") { !old.exists() && !app.cacheDir.resolve("library").exists() }
    }

    @Test fun clearCacheLeavesTheLibraryAlone() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        val file = LibraryStore.fileOf(app, app.client!!.server)
        val size = file.length()
        goTo("Settings")
        tap("Storage and backup")
        tap("Clear")
        settle()
        val from = nd.log.size
        assertTrue(file.exists() && file.length() >= size)
        assertNotNull(run { app.appLibrary!!.song(nd.songs[0].id) })
        goTo("Library")
        assertTrue(sees(nd.albums[0].name))
        assertEquals(emptyList<String>(), pageRequests(from))
    }
}
