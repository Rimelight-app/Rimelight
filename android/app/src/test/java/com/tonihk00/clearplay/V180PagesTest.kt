package com.tonihk00.clearplay

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.data.PlaybackSource
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.library.SyncRules
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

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

    /** The header in the page's first frame, two rows more in each one after it; nothing is loaded, nothing asked. */
    @Test fun everyPageIsCompleteInItsFirstFramesWithoutAnyRequest() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        silence()
        val from = nd.log.size
        val back = { seesIcon("Back") }

        fun rows(songs: List<Song>) = listOf(1, 3, 4).map { last -> { sees(songs[last].title) } }
        // (Its cover first; the rest of the header is a step of its own.)
        firstFrame("an album", back, { tap(album.name, now = true) }, back, listOf({ sees("${album.songCount} songs") && seesIcon("Shuffle") }) + rows(songsOf(album.id)))
        tapIcon("Back")
        libraryTab("Artists")
        val own = nd.songs.count { s -> s.albumArtists.any { it.id == artist.id } }
        val albums = nd.albums.filter { it.artistId == artist.id }.sortedByDescending { it.year ?: 0 }
        firstFrame("an artist", back, { tap(artist.name, now = true) }, { sees("$own songs") && seesIcon("Shuffle") }, listOf({ sees(albums[0].name) && sees(albums[1].name) }, { sees(albums[3].name) }))
        tapIcon("Back")
        libraryTab("Playlists")
        val list = nd.playlists.single()
        firstFrame("a playlist", back, { tap(list.name, now = true) }, { sees("${list.entry.size} songs") }, rows(list.entry))
        tapIcon("Back")
        libraryTab("Genres")
        val inGenre = nd.songs.count { s -> s.genres.any { it.name == genre } }
        assertTrue("more than the 300 of 1.7.3 would be nice to see: $inGenre", inGenre > 100)
        val titles = nd.songs.mapTo(HashSet()) { it.title }
        fun shown() = texts().keys.count { it in titles }
        firstFrame("a genre", back, { tap(genre, now = true) }, { sees("$inGenre songs") }, listOf({ shown() >= 2 }, { shown() >= 4 }, { shown() > 4 }))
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

    /** A page that was left scrolled, even by a little of its header, is back at that place in its first frame. */
    @Test fun aPageThatComesBackHasItsPlaceAtOnce() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        val album = nd.albums[0]
        tap(album.name)
        for (by in listOf(60f, 500f)) {
            rule.onAllNodes(scrolling).onLast().performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, by) }
            settle()
            val before = places().filterKeys { k -> songsOf(album.id).any { it.title == k } }
            assertTrue("songs on screen: $before", before.size > 2)
            tap(album.artist!!)
            assertTrue("the artist's page", sees("ARTIST"))
            rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
            var frames = 0
            while (!sees("ALBUM")) { assertTrue("back on the album", frames++ < 100); ShadowLooper.idleMainLooper(); tellCompose(); rule.mainClock.advanceTimeByFrame() }
            assertTrue("its rows in the first frame", before.keys.all(::sees))
            settle()
            assertEquals("the same place", before, places().filterKeys { it in before })
        }
    }

    /** Asking begins with the letter, not with the frame after it. */
    @Test fun aLetterIsAskedForAtOnce() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        goTo("Search")
        val field = rule.onNode(hasSetTextAction())
        field.performTextInput("v")
        await("one letter") { places().size >= 3 }
        val old = places()
        field.performTextReplacement("artist 0003")
        var frames = 0
        while (places() == old) {
            repeat(100) { ShadowLooper.idleMainLooper(); Thread.sleep(3); tellCompose() } // time for the phone, but no frame
            rule.mainClock.advanceTimeByFrame(); frames++
            assertTrue("a result", frames < 20)
        }
        // Here the store's answer reaches the main thread with a frame, and the next one shows it. Asking only in the
        // frame after the letter made it three.
        assertEquals("the frame with the result, counted from the letter", 2, frames)
    }

    /** Whoever types on wants to see what fits best, however far down the results before were; the same results stay where they are. */
    @Test fun otherResultsAreSeenFromTheFirstOne() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        goTo("Search")
        val field = rule.onNode(hasSetTextAction())
        fun best(q: String) = run { app.appLibrary!!.search(q) }.songs.first().title
        field.performTextInput("s")
        await("one letter") { sees(best("s")) }
        scrollTo(20)
        val down = places()
        assertFalse("scrolled down", sees(best("s")) || sees("SONGS"))
        // A listen or a like answers the search again.
        app.toggleLike(nd.songs.first { it.title in down }); settle()
        assertEquals("the same results stay", down, places())
        goTo("Library"); goTo("Search")
        assertEquals("also after another tab", down, places())
        field.performTextReplacement("silver")
        await("a whole word") { places() != down }
        settle()
        assertTrue("the first ones: ${texts()}", sees("SONGS") && sees(best("silver")))
    }

    /** The results end at the keyboard: rows nobody sees behind it would make each letter's frame twice as long. */
    @Test fun noResultsBehindTheKeyboard() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        goTo("Search")
        rule.onNode(hasSetTextAction()).performTextInput("v")
        await("one letter") { places().size >= 3 }
        val open = places()
        val screen = rule.activity.window.decorView.height
        fun keyboard(height: Int) {
            rule.runOnUiThread {
                val v = rule.activity.window.decorView
                ViewCompat.dispatchApplyWindowInsets(v, WindowInsetsCompat.Builder().setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, height)).setVisible(WindowInsetsCompat.Type.ime(), height > 0).build())
            }
            settle()
        }
        assertTrue("rows down there without a keyboard: $open", open.values.any { it > screen - 500 })
        keyboard(700)
        assertEquals("what is above it stays", open.filterValues { it < screen - 800 }, places().filterValues { it < screen - 800 })
        assertEquals("and nothing is behind it", emptyMap<String, Int>(), places().filterValues { it > screen - 700 })
        keyboard(0)
        assertEquals("all back", open, places())
    }

    /**
     * Back pressed so soon after a tap that the page isn't composed yet, or only just: it goes back from that page.
     * For a frame or two nobody listened to it, and it left the app (nav_stuck, 0.03 s after the tap).
     */
    @Test fun backInAnyFrameAfterATapNeverLeavesTheApp() {
        signIn(); show()
        val album = nd.songs.first().album!!
        // One step: what runs between two frames, or a frame.
        fun step(n: Int) { if (n % 2 == 0) { ShadowLooper.idleMainLooper(); tellCompose(); rule.mainClock.scheduler.runCurrent() } else rule.mainClock.advanceTimeByFrame() }
        for (steps in 0..12) {
            tap(album, now = true)
            Thread.sleep(40) // the page is read elsewhere
            repeat(steps, ::step)
            rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
            assertFalse("Back left the app $steps steps after the tap", rule.activity.isFinishing)
            settle(2_400)
            assertEquals("$steps steps after the tap", false to true, seesIcon("Back") to sees(album))
        }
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
        // Both taps in one go: on a slow machine the page could be read between them, and then it rightly opens first.
        val taps = listOf(album, "Stats").map { t -> rule.onAllNodesWithText(t).fetchSemanticsNodes().last { SemanticsActions.OnClick in it.config } }
        rule.runOnUiThread { for (n in taps) n.config[SemanticsActions.OnClick].action!!() }
        settle()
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
