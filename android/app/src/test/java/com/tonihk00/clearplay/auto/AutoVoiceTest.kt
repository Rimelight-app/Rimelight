package com.tonihk00.clearplay.auto

import android.os.Bundle
import android.provider.MediaStore
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.SearchResult
import com.tonihk00.clearplay.player.AutoBrowser
import com.tonihk00.clearplay.player.AutoPlay
import com.tonihk00.clearplay.player.AutoSource
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** 1.6.2 section 7: voice requests ("play … on Rimelight", playFromSearch) and car search. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AutoVoiceTest {
    /** FakeServer, with a search that looks at the query and one playlist that can be opened. */
    private class Library : MusicLibrary by FakeServer.client {
        val lateDrive = Playlist("p1", "Late drive", 3, entry = FakeServer.songs.takeLast(3))
        override suspend fun search(query: String, songs: Int, albums: Int, artists: Int): SearchResult {
            val q = query.lowercase()
            val all = listOf("al1", "al2", "al3", "al4").map { FakeServer.album(it).copy(song = emptyList()) }
            return SearchResult(
                albums = all.filter { it.name.lowercase().contains(q) }.take(albums),
                songs = FakeServer.songs.filter { it.title.lowercase().contains(q) || it.artist!!.lowercase().contains(q) }.take(songs),
            )
        }
        override suspend fun playlists() = listOf(lateDrive, Playlist("p2", "Sunday"))
        override suspend fun playlist(id: String) = if (id == "p1") lateDrive else throw IllegalStateException(id)
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    private val source = FakeAutoSource().apply { override = AutoSource.Where.Online(Library(), FakeServer.client, "Demo") }
    private val browser = AutoBrowser(RuntimeEnvironment.getApplication(), scope, source)
    private var saved: MediaSession.MediaItemsWithStartPosition? = null
    private val play = AutoPlay(source, browser, {}, {}, resume = { saved }, afterSet = { it() })

    @After fun stop() = scope.cancel()

    private fun voice(query: String, vararg hints: Pair<String, String>) =
        runBlocking { play.voice(query, Bundle().apply { hints.forEach { putString(it.first, it.second) } }) }

    @Test fun exactAlbum() {
        val p = voice("static bloom")
        assertEquals(FakeServer.album("al4").song.map { it.id }, p.songs.map { it.id })
        assertEquals(0, p.index)
    }

    @Test fun artistAndAlbum() {
        val p = voice("Neon Tides by Mira Vale", MediaStore.EXTRA_MEDIA_ALBUM to "Neon Tides", MediaStore.EXTRA_MEDIA_ARTIST to "Mira Vale")
        assertEquals(FakeServer.album("al1").song.map { it.id }, p.songs.map { it.id })
        // Same album name, another artist: not that album; no playlist or song matches either.
        val wrongArtist = runCatching { voice("Neon Tides", MediaStore.EXTRA_MEDIA_ALBUM to "Neon Tides", MediaStore.EXTRA_MEDIA_ARTIST to "Somebody Else") }
        assertEquals("Couldn't find Neon Tides", (wrongArtist.exceptionOrNull() as AutoPlay.NothingToPlay).message)
    }

    @Test fun playlist() {
        assertEquals(listOf("al4-s9", "al4-s10", "al4-s11"), voice("late drive").songs.map { it.id })
        assertEquals(listOf("al4-s9", "al4-s10", "al4-s11"), voice("something", AutoPlay.PLAYLIST_EXTRA to "Late Drive").songs.map { it.id })
    }

    @Test fun songsWhenNoAlbumOrPlaylist() {
        assertEquals(listOf("al1-s2"), voice("afterglow").songs.map { it.id })
        val byArtist = voice("kairo")
        assertTrue(byArtist.songs.isNotEmpty() && byArtist.songs.all { it.artist == "Kairo" })
        assertEquals("title + artist hints", listOf("al4-s1"), voice("bloom", MediaStore.EXTRA_MEDIA_TITLE to "Bloom", MediaStore.EXTRA_MEDIA_ARTIST to "Kairo").songs.map { it.id })
    }

    @Test fun nothingFound() {
        try {
            voice("zzqx nonsense")
            fail()
        } catch (e: AutoPlay.NothingToPlay) {
            assertEquals("Couldn't find zzqx nonsense", e.message)
        }
    }

    @Test fun emptyQueryResumesElseShufflesTheLibrary() {
        saved = MediaSession.MediaItemsWithStartPosition(source.items(FakeServer.album("al2").song), 2, 5_000)
        val resume = voice("")
        assertEquals(2, resume.prebuilt!!.startIndex)
        saved = null
        val shuffle = voice("  ")
        assertTrue(shuffle.endless)
        assertTrue(shuffle.songs.isNotEmpty())
    }

    @Test fun playFromSearchArrivesAsASearchQuery() = runBlocking {
        // What Media3 hands onSetMediaItems for a legacy playFromSearch (MediaSessionLegacyStub).
        val item = MediaItem.Builder().setMediaId(MediaItem.DEFAULT_MEDIA_ID)
            .setRequestMetadata(MediaItem.RequestMetadata.Builder().setSearchQuery("Static Bloom").setExtras(Bundle()).build()).build()
        val set = play.set(listOf(item), androidx.media3.common.C.INDEX_UNSET, androidx.media3.common.C.TIME_UNSET)
        assertEquals(FakeServer.album("al4").song.map { it.id }, set.mediaItems.map { it.mediaId })
    }

    @Test fun searchGroupsAndOfflineSearchUsesDownloads() = runBlocking {
        val nodes = browser.searchNodes("o")
        assertEquals(listOf("Songs", "Albums"), nodes.map { it.group }.distinct())
        assertTrue(nodes.filter { it.group == "Songs" }.size <= 20)
        source.downloads = FakeServer.album("al3").song.map { it.copy(server = "http://demo.local") }
        source.goOffline()
        val offline = browser.searchNodes("field")
        assertEquals("from downloads", listOf("Field Notes"), offline.filter { it.group == "Albums" }.map { it.title })
    }
}
