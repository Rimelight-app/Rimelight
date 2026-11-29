package com.tonihk00.clearplay.auto

import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.SearchResult
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.AutoId
import com.tonihk00.clearplay.player.AutoNode
import com.tonihk00.clearplay.player.AutoTree
import com.tonihk00.clearplay.player.AutoTree.Mode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 1.6.2 section 4: the rules of Android Auto's browse tree (plain JVM). */
class AutoTreeTest {
    private val song = Song("mf-1", "Afterglow", "Mira Vale", albumId = "al1", coverArt = "al1")

    @Test fun atMostFourBrowsableTabs() {
        val tabs = AutoTree.tabs()
        assertEquals(listOf("Home", "Library", "Playlists", "Downloads"), tabs.map { it.title })
        assertTrue(tabs.all { it.browsable && !it.playable })
        assertEquals(4, AutoTree.tabs(10).size)
        assertEquals("the car's ROOT_CHILDREN_LIMIT", 3, AutoTree.tabs(3).size)
        assertEquals(1, AutoTree.tabs(0).size)
        assertTrue("each tab has its icon", tabs.all { it.icon != null })
    }

    @Test fun homeHasResumeOnlyWithASavedQueue() {
        val without = AutoTree.home(Mode.Online, "Home server", resume = null, hasSongs = true)
        assertEquals(listOf("Shuffle library", "Recently added", "Recently played", "Most played"), without.map { it.title })
        assertFalse(without.any { it.id == AutoId.Resume })
        val with = AutoTree.home(Mode.Online, "Home server", resume = song, hasSongs = true)
        assertEquals(AutoId.Resume, with.first().id)
        assertEquals("Resume · Afterglow", with.first().title)
        assertTrue(with.first().playable)
        assertTrue(with.first { it.id == AutoId.Shuffle }.playable)
        assertEquals(listOf("newest", "recent", "frequent"), with.mapNotNull { (it.id as? AutoId.AlbumList)?.type })
    }

    @Test fun offlineHidesServerRowsAndKeepsDownloads() {
        val home = AutoTree.home(Mode.Offline, "Home server", resume = song, hasSongs = true)
        assertEquals("Can't reach Home server.", home.first().title)
        assertEquals("Downloads still work.", home.first().subtitle)
        assertFalse(home.first().browsable || home.first().playable)
        assertFalse("no server rows", home.any { it.id is AutoId.AlbumList })
        assertEquals(listOf(AutoId.Message, AutoId.Resume, AutoId.Shuffle), home.map { it.id })
        assertEquals("nothing downloaded: no shuffle", listOf(AutoId.Message), AutoTree.home(Mode.Offline, "S", null, hasSongs = false).map { it.id })
        assertEquals(listOf(AutoId.Message), AutoTree.library(Mode.Offline, "S").map { it.id })
        assertEquals(listOf(AutoId.Message), AutoTree.playlists(Mode.Offline, "S", listOf(Playlist("p1", "x"))).map { it.id })
        assertEquals("the Downloads tab stays", 4, AutoTree.tabs().size)
        val dl = AutoTree.downloads(listOf(Album("al1", "Neon Tides")), emptyList())
        assertEquals(listOf(AutoId.DownloadedAlbum("al1")), dl.map { it.id })
    }

    @Test fun phoneMusicOnlyHasNoHistoryRowsAndHidesEmptyRows() {
        assertEquals(listOf(AutoId.Resume, AutoId.Shuffle), AutoTree.home(Mode.Local, "", song, hasSongs = true).map { it.id })
        assertEquals(emptyList<AutoId>(), AutoTree.home(Mode.Local, "", null, hasSongs = false).map { it.id })
        assertEquals(listOf(AutoId.LibAlbums, AutoId.LibArtists), AutoTree.library(Mode.Local, "", setOf(AutoId.Favourites)).map { it.id })
    }

