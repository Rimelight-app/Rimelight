package com.tonihk00.clearplay

import androidx.compose.foundation.background
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.media3.exoplayer.offline.Download
import com.tonihk00.clearplay.data.DownloadState
import com.tonihk00.clearplay.data.Playable
import com.tonihk00.clearplay.data.PlaybackSource
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.LocalPlayable
import com.tonihk00.clearplay.ui.components.NOT_DOWNLOADED
import com.tonihk00.clearplay.ui.components.SongRow
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.8.0 (D5): without the server, what doesn't play is grey and says so; everything else goes on working. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V180OfflineTest : V180App() {
    private val GREY = SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "not available offline")

    /** The titles on screen, and whether each is grey. */
    private fun grey(vararg titles: String): Map<String, Boolean> = titles.associateWith { t ->
        val rows = rule.onAllNodes(hasText(t) and hasClickAction()).fetchSemanticsNodes()
        assertTrue("$t is on screen", rows.isNotEmpty())
        rows.any { GREY.matches(it) }
    }

    private fun button(name: String): SemanticsNodeInteraction = rule.onAllNodes(hasContentDescription(name) or hasText(name) and hasClickAction()).onLast()

    private fun download(vararg ids: String) =
        downloads(ids.associateWith { DownloadState(Download.STATE_COMPLETED, 100f) }, nd.songs.filter { it.id in ids })

    private fun source(s: PlaybackSource) { run { app.settings.update { it.copy(playbackSource = s) } }; settle() }

    /** "s1" of Neon Tides is downloaded, its other song and the other albums aren't. */
    @Test fun whatIsGreyForEveryPlaybackSource() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        download("s1")
        for (s in PlaybackSource.entries) {
            source(s)
            libraryTab("Albums")
            assertEquals("$s, the server answers", mapOf("Neon Tides" to false, "Paper Moons" to false), grey("Neon Tides", "Paper Moons"))
            val before = places()
            connection(false)
            val plays = s != PlaybackSource.Server
            assertEquals("$s, offline: albums", mapOf("Neon Tides" to !plays, "Paper Moons" to true), grey("Neon Tides", "Paper Moons"))
            assertEquals("the same layout", before, places())
            if (plays) button("Shuffle library").assertIsEnabled() else button("Shuffle library").assertIsNotEnabled()

            libraryTab("Songs")
            assertEquals("$s, offline: songs", mapOf("Opening" to !plays, "Afterglow" to true, "Kites" to true), grey("Opening", "Afterglow", "Kites"))

            libraryTab("Albums"); tap("Neon Tides")
            assertEquals("$s, offline: an album", mapOf("Opening" to !plays, "Afterglow" to true), grey("Opening", "Afterglow"))
            for (b in listOf("Play", "Shuffle", "Play next", "Add to queue")) if (plays) button(b).assertIsEnabled() else button(b).assertIsNotEnabled()
            button("Download").assertIsNotEnabled()
            tapIcon("Back")
            tap("Paper Moons") // grey albums still open
            await("its songs") { sees("Weathervane") }
            for (b in listOf("Play", "Shuffle", "Play next", "Add to queue", "Download")) button(b).assertIsNotEnabled()
            tapIcon("Back")
            connection(true)
            assertEquals("$s, back online", mapOf("Neon Tides" to false, "Paper Moons" to false), grey("Neon Tides", "Paper Moons"))
        }
    }

    @Test fun aGreySongSaysWhyAndItsMenuKeepsWhatWorks() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        download("s1")
        connection(false)
        libraryTab("Songs")
        tap("Afterglow")
        assertTrue("said on tap", sees(NOT_DOWNLOADED))
        assertEquals("nothing was played", null, app.player.state.value.current)

        rule.runOnUiThread { menuOf("Afterglow") }
        await("the menu") { sees("Go to album") }
        settle()
        for (row in listOf("Play next", "Add to queue", "Download")) rule.onNode(named(row) and hasClickAction()).assertIsNotEnabled()
        assertFalse("no Start radio", sees("Start radio"))
        for (row in listOf("Add to favourites", "Go to album", "Go to artist")) rule.onNode(named(row) and hasClickAction()).assertIsEnabled()
        tapIcon("Add to favourites")
        await("liked at once") { seesIcon("Remove from favourites") }
        assertEquals("waits for the server", 1, app.edits.size)
        tap("Go to album")
        await("the album") { sees("Neon Tides") && sees("2 songs") }
    }

    @Test fun aDownloadedSongsMenuWorksOffline() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        download("s1")
        connection(false)
        libraryTab("Songs")
        rule.runOnUiThread { menuOf("Opening") }
        await("the menu") { sees("Go to album") }
        settle()
        for (row in listOf("Play next", "Add to queue", "Remove download", "Go to album")) rule.onNode(named(row) and hasClickAction()).assertIsEnabled()
    }

    /** A row or a button of the menu; a button with a short label carries its whole name for TalkBack. */
    private fun named(what: String) = hasText(what) or androidx.compose.ui.test.hasContentDescription(what)

    private fun menuOf(title: String) {
        val row = rule.onAllNodes(hasText(title) and hasClickAction()).fetchSemanticsNodes().first()
        row.config[SemanticsActions.OnLongClick].action!!()
    }

    @Test fun phoneMusicIsItsOwnGroupInDownloadsAndOfflineSearch() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        val mine = Song(id = "local:9", title = "Voice memo", artist = "Me", album = "Recordings", albumId = "local-album:3")
        phoneMusic(listOf(mine))
        download("s1")
        libraryTab("Albums")
        assertFalse("not mixed into the library", sees("Recordings"))
        libraryTab("Downloads")
        assertTrue("${texts().keys}", sees("ON THIS PHONE") && sees("Recordings") && sees("Neon Tides"))
        assertEquals("downloads first", true, top("Neon Tides") < top("ON THIS PHONE") && top("ON THIS PHONE") < top("Recordings"))

        goTo("Search")
        val field = rule.onNode(hasSetTextAction())
        field.performTextInput("memo")
        await("an answer") { sees("Nothing found") }
        connection(false)
        await("found on the phone") { sees("ON THIS PHONE") && sees("Voice memo") }
        assertEquals("it plays", mapOf("Voice memo" to false), grey("Voice memo"))
        run { app.settings.update { it.copy(phoneMusic = false) } }
        await("not when phone music is off") { !sees("Voice memo") }
    }

    private fun top(text: String) = rule.onAllNodes(hasText(text), useUnmergedTree = true).fetchSemanticsNodes().minOf { it.boundsInRoot.top }

    /** A download's title and tags are the library's own as long as it has the song, else as they were saved. */
    @Test fun downloadsShowTheLibrarysTags() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        val old = nd.songs.first { it.id == "s1" }.copy(album = "Neon Tides (old name)")
        val gone = V180Server.song("gone", "Not on the server any more", "Lost Album", "Nobody")
        downloads(listOf(old, gone).associate { it.id to DownloadState(Download.STATE_COMPLETED, 100f) }, listOf(old, gone))
        libraryTab("Downloads")
        await("both") { sees("Neon Tides") && sees("Lost Album") }
        assertFalse(sees("Neon Tides (old name)"))
    }
}

