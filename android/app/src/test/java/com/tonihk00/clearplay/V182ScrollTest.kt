package com.tonihk00.clearplay

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performTextReplacement
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.SearchResult
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.search.Answers
import com.tonihk00.clearplay.ui.search.PhoneWords
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.2: what scrolling composes, and searching the phone's own music without the server. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V182ScrollTest : V180App(V180Server(V180Server.big(1_500))) {
    init {
        val entry = nd.songs.filterIndexed { i, _ -> i % 4 == 1 }
        nd.playlists = listOf(Playlist("p1", "Long drive", songCount = entry.size, duration = 4_000, owner = "toni", changed = "2026-12-01T00:00:00Z", entry = entry))
    }

    /** The finger moves the page by [px] a frame, [frames] times. */
    private fun drag(px: Float, frames: Int) = repeat(frames) {
        rule.runOnUiThread { rule.onAllNodes(scrolling).onLast().fetchSemanticsNode().config[SemanticsActions.ScrollBy].action!!(0f, px) }
        rule.mainClock.advanceTimeByFrame()
    }

    private fun scrolls(page: String, what: String) {
        settle()
        val top = composed { drag(3f, 12) }
        val down = composed { drag(150f, 24) }
        fun all(m: Map<String, Int>) = "${m[page] ?: 0} of ${m.values.sum()}"
        println("COMPOSED $what: ${all(top)} near the top, ${all(down)} further down")
        assertEquals("$what, slowly from its top: $top", 0, top[page] ?: 0)
        assertEquals("$what, further down: $down", 0, down[page] ?: 0)
    }

    @Test fun scrollingComposesRowsAndNotThePageAroundThem() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        libraryTab("Songs"); scrolls("SongsTab", "Songs")
        libraryTab("Artists"); scrolls("ArtistsTab", "Artists")
        libraryTab("Playlists")
        tap("Long drive"); await("the playlist") { seesIcon("Back") }; scrolls("PlaylistScreen", "a playlist"); tapIcon("Back")
        libraryTab("Albums")
        tap(nd.albums[2].name); await("the album") { seesIcon("Back") }; scrolls("AlbumContent", "an album")
    }

    // ---- the phone's own music in Search ----

    private val phone = List(3_000) { Song(id = "local:$it", title = if (it % 40 == 7) "Übung $it" else "Track $it", artist = if (it % 2 == 0) "Å band" else "Nobody", album = "Tape ${it / 12}") }

    @Test fun offlineThePhonesMusicIsFoundAsBefore() {
        val words = run { PhoneWords.of(phone) }
        fun before(q: String): List<Song> {
            val asked = com.tonihk00.clearplay.data.library.SearchText.words(q).split(' ').filter { it.isNotEmpty() }
            if (asked.isEmpty()) return emptyList()
            return phone.filter { s -> com.tonihk00.clearplay.data.library.SearchText.words(listOfNotNull(s.title, s.artist, s.album).joinToString(" ")).let { t -> asked.all(t::contains) } }.take(60)
        }
        for (q in listOf("t", "track", "ubung", "ÜBUNG 7", "a band", "tape 12 nobody", "nothing like it", "  ", "?")) assertEquals(q, before(q), words.find(q))
    }

    @Test fun lettersTypedOfflineShowTheirOwnResults() {
        signIn(); show()
        phoneMusic(phone)
        connection(false)
        goTo("Search")
        val field = rule.onNode(hasSetTextAction())
        for (q in listOf("ub", "ubung 7", "zzz", "ubung 47", "tape 249")) {
            field.performTextReplacement(q); settle()
            val songs = phone.filter { s -> q.split(' ').all { w -> com.tonihk00.clearplay.data.library.SearchText.words("${s.title} ${s.artist} ${s.album}").contains(w) } }
            assertEquals(q, songs.isNotEmpty(), sees(songs.firstOrNull()?.title ?: "-"))
            assertEquals("$q: ${texts().keys}", songs.isEmpty(), sees("Nothing found"))
        }
    }

    @Test fun onlyTheLastAnswersAreKept() {
        val answers = Answers()
        val some = SearchResult()
        repeat(100) { answers["q$it"] = some; answers["q0"] }
        assertEquals(Answers.KEPT, answers.size)
        assertTrue("the one asked for again", "q0" in answers && "q99" in answers)
        assertFalse("q50" in answers)
    }
}
