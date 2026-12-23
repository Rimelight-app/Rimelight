package com.tonihk00.clearplay

import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.data.PlaybackSource
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.library.SyncRules
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.0 (D3, D4): pages come from the phone, complete at once, and a lost connection leaves them alone. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V180PagesTest : V180App(V180Server(V180Server.big(1_500))) {
    private val album = nd.albums[2]
    private val artist = nd.artists[3]
    private val genre = nd.songs.first().genres.first().name

    init {
        val entry = nd.songs.filterIndexed { i, _ -> i % 4 == 1 }
        nd.playlists = listOf(Playlist("p1", "Long drive", songCount = entry.size, duration = 4_000, owner = "toni", changed = "2026-12-01T00:00:00Z", entry = entry))
    }

    private fun songsOf(id: String) = nd.songs.filter { it.albumId == id }.sortedBy { it.track }

    /** From now on the server takes every question and answers none; only whether it is there. */
    private fun silence() {
        val never = CompletableDeferred<Unit>()
        nd.before = { e, _ -> if (e != "ping") never.await(); null }
    }

    @Test fun everyPageIsCompleteInItsFirstFrameWithoutAnyRequest() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        silence()
        val from = nd.log.size
        val back = { seesIcon("Back") }

        firstFrame("an album", back, { tap(album.name, now = true) }) { sees(songsOf(album.id)[0].title) && sees(songsOf(album.id)[4].title) && sees("${album.songCount} songs") }
        tapIcon("Back")
        libraryTab("Artists")
        firstFrame("an artist", back, { tap(artist.name, now = true) }) {
            val own = nd.songs.count { s -> s.albumArtists.any { it.id == artist.id } }
            sees(nd.albums.last { a -> a.artistId == artist.id }.name) && sees("$own songs") && seesIcon("Shuffle")
        }
        tapIcon("Back")
        libraryTab("Playlists")
        val list = nd.playlists.single()
        firstFrame("a playlist", back, { tap(list.name, now = true) }) { sees(list.entry[0].title) && sees(list.entry[4].title) && sees("${list.entry.size} songs") }
        tapIcon("Back")
        libraryTab("Genres")
        val inGenre = nd.songs.count { s -> s.genres.any { it.name == genre } }
        assertTrue("more than the 300 of 1.7.3 would be nice to see: $inGenre", inGenre > 100)
        firstFrame("a genre", back, { tap(genre, now = true) }) { sees("$inGenre songs") && places().size > 3 }
        tapIcon("Back")
        assertEquals("nothing was asked", emptyList<String>(), asked(from))
    }

    @Test fun everyTabIsThereAtOnceAndInFullLength() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        silence()
        val from = nd.log.size
        assertTrue("albums", sees(nd.albums[0].name))
        scrollTo(nd.albums.size - 1)
        assertTrue("the last album without growing", sees(nd.albums.last().name))
        for ((tab, first) in listOf("Artists" to nd.artists[0].name, "Songs" to nd.songs[0].title, "Playlists" to "Long drive", "Genres" to genre)) {
            libraryTab(tab)
            assertTrue(tab, sees(first))
        }
        libraryTab("Songs")
        scrollTo(nd.songs.size) // the row "Shuffle library" is first
        assertTrue("the last song", sees(nd.songs.last().title))
        assertEquals(emptyList<String>(), asked(from))
    }

    @Test fun searchAnswersFromTheFirstLetterWithoutTheServer() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        silence()
        val from = nd.log.size
        goTo("Search")
        val field = rule.onNode(hasSetTextAction())
        field.performTextInput("v")
        await("one letter") { places().size >= 3 }
        field.performTextReplacement("artist 0003")
        await("an artist") { sees("Artist 0003") }
        assertEquals(emptyList<String>(), asked(from))
    }

    /** The page is read before it opens. Back and a tab tapped in that moment mean what they meant until 1.7.3. */
    @Test fun backOrATabBeforeThePageIsThere() {
        signIn(); show()
        fun back() = rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        val album = run { app.appLibrary!!.albumList("alphabeticalByName", 1) }.single().name
        repeat(3) {
            tap(album, now = true); back()
            assertEquals("the app stays", false, rule.activity.isFinishing)
            settle()
            assertEquals("on its list", false to true, seesIcon("Back") to sees(album))
        }
        tap(album)
        assertTrue("and the album opens as before", seesIcon("Back"))
        back(); settle()
        assertEquals(false to false, seesIcon("Back") to rule.activity.isFinishing)
        tap(album, now = true); goTo("Stats")
        assertEquals("the tab that was tapped last", false to true, seesIcon("Back") to sees("Statistics"))
        // Nothing is left behind: Back on a tab's first page leaves the app.
        goTo("Library"); back()
        assertTrue(rule.activity.isFinishing)
    }

    /** Library tabs, an album, a playlist and search: the connection goes and comes back. */
    @Test fun aLostConnectionLeavesEveryPageWhereItIs() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        val library = app.library.value
        fun drop(what: String) {
            val before = places()
            assertTrue("$what shows something: $before", before.size >= 3)
            val from = nd.log.size
            connection(false)
            assertEquals("$what, offline", before, places())
            connection(true)
            await("looked for changes") { nd.log.drop(from).any { it.startsWith("getScanStatus") } }
            run { app.appLibrary!!.sync.join() }
            settle()
            assertEquals("$what, back online", before, places())
            assertEquals("$what: nothing is loaded again", emptyList<String>(), pageRequests(from))
            assertSame("the same library", library, app.library.value)
        }
        scrollTo(60); drop("Albums")
        libraryTab("Artists"); scrollTo(15); drop("Artists")
        libraryTab("Songs"); scrollTo(800); drop("Songs")
        libraryTab("Genres"); drop("Genres")
        libraryTab("Artists"); assertTrue("each tab keeps its own place", sees(nd.artists[15].name))
        libraryTab("Albums"); assertTrue(sees(nd.albums[60].name))
        tap(nd.albums[60].name); drop("an album")
        tapIcon("Back")
        assertTrue("and so does the page below", sees(nd.albums[60].name))
        libraryTab("Playlists"); tap("Long drive"); scrollTo(200); drop("a playlist")
        tapIcon("Back")
        goTo("Search")
        rule.onNode(hasSetTextAction()).performTextInput("ember")
        await("results") { places().size >= 3 }
        settle()
        drop("search")
    }

    @Test fun changingSettingsReloadsNothing() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        val library = app.library.value
        scrollTo(60)
        val before = places()
        val from = nd.log.size
        for (change in listOf<(com.tonihk00.clearplay.data.Settings) -> com.tonihk00.clearplay.data.Settings>(
            { it.copy(playbackSource = PlaybackSource.Server) }, { it.copy(phoneMusic = !it.phoneMusic) }, { it.copy(backdrop = Backdrop.entries.first { b -> b != it.backdrop }) },
            { it.copy(similarMusic = !it.similarMusic) },
        )) {
            run { app.settings.update(change) }
            settle()
            assertEquals(before, places())
        }
        assertSame(library, app.library.value)
        assertEquals(emptyList<String>(), asked(from))
    }

    @Test fun anOpenPageFollowsTheLibraryAndStaysWhereItIs() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        libraryTab("Songs"); scrollTo(800)
        val before = places()
        val shown = nd.songs.first { it.title in before }
        nd.songs = nd.songs.map { if (it.id == shown.id) it.copy(title = "Renamed on the server") else it }
        nd.lastScan = "2026-12-22T08:00:00Z"
        app.libraryEvent(SyncRules.Event.scanFinished)
        await("the new title") { sees("Renamed on the server") }
        settle()
        val after = places()
        assertEquals("the other rows didn't move", before - shown.title, after - "Renamed on the server")
        assertEquals("nor did this one", before[shown.title], after["Renamed on the server"])
    }
}
