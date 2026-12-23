package com.tonihk00.clearplay

import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.State
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.Playable
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.LocalPlayable
import com.tonihk00.clearplay.ui.UiActions
import com.tonihk00.clearplay.ui.library.ArtistScreen
import com.tonihk00.clearplay.ui.library.GenreScreen
import com.tonihk00.clearplay.ui.library.PlaylistScreen
import com.tonihk00.clearplay.ui.library.SongsTab
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.0 (D3, D5): what a tap on a song or on Play hands to the player, from lists that aren't in memory. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V180TapTest : V180App(V180Server(V180Server.big(3_000))) {
    private class Played(val songs: List<Song>, val index: Int, val shuffle: Boolean, val queue: String?)
    private val played = ArrayList<Played>()
    private val next = ArrayList<List<Song>>()
    private val actions = object : UiActions {
        override fun play(songs: List<Song>, index: Int, shuffle: Boolean, queue: String?) { played += Played(songs, index, shuffle, queue) }
        override fun playNext(songs: List<Song>) { next += songs }
    }

    private fun page(content: @Composable () -> Unit) {
        rule.setContent {
            val plays: State<Playable> = app.playable.collectAsState()
            ClearPlayTheme { CompositionLocalProvider(LocalLibrary provides app.appLibrary, LocalActions provides actions, LocalPlayable provides plays) { content() } }
        }
        settle()
    }

    private fun played(): Played { await("played") { played.isNotEmpty() }; return played.removeAt(0) }

    @Test fun aSongInTheListOfAllQueuesAThousandAroundIt() {
        signIn()
        page { SongsTab(PaddingValues(0.dp), null) }
        val from = nd.log.size
        for ((row, first) in listOf(0 to 0, 40 to 0, 1_700 to 1_600, 2_990 to 2_890)) {
            scrollTo(row + 1)
            tap(nd.songs[row].title)
            val p = played()
            assertEquals("row $row", nd.songs[row].id, p.songs[p.index].id)
            assertEquals("around row $row", nd.songs.drop(first).take(1_000).map { it.id }, p.songs.map { it.id })
        }
        assertEquals(emptyList<String>(), asked(from))
    }

    @Test fun withoutTheServerOnlyDownloadsAreQueued() {
        signIn()
        val here = nd.songs.filterIndexed { i, _ -> i % 700 == 5 }
        page { SongsTab(PaddingValues(0.dp), null) }
        connection(false)
        downloads(emptyMap(), here)
        settle()
        scrollTo(1_406)
        tap(nd.songs[1_405].title)
        val p = played()
        assertEquals(here.map { it.id }, p.songs.map { it.id })
        assertEquals(2, p.index)
    }

    @Test fun aGenreHasAllItsSongsAndQueuesAThousand() {
        signIn()
        val name = nd.songs.first().genres.first().name
        nd.songs = nd.songs.map { it.copy(genre = name, genres = nd.songs.first().genres) } // one genre for everything
        nd.lastScan = "2026-12-22T08:00:00Z"
        app.appLibrary!!.reload()
        await("read again") { run { app.appLibrary!!.songIdsOfGenre(name) }!!.size == 3_000 }
        page { GenreScreen(name, 0.dp, null) {} }
        assertTrue("${texts().keys}", sees("3000 songs") || sees("3,000 songs") || sees("3 000 songs"))
        val ids = nd.songs.map { it.id }.sorted()
        scrollTo(2_001)
        val row = rowsShown().first { it in 1_990..2_010 }
        tap(nd.songs.first { it.id == ids[row] }.title)
        val p = played()
        assertEquals(1_000, p.songs.size)
        assertEquals(ids[row], p.songs[p.index].id)
        assertEquals(ids.subList(row - 100, minOf(3_000, row + 900)), p.songs.map { it.id })
        scrollTo(0)
        tapIcon("Shuffle")
        assertTrue("any thousand of them", played().let { it.shuffle && it.songs.size == 1_000 && it.songs.map { s -> s.id }.toSet().size == 1_000 })
    }

    /** Which rows of the genre are on screen, by their titles (they repeat, so by all of them). */
    private fun rowsShown(): List<Int> {
        val shown = places().keys
        val titles = nd.songs.sortedBy { it.id }.map { it.title }
        return titles.indices.filter { titles[it] in shown && titles.count { t -> t == titles[it] } == 1 }
    }

    @Test fun aPlaylistQueuesAllOfItWithItsName() {
        nd.playlists = listOf(Playlist("p", "Everything", songCount = 3_000, entry = nd.songs.reversed(), owner = "toni", changed = "2026-12-01T00:00:00Z"))
        signIn()
        page { PlaylistScreen("p", 0.dp, null) {} }
        val order = nd.songs.reversed().map { it.id }
        scrollTo(2_501)
        val title = nd.songs.reversed()[2_500].title
        tap(title)
        val p = played()
        assertEquals("Everything", p.queue)
        assertEquals(order, p.songs.map { it.id })
        assertEquals(title, p.songs[p.index].title)
        scrollTo(0)
        tapIcon("Play next")
        await("queued") { next.isNotEmpty() }
        assertEquals(order, next.single().map { it.id })
    }

    @Test fun anArtistPlaysEveryAlbumInThePagesOrder() {
        signIn()
        val artist = nd.artists[7]
        page { ArtistScreen(artist.id, 0.dp) {} }
        val from = nd.log.size
        tap("Play")
        val p = played()
        val own = nd.songs.filter { s -> s.albumArtists.any { it.id == artist.id } }
        assertEquals(own.map { it.id }.toSet(), p.songs.map { it.id }.toSet())
        assertEquals("album by album", p.songs.map { it.albumId }.distinct().size, p.songs.map { it.albumId }.zipWithNext().count { (a, b) -> a != b } + 1)
        assertEquals("nothing asked for it", emptyList<String>(), asked(from))
    }
}
