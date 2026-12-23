package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.unit.dp
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.DownloadError
import com.tonihk00.clearplay.data.PendingDownloads
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.SubsonicException
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.shell.DockPreview
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.LocalDownloadedSongs
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.LocalLogInAgain
import com.tonihk00.clearplay.ui.LocalLoginRefused
import com.tonihk00.clearplay.ui.LocalOnline
import com.tonihk00.clearplay.ui.LocalPendingDownloads
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.PendingWork
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.library.LibraryScreen
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.player.FullPlayer
import com.tonihk00.clearplay.ui.player.LyricsState
import com.tonihk00.clearplay.ui.player.Panel
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.7.3 (U8): a picture of each new state, in both themes, for review; and that each says what it is there to say. */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
class V173ShotsTest(private val state: String, private val says: String, private val theme: String) {
    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0} {2}")
        fun cases() = listOf(
            "undo" to "Undo", "failed-downloads" to "Not enough space on this phone", "failed-with-albums" to "Couldn't download 2 songs",
            "login-refused" to "Log in again", "page-failed" to "Retry", "more-failed" to "Couldn't load more", "player-on-its-side" to "Afterglow",
        ).flatMap { (s, t) -> listOf("glass", "liquid").map { arrayOf(s, t, it) } }
    }

    @get:Rule val rule = createComposeRule()
    private val songs = FakeServer.songs
    private val playing = PlayerState(current = FakeServer.playing, isPlaying = false, durationMs = 70_000, queue = songs.take(7), index = 1, repeat = Player.REPEAT_MODE_OFF)
    private val gone = PlayerConnection.Removed(songs[3].title, MediaItem.EMPTY, 3, songs[2].id, songs[4].id, 7, songs[6].id, "")
    private val controls = object : PlayerControls {
        override fun position() = 39_000L
        override val removed = MutableStateFlow(if (state == "undo") gone else null)
    }

    /** The first page comes ([first]) or doesn't, the second never does. */
    private fun library(first: Boolean) = object : MusicLibrary by OfflineLibrary(emptyList()) {
        override val hasServer = true
        override val serverAnswers = true
        override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?): List<Album> =
            if (first && offset == 0) List(size) { Album(id = "al$it", name = "Album $it", artist = "Someone", year = 2020, coverArt = "al${it % 4 + 1}", songCount = 12) }
            else throw SubsonicException(0, "no")
    }

    @Composable private fun Tab(i: Int) {
        LibraryScreen(170.dp, FakeServer.playing.id, initialTab = i)
        Box(Modifier.fillMaxSize(), Alignment.BottomCenter) { DockPreview(playing, 0) }
    }

    private val failed = listOf(songs[0] to DownloadError.NoSpace, songs[1] to DownloadError.NoSpace)

    @Composable private fun Content() = when (state) {
        "undo" -> FullPlayer(playing, controls, LyricsState.Ready(FakeServer.lyrics), {}, initialPanel = Panel.Queue)
        "player-on-its-side" -> FullPlayer(playing, controls, LyricsState.Ready(FakeServer.lyrics), {})
        "failed-downloads" -> CompositionLocalProvider(LocalPendingDownloads provides PendingWork(PendingDownloads(listOf(songs[2]), failed)) {}) { Tab(6) }
        "failed-with-albums" -> CompositionLocalProvider(LocalDownloadedSongs provides songs, LocalPendingDownloads provides PendingWork(PendingDownloads(failed = failed)) {}) { Tab(6) }
        "login-refused" -> CompositionLocalProvider(LocalOnline provides false, LocalLoginRefused provides true, LocalLogInAgain provides {}) { Tab(0) }
        "page-failed" -> CompositionLocalProvider(LocalLibrary provides library(first = false)) { Tab(0) }
        else -> CompositionLocalProvider(LocalLibrary provides library(first = true)) { Tab(0) }
    }

    @Test fun itSaysSo() {
        if (state == "player-on-its-side") org.robolectric.RuntimeEnvironment.setQualifiers("w880dp-h400dp-land-xhdpi")
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(
                    LocalLiquidMode provides if (theme == "liquid") LiquidMode.Frosted else LiquidMode.Off,
                    LocalClient provides FakeServer.client, LocalFakeCovers provides FakeServer::cover, LocalActions provides NoActions,
                ) { Box(Modifier.fillMaxSize()) { BackdropLayer(null); Content() } }
            }
        }
        repeat(20) { Thread.sleep(10); rule.waitForIdle() }
        if (state == "more-failed") repeat(12) {
            rule.onRoot().performFling()
            repeat(5) { Thread.sleep(10); rule.waitForIdle() }
        }
        rule.onRoot().captureRoboImage("build/screens/v173-$state-$theme.png")
        assertTrue(says, rule.onAllNodesWithText(says, substring = true).fetchSemanticsNodes().isNotEmpty())
    }

    private fun androidx.compose.ui.test.SemanticsNodeInteraction.performFling() =
        performTouchInput { swipe(center.copy(y = bottom * .7f), center.copy(y = bottom * .25f), 60) }
}
