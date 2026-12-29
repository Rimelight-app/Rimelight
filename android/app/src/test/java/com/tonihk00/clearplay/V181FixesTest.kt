package com.tonihk00.clearplay

import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.performTextInput
import com.tonihk00.clearplay.data.api.Playlist
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** 1.8.1 (E): what 1.8.0 left on its list. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V181FixesTest : V180App(V180Server(V180Server.big(1_500).mapIndexed { i, s -> if (i % 20 == 0) s.copy(starred = "2026-11-01T00:00:00Z") else s })) {
    init { nd.playlists = List(30) { Playlist("p$it", "List %02d".format(it), songCount = 1, duration = 100, owner = "toni", changed = "2026-11-01T00:00:00Z", entry = nd.songs.take(1)) } }

    /** One frame with a whole page of rows was late; a few in each aren't, and nobody sees the difference. */
    @Test fun aTabBringsItsRowsAFewAtATime() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        val names = mapOf(
            "Artists" to nd.artists.mapTo(HashSet()) { it.name }, "Songs" to nd.songs.mapTo(HashSet()) { it.title },
            "Playlists" to nd.playlists.mapTo(HashSet()) { it.name }, "Favourites" to nd.songs.mapTo(HashSet()) { it.title },
        )
        for ((tab, rows) in names) {
            fun shown() = texts().keys.count { it in rows }
            libraryTab("Genres")
            if (!sees(tab)) { libraryTab("Playlists"); if (tab == "Playlists") libraryTab("Genres") }
            tap(tab, now = true)
            var before = 0
            var most = 0
            repeat(40) {
                ShadowLooper.idleMainLooper(); Thread.sleep(3); tellCompose(); rule.mainClock.advanceTimeByFrame()
                val now = shown()
                if (now > before) most = maxOf(most, now - before)
                before = now
            }
            settle()
            assertTrue("$tab: a full page (${shown()})", shown() >= 8)
            assertTrue("$tab: $most rows in one frame", most in 1..4)
        }
        // A tab that was left further down is there again at once, in full.
        libraryTab("Artists"); scrollTo(20)
        val there = texts().filterKeys { it in names.getValue("Artists") }
        libraryTab("Songs"); libraryTab("Artists")
        assertEquals(there, texts().filterKeys { it in names.getValue("Artists") })
    }

    @Test fun theFieldKeepsItsHeightWithTheFirstLetter() {
        signIn(); show()
        goTo("Search")
        fun height() = rule.onNode(hasSetTextAction()).fetchSemanticsNode().size.height
        val empty = height()
        rule.onNode(hasSetTextAction()).performTextInput("v"); settle()
        assertTrue("it can be cleared", seesIcon("Clear"))
        assertEquals(empty, height())
    }

    /** Going back to Settings: every line is there in the first frame and stays as it is. */
    @Test fun settingsIsWholeInItsFirstFrameOnBack() {
        signIn(); show()
        goTo("Settings"); settle(3_000)
        // (How long the server takes is measured again, and is another number then.)
        fun lines() = texts().mapKeys { it.key.replace(Regex("\\d+ ms"), "some ms") }
        val before = lines()
        assertTrue("${before.keys}", before.keys.any { "Rimelight" in it || "Version" in it } || before.size > 8)
        tap("Appearance"); await("the page") { seesIcon("Back") }; settle()
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        var frames = 0
        while (!lines().keys.containsAll(before.keys)) {
            // Until the page that goes is gone both are there; the one that comes is whole as soon as it is there at all.
            assertTrue("missing after $frames frames: ${before.keys - lines().keys}", frames++ < 3 && !sees("Server"))
            ShadowLooper.idleMainLooper(); tellCompose(); rule.mainClock.advanceTimeByFrame()
        }
        repeat(30) {
            ShadowLooper.idleMainLooper(); Thread.sleep(3); tellCompose(); rule.mainClock.advanceTimeByFrame()
            assertEquals("frame $it", emptySet<String>(), before.keys - lines().keys)
        }
        settle()
        assertEquals(before, lines())
    }
}