/** The grey itself: 40 %, 150 ms, none with Remove animations. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h200dp-xhdpi")
class V180GreyTest {
    @get:Rule val rule = createComposeRule()
    private val playable = mutableStateOf(Playable())
    private val song = Song(id = "s1", title = "IIIIIIIIIIIIIIIIII", artist = "x")

    @androidx.compose.runtime.Composable private fun Row() = CompositionLocalProvider(LocalPlayable provides playable) {
        androidx.compose.foundation.layout.Box(androidx.compose.ui.Modifier.background(androidx.compose.ui.graphics.Color.Black)) { SongRow(song, {}, {}) }
    }

    private fun show(reduce: Boolean) {
        rule.mainClock.autoAdvance = false
        rule.setContent { ClearPlayTheme(reduceMotion = reduce) { Row() } }
        rule.mainClock.advanceTimeBy(600)
    }

    /** The brightest point of the title. */
    private fun bright(): Int {
        val b = rule.onNodeWithText(song.title, useUnmergedTree = true).captureToImage().asAndroidBitmap()
        val px = IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) }
        return px.maxOf { (it ushr 24) * ((it shr 8) and 255) / 255 }
    }

    private fun set(now: Playable) {
        rule.runOnUiThread { playable.value = now; androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications() }
    }
    private fun offline() = set(Playable(false))

    @Test fun itFadesIn150Ms() {
        show(reduce = false)
        val full = bright()
        offline()
        repeat(3) { rule.mainClock.advanceTimeByFrame() }
        val soon = bright()
        assertTrue("fading: $full, $soon", soon in (full * 45 / 100)..full)
        rule.mainClock.advanceTimeBy(150)
        assertEquals("40 %", full * 0.4, bright().toDouble(), 6.0)
        set(Playable())
        rule.mainClock.advanceTimeBy(220)
        assertEquals("and back", full, bright())
    }

    @Test fun withRemoveAnimationsItIsGreyAtOnce() {
        show(reduce = true)
        val full = bright()
        offline()
        rule.mainClock.advanceTimeByFrame(); rule.mainClock.advanceTimeByFrame()
        assertEquals("40 %", full * 0.4, bright().toDouble(), 6.0)
    }

    @Test fun aRowThatComesOnScreenOfflineIsGreyAtOnce() {
        offline()
        rule.mainClock.autoAdvance = false
        rule.setContent { ClearPlayTheme(reduceMotion = false) { Row() } }
        rule.mainClock.advanceTimeByFrame()
        val first = bright()
        assertTrue("grey in its first frame: $first", first < 120)
        rule.mainClock.advanceTimeBy(400)
        assertEquals(first, bright())
    }
}