    @Test fun capsHold() {
        val albums = (1..150).map { Album("al$it", "Album $it") }
        assertEquals(100, AutoTree.albumList(albums).size)
        val playlists = (1..250).map { Playlist("p$it", "List $it", songCount = it) }
        assertEquals(200, AutoTree.playlists(Mode.Online, "S", playlists).size)
        val big = Playlist("big", "Big Playlist 10000", 10_000, entry = (1..10_000).map { Song("s$it", "Song $it") })
        val shown = AutoTree.playlistSongs(big)
        assertEquals(500, shown.size)
        assertEquals(AutoId.Song("playlist", "big", "s1"), shown.first().id)
        assertEquals(AutoId.Song("playlist", "big", "s500"), shown.last().id)
        val r = SearchResult(
            artists = (1..30).map { Artist("ar$it", "A$it") },
            albums = (1..30).map { Album("al$it", "Al$it") },
            songs = (1..60).map { Song("s$it", "S$it", albumId = "al1") },
        )
        val groups = AutoTree.search(r).groupingBy { it.group }.eachCount()
        assertEquals(mapOf(AutoTree.GROUP_SONGS to 20, AutoTree.GROUP_ALBUMS to 10, AutoTree.GROUP_ARTISTS to 10), groups)
        assertEquals("Library A–Z: no cap needed (measured, see report)", Int.MAX_VALUE, AutoTree.LIBRARY_CAP)
        assertEquals(5006, AutoTree.albumsAZ((1..5006).map { Album("a$it", "Album $it") }).size)
    }

    @Test fun aToZIgnoresCaseAndAccents() {
        val names = listOf("zebra", "Émile", "apple", "Ünder", "Banana", "éclair", "Edgar", "über", "ápple", "10 Years", "_Underscore", "Ångström")
        val sorted = AutoTree.albumsAZ(names.map { Album(it, it) }).map { it.title }
        assertEquals(listOf("10 Years", "_Underscore", "Ångström", "apple", "ápple", "Banana", "éclair", "Edgar", "Émile", "über", "Ünder", "zebra"), sorted)
        assertEquals(AutoTree.sortKey("ÉMILE"), AutoTree.sortKey("emile"))
        val artists = AutoTree.artistsAZ(listOf(Artist("1", "björk"), Artist("2", "Bjork"), Artist("3", "Abba"))).map { it.title }
        assertEquals(listOf("Abba", "Bjork", "björk"), artists)
    }

    @Test fun groupTitlesAreContiguous() {
        val dl = AutoTree.downloads(
            listOf(Album("b", "Beta"), Album("a", "Alpha")),
            listOf(Album("local:2", "Phone B"), Album("local:1", "Phone A")),
        )
        assertEquals(listOf(null, null, "On this phone", "On this phone"), dl.map { it.group })
        assertEquals(listOf("Alpha", "Beta", "Phone A", "Phone B"), dl.map { it.title })
        val search = AutoTree.search(SearchResult(listOf(Artist("ar", "A")), listOf(Album("al", "B")), listOf(song)))
        val order = search.map { it.group }
        assertEquals(listOf("Songs", "Albums", "Artists"), order.distinct())
        for (g in order.distinct()) {
            val first = order.indexOf(g); val last = order.lastIndexOf(g)
            assertTrue("$g contiguous", order.subList(first, last + 1).all { it == g })
        }
    }

    @Test fun albumSongsStartWithShuffleThenTheSongsInOrder() {
        val album = Album("al1", "Neon Tides", song = (1..3).map { Song("s$it", "T$it", albumId = "al1") })
        val rows = AutoTree.albumSongs(album)
        assertEquals(AutoId.ShuffleAlbum("al1"), rows.first().id)
        assertTrue(rows.first().playable)
        assertEquals(listOf("s1", "s2", "s3"), rows.drop(1).map { (it.id as AutoId.Song).songId })
        assertTrue(rows.drop(1).all { (it.id as AutoId.Song).parent == "album" && it.kind == AutoNode.Kind.Song })
        assertEquals("downloaded album songs say so", "dl-album", (AutoTree.albumSongs(album, downloaded = true)[1].id as AutoId.Song).parent)
        assertEquals("a search song points at its album", AutoId.Song("search-album", "al1", "mf-1"), AutoTree.search(SearchResult(songs = listOf(song))).single().id)
    }

    @Test fun stylesAlbumsGridArtistsList() {
        val lib = AutoTree.library(Mode.Online, "S")
        assertEquals(AutoNode.Style.Grid, lib.first { it.id == AutoId.LibAlbums }.kind.childStyle)
        assertEquals(AutoNode.Style.List, lib.first { it.id == AutoId.LibArtists }.kind.childStyle)
        assertEquals("an artist's albums: grid", AutoNode.Style.Grid, AutoTree.artistRow(Artist("a", "A")).kind.childStyle)
    }
}
