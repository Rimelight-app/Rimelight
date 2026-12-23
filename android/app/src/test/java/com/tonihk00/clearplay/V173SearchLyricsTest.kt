package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.SearchResult
import com.tonihk00.clearplay.player.PlaybackTiming
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.player.SyncedLyrics
import com.tonihk00.clearplay.ui.search.SearchScreen
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.7.3: search answers belong to their query (U4); lyrics ask for the fast screen only while a line can still glide. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V173SearchLyricsTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private class Finder : MusicLibrary by OfflineLibrary(emptyList()) {
        override val hasServer = true
        override val serverAnswers = true
        val answers = HashMap<String, CompletableDeferred<Boolean>>()
        override suspend fun search(query: String, songs: Int, albums: Int, artists: Int): SearchResult {
            if (answers[query]?.await() == false) throw java.io.IOException("no")
            return SearchResult(albums = listOf(Album(id = query, name = "Found $query")))
        }
    }

    private fun has(t: String) = rule.onAllNodesWithText(t).fetchSemanticsNodes().isNotEmpty()
    private fun type(t: String) { rule.onNode(hasSetTextAction()).performTextReplacement(t); rule.waitForIdle() }
    private fun after(ms: Long) { rule.mainClock.advanceTimeBy(ms); rule.waitForIdle() }

    @Test fun oldResultsNeverStandForAnotherQuery() {
        val lib = Finder()
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLibrary provides lib, LocalFakeCovers provides FakeServer::cover) { SearchScreen(100.dp, null, autoFocus = false, initialQuery = "a") }
            }
        }
        after(400)
        assertTrue(has("Found a"))
        rule.mainClock.autoAdvance = false // a spinner never rests
        lib.answers["b"] = CompletableDeferred()
        type("b"); rule.mainClock.advanceTimeBy(900)
        assertFalse("a slow answer: a's results are gone", has("Found a"))
        lib.answers["b"]!!.complete(false); rule.mainClock.advanceTimeBy(300)
        assertTrue(has("Search failed"))
        lib.answers["c"] = CompletableDeferred()
        type("c"); rule.mainClock.advanceTimeBy(300)
        assertFalse("b's failure says nothing about c", has("Search failed"))
        type("a"); rule.mainClock.advanceTimeBy(100)
        assertTrue("known: at once", has("Found a"))
        lib.answers["c"]!!.complete(true); rule.mainClock.advanceTimeBy(900)
        assertTrue("a late answer to c changes nothing", has("Found a") && !has("Found c"))
    }

    @Test fun theFastScreenIsLetGoAfterTheLastLine() {
        val lines = listOf(0L, 1_000L, 2_000L).map { LyricLine(it, "line $it") }
        var at = 0L
        val timing = MutableStateFlow(PlaybackTiming(progressing = true))
        var live by mutableStateOf(true)
        fun rate() = rule.activity.window.attributes.preferredRefreshRate
        rule.mainClock.autoAdvance = false
        rule.setContent { ClearPlayTheme(reduceMotion = false) { SyncedLyrics(lines, { at }, playing = true, onSeek = {}, timing = timing, live = live) } }
        rule.mainClock.advanceTimeBy(100)
        val asked = rate()
        assertTrue("asked for while lines come: $asked", asked > 0f)
        at = 2_000; timing.value = timing.value.copy(revision = 1)
        rule.mainClock.advanceTimeBy(1_000)
        assertTrue("still during the last glide", rate() == asked)
        rule.mainClock.advanceTimeBy(1_000)
        assertTrue("let go: ${rate()}", rate() == 0f)
        at = 100; timing.value = timing.value.copy(revision = 2, jumps = 1)
        rule.mainClock.advanceTimeBy(100)
        assertTrue("a seek back asks again", rate() == asked)
        live = false; rule.mainClock.advanceTimeBy(100)
        assertTrue(rate() == 0f)
    }
}
