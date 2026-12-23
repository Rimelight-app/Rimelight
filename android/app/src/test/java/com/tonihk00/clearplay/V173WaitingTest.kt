package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.Genre
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.Starred
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.library.AlbumScreen
import com.tonihk00.clearplay.ui.library.AlbumsTab
import com.tonihk00.clearplay.ui.library.ArtistScreen
import com.tonihk00.clearplay.ui.library.ArtistsTab
import com.tonihk00.clearplay.ui.library.GenresTab
import com.tonihk00.clearplay.ui.library.PlaylistsTab
import com.tonihk00.clearplay.ui.library.SongsTab
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.7.3 (U4): the shapes a page shows while its first answer is on the way. */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
class V173WaitingTest(private val page: String, private val text: String) {
    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun cases() = listOf("albums" to "Album 1", "songs" to "Song 1", "artists" to "Artist 1", "playlists" to "List 1", "genres" to "Genre 1", "album" to "Song 1", "artist" to "Album 1")
            .map { arrayOf(it.first, it.second) }
    }

    @get:Rule val rule = createComposeRule()
    private val answer = CompletableDeferred<Unit>()
    private val songs = (0..11).map { Song(id = "s$it", title = "Song $it", artist = "Someone", track = it, coverArt = "al$it", duration = 200) }
    private val albums = (0..19).map { Album(id = "al$it", name = "Album $it", artist = "Someone", year = 2020, coverArt = "al${it % 4 + 1}", songCount = 12) }

    private val slow = object : MusicLibrary by OfflineLibrary(emptyList()) {
        override val hasServer = true
        override val serverAnswers = true
        override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?): List<Album> { answer.await(); return albums }
        override suspend fun songs(size: Int, offset: Int): List<Song> { answer.await(); return songs }
        override suspend fun artists(): List<Artist> { answer.await(); return (0..19).map { Artist(id = "a$it", name = "Artist $it", coverArt = "al1") } }
        override suspend fun playlists(): List<Playlist> { answer.await(); return (0..19).map { Playlist(id = "p$it", name = "List $it", coverArt = "al2") } }
        override suspend fun genres(): List<Genre> { answer.await(); return (0..19).map { Genre(value = "Genre $it") } }
        override suspend fun starred(): Starred { answer.await(); return Starred(emptyList(), emptyList(), songs) }
        override suspend fun album(id: String): Album { answer.await(); return albums[1].copy(song = songs) }
        override suspend fun artist(id: String): Artist { answer.await(); return Artist(id = "a1", name = "Someone", coverArt = "al1", album = albums) }
    }

    @Composable private fun Screen() {
        val pad = PaddingValues(start = 12.dp, end = 12.dp, top = 120.dp, bottom = 170.dp)
        when (page) {
            "albums" -> AlbumsTab(pad); "songs" -> SongsTab(pad, null); "artists" -> ArtistsTab(pad); "playlists" -> PlaylistsTab(pad); "genres" -> GenresTab(pad)
            "album" -> AlbumScreen("al1", 170.dp, null) {}
            else -> ArtistScreen("a1", 170.dp) {}
        }
    }

    private fun start() {
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLibrary provides slow, LocalActions provides NoActions, LocalFakeCovers provides FakeServer::cover) {
                    Box(Modifier.fillMaxSize()) { BackdropLayer(null); Screen() }
                }
            }
        }
        rule.mainClock.advanceTimeByFrame()
    }

    private fun step(ms: Long) { rule.mainClock.advanceTimeBy(ms); rule.waitForIdle() }
    private fun waiting() = rule.onAllNodesWithTag("waiting").fetchSemanticsNodes()
    private fun has(t: String) = rule.onAllNodesWithText(t).fetchSemanticsNodes().isNotEmpty()
    private fun shot() = rule.onRoot().captureToImage().asAndroidBitmap().let { b -> IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) } to b.width }

    /** Where in the picture something covers the page's background: the first and last row and column of the biggest block at [x]. */
    private fun top(p: Pair<IntArray, Int>, xDp: Int, from: Int): Int {
        val (px, w) = p; val x = xDp * 2
        val base = px[from * w + x]
        fun far(a: Int, b: Int) = listOf(16, 8, 0).maxOf { kotlin.math.abs((a shr it and 255) - (b shr it and 255)) } > 6
        return (from until px.size / w).firstOrNull { far(px[it * w + x], px[(it - 1).coerceAtLeast(from) * w + x]) || far(px[it * w + x], base) } ?: -1
    }

    @Test fun aQuickAnswerShowsNoShapes() {
        start()
        step(100)
        assertEquals("nothing yet at 100 ms", 0, waiting().size)
        answer.complete(Unit)
        repeat(20) { step(16); assertEquals(0, waiting().size) }
        assertTrue(has(text))
    }

    @Test fun aSlowOneShowsStillShapesInTheirPlacesUntilItComes() {
        start()
        step(200)
        assertEquals("one thing for TalkBack", 1, waiting().size)
        assertEquals("nothing inside it", 0, waiting().single().children.size)
        val shapes = shot()
        rule.onRoot().captureRoboImage("build/screens/v173-waiting-$page.png")
        step(1_000)
        assertArrayEquals("they stand still", shapes.first, shot().first)
        answer.complete(Unit)
        var frames = 0
        while (!has(text)) { step(16); check(frames++ < 60) }
        assertEquals("gone with the content's first frame", 0, waiting().size)
        val real = shot()
        // The first cover starts where its shape did, and so does the second row's.
        if (page != "genres") {
            val x = when (page) { "album", "artist" -> 200; "albums" -> 100; else -> 44 }
            val from = when (page) { "album", "artist" -> 40; "songs" -> 370; else -> 200 }
            assertEquals("the cover is where its shape was", top(shapes, x, from).toDouble(), top(real, x, from).toDouble(), 2.0)
        }
    }

    /** Going to another page or an answer that never came: nothing is left behind. */
    @Test fun anAnswerThatFailsTakesThemAway() {
        start()
        step(300)
        assertEquals(1, waiting().size)
        answer.completeExceptionally(java.io.IOException("timeout"))
        repeat(20) { step(16) }
        assertEquals(0, waiting().size)
    }
}
