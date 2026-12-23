package com.tonihk00.clearplay.auto

import androidx.media3.common.util.UnstableApi
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.data.Playable
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.SearchResult
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicException
import com.tonihk00.clearplay.data.library.WhatPlays
import com.tonihk00.clearplay.player.AutoBrowser
import com.tonihk00.clearplay.player.AutoId
import com.tonihk00.clearplay.player.AutoIds
import com.tonihk00.clearplay.player.AutoNode
import com.tonihk00.clearplay.player.AutoSource
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** 1.8.0 (D6): the car shows the library as it is now, and without the server only what plays. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180CarTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    private val source = FakeAutoSource()
    private val browser = AutoBrowser(RuntimeEnvironment.getApplication(), scope, source)

    @After fun stop() = scope.cancel()

    private var albums = (0 until 5).map { Album("a$it", "Album $it", "Someone") }
    private val library = object : MusicLibrary by OfflineLibrary(emptyList()) {
        override val hasServer = true
        override val serverAnswers = true
        override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?) = albums.drop(offset).take(size)
    }
    private fun online(l: MusicLibrary = library) = AutoSource.Where.Online(l, FakeServer.client, "Demo server")
    private suspend fun titles(id: AutoId, where: AutoSource.Where) = browser.loaded(id, where)!!.nodes.map { it.title }

    @Test fun aListIsWhatTheLibraryHasNow() = runBlocking {
        assertEquals(5, titles(AutoId.LibAlbums, online()).size)
        albums = albums.map { if (it.id == "a2") it.copy(name = "New name") else it } + Album("a5", "Album 5")
        assertEquals("no copy of its own", listOf("Album 0", "Album 1", "Album 3", "Album 4", "Album 5", "New name"), titles(AutoId.LibAlbums, online()))
        // The same with letter folders, which are only worked out again for other rows.
        albums = (0 until 3_000).map { Album("b$it", "${'A' + it % 26} long album name to fill the list %05d".format(it), "Some artist with a long name $it") }
        val letters = browser.loaded(AutoId.LibAlbums, online())!!.nodes
        assertTrue(letters.all { it.id is AutoId.Letter })
        albums = albums.drop(1_000)
        val fewer = browser.loaded(AutoId.LibAlbums, online())!!.nodes
        assertEquals(2_000, fewer.sumOf { it.subtitle!!.substringBefore(' ').toInt() })
    }

    @Test fun anAlbumPageOffersNoRadioOnceTheServerIsGone() = runBlocking {
        val rows = browser.loaded(AutoId.Album("al1"), source.where())!!.nodes
        assertTrue(rows.any { it.id == AutoId.RadioAlbum("al1") })
        source.downloads = FakeServer.album("al1").song
        source.goOffline()
        // Asked again before the app has said that anything changed: until 1.7.3 the copy of 5 minutes answered.
        val offline = browser.loaded(AutoId.Album("al1"), source.where())!!.nodes
        assertFalse(offline.any { it.id == AutoId.RadioAlbum("al1") })
        assertEquals("the rest of the page stays", rows.filterNot { it.id == AutoId.RadioAlbum("al1") }.map { it.id }, offline.map { it.id })
    }

    // ---- what the car gets without the server ----

    private fun song(i: Int, title: String = "Song $i", album: Int = i / 2) =
        Song(id = "s$i", title = title, artist = "Artist $album", artistId = "ar$album", album = "Record $album", albumId = "al$album", track = i % 2, coverArt = "al$album")
    private val songs = (0 until 8).map(::song)
    private val phone = Song(id = "local:1", title = "Phone song 3", artist = "Me", artistId = "local-artist:1", album = "Memos", albumId = "local-album:1")

    /** The stored library: all of it, and it knows its server doesn't answer. */
    private val stored = object : MusicLibrary by OfflineLibrary(songs) {
        override val hasServer = true
        override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?) =
            listOf(3, 0, 2, 1).map { Album("al$it", "Record $it") }.drop(offset).take(size)
        override suspend fun playlists() = listOf(Playlist("p", "Mix", songCount = 8), Playlist("q", "None of it here", songCount = 1))
        override suspend fun playlist(id: String) = if (id == "p") Playlist("p", "Mix", songCount = 8, entry = songs) else Playlist("q", "None of it here", songCount = 1, entry = listOf(songs[7]))
        override suspend fun search(query: String, songs: Int, albums: Int, artists: Int) = OfflineLibrary(this@V180CarTest.songs).search(query, songs, albums, artists)
    }

    private fun offline(downloaded: List<Song>, withPhone: Boolean = true): WhatPlays {
        val plays = Playable(false, downloaded.mapTo(HashSet()) { it.id }, downloaded.mapTo(HashSet()) { it.albumId!! })
        return WhatPlays(stored, plays, downloaded + if (withPhone) listOf(phone) else emptyList())
    }

    @Test fun onlyWhatPlaysIsListed() = runBlocking {
        val l = offline(listOf(songs[0], songs[5]))
        val where = AutoSource.Where.Offline("Demo server", l)
        assertEquals("its songs that play", listOf("Shuffle", "Song 5"), titles(AutoId.Album("al2"), where))
        assertEquals("most played, as the library knows it", listOf("Record 0", "Record 2"), titles(AutoId.AlbumList("frequent"), where))
        assertEquals("a playlist", listOf("Song 0", "Song 5"), titles(AutoId.Playlist("p"), where))
        assertEquals("an artist's albums", listOf("Record 2"), titles(AutoId.Artist("ar2"), where))
        val found = l.search("song", 20, 10, 10)
        assertEquals("search: the library's, then the phone's", listOf("s0", "s5", "local:1"), found.songs.map { it.id })
        assertEquals("not more than it was asked for", 2, l.search("song", 2, 10, 10).songs.size)
        assertEquals(SearchResult(), l.search("nothing like it", 20, 10, 10))
        repeat(5) { assertEquals("shuffle library: the downloads", setOf("s0", "s5"), l.randomSongs(50).map { it.id }.toSet()) }
        for (gone in listOf<suspend () -> Any>({ l.album("al1") }, { l.playlist("q") }, { l.artist("ar3") })) {
            try { gone(); fail("not here") } catch (e: SubsonicException) { assertEquals(70, e.code) }
        }
    }

    /** Playback source "Always server": downloads don't play, so the car doesn't list them. */
    @Test fun withNothingThatPlaysThereIsOnlyThePhonesMusic() = runBlocking {
        val l = offline(emptyList())
        assertEquals(listOf("local:1"), l.randomSongs(50).map { it.id })
        assertEquals(listOf("local:1"), l.search("song", 20, 10, 10).songs.map { it.id })
        assertEquals(emptyList<Song>(), offline(emptyList(), withPhone = false).randomSongs(50))
        source.downloads = emptyList(); source.phone = emptyList(); source.goOffline()
        val home = browser.loaded(AutoId.Tab(AutoId.TabKind.Home), source.where())!!.nodes
        assertFalse("no Shuffle library that plays nothing", home.any { it.id == AutoId.Shuffle })
        assertEquals("ids and texts stay", listOf("msg"), home.map { AutoIds.encode(it.id) })
        assertEquals(AutoNode.Kind.Message, home.first().kind)
    }
}
