package com.tonihk00.clearplay.auto

import android.app.SearchManager
import android.content.Intent
import android.os.Bundle
import android.provider.MediaStore
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.SearchResult
import com.tonihk00.clearplay.player.AutoBrowser
import com.tonihk00.clearplay.player.AutoPlay
import com.tonihk00.clearplay.player.AutoSource
import com.tonihk00.clearplay.player.VoiceSearch
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** 1.6.3 §1: MEDIA_PLAY_FROM_SEARCH from the phone's assistant goes to the car's voice resolver. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class VoiceSearchTest {
    private class Library : MusicLibrary by FakeServer.client {
        override suspend fun search(query: String, songs: Int, albums: Int, artists: Int): SearchResult {
            val q = query.lowercase()
            val all = listOf("al1", "al2", "al3", "al4").map { FakeServer.album(it).copy(song = emptyList()) }
            return SearchResult(
                albums = all.filter { it.name.lowercase().contains(q) }.take(albums),
                songs = FakeServer.songs.filter { it.title.lowercase().contains(q) || it.artist!!.lowercase().contains(q) }.take(songs),
            )
        }
        override suspend fun playlists() = emptyList<com.tonihk00.clearplay.data.api.Playlist>()
    }

    private val app = RuntimeEnvironment.getApplication()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    private val source = FakeAutoSource().apply { override = AutoSource.Where.Online(Library(), FakeServer.client, "Demo") }
    private val play = AutoPlay(source, AutoBrowser(app, scope, source), {}, {}, resume = { null }, afterSet = { it() })

    @After fun stop() = scope.cancel()

    private fun intent(query: String?, vararg extras: Pair<String, String>) =
        Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).apply {
            query?.let { putExtra(SearchManager.QUERY, it) }
            extras.forEach { putExtra(it.first, it.second) }
        }

    @Test fun queryAndHintsBecomeTheSearchRequest() {
        val item = VoiceSearch.request(
            intent(
                " Neon Tides ",
                MediaStore.EXTRA_MEDIA_FOCUS to MediaStore.Audio.Albums.ENTRY_CONTENT_TYPE,
                MediaStore.EXTRA_MEDIA_ALBUM to "Neon Tides",
                MediaStore.EXTRA_MEDIA_ARTIST to "Mira Vale",
                MediaStore.EXTRA_MEDIA_TITLE to " ",
                "unrelated.extra" to "x",
            ),
        )!!
        assertEquals("", item.mediaId)
        assertNull("no stream URL: the service resolves it", item.requestMetadata.mediaUri)
        assertEquals("Neon Tides", item.requestMetadata.searchQuery)
        val e = item.requestMetadata.extras!!
        assertEquals("Neon Tides", e.getString(MediaStore.EXTRA_MEDIA_ALBUM))
        assertEquals("Mira Vale", e.getString(MediaStore.EXTRA_MEDIA_ARTIST))
        assertEquals(MediaStore.Audio.Albums.ENTRY_CONTENT_TYPE, e.getString(MediaStore.EXTRA_MEDIA_FOCUS))
        assertFalse("blank hints are dropped", e.containsKey(MediaStore.EXTRA_MEDIA_TITLE))
        assertFalse(e.containsKey("unrelated.extra"))
    }

    @Test fun otherIntentsAreNotVoiceRequests() {
        assertNull(VoiceSearch.request(Intent(Intent.ACTION_MAIN)))
        assertNull(VoiceSearch.request(null))
    }

    @Test fun noQueryIsAnEmptySearch() {
        assertEquals("", VoiceSearch.request(intent(null))!!.requestMetadata.searchQuery)
    }

    @Test fun anAlbumAskedForPlaysThatAlbumThroughTheSessionsResolver() = runBlocking {
        val item = VoiceSearch.request(intent("static bloom"))!!
        val set = play.set(listOf(item), C.INDEX_UNSET, C.TIME_UNSET)
        assertEquals(FakeServer.album("al4").song.map { it.id }, set.mediaItems.map { it.mediaId })
        assertEquals(0, set.startIndex)
    }

    @Test fun artistAndAlbumHintsAreUsed() = runBlocking {
        val item = VoiceSearch.request(intent("Neon Tides by Mira Vale", MediaStore.EXTRA_MEDIA_ALBUM to "Neon Tides", MediaStore.EXTRA_MEDIA_ARTIST to "Mira Vale"))!!
        val set = play.set(listOf(item), C.INDEX_UNSET, C.TIME_UNSET)
        assertEquals(FakeServer.album("al1").song.map { it.id }, set.mediaItems.map { it.mediaId })
    }

    @Test fun emptyQueryShufflesTheLibraryWhenNothingIsSaved() = runBlocking {
        var endless = false
        val p = AutoPlay(source, AutoBrowser(app, scope, source), { endless = it }, {}, resume = { null }, afterSet = { it() })
        val set = p.set(listOf(VoiceSearch.request(intent(""))!!), C.INDEX_UNSET, C.TIME_UNSET)
        assertTrue(set.mediaItems.isNotEmpty())
        assertTrue("shuffle library on", endless)
    }

    @Test fun manifestRoutesTheIntentToTheInvisibleActivity() {
        val found = app.packageManager.queryIntentActivities(
            Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).addCategory(Intent.CATEGORY_DEFAULT).setPackage(app.packageName), 0,
        )
        assertEquals(listOf("com.tonihk00.clearplay.VoiceSearchActivity"), found.map { it.activityInfo.name })
        assertEquals("not the main screen", 0, found.count { it.activityInfo.name.endsWith("MainActivity") })
    }
}
