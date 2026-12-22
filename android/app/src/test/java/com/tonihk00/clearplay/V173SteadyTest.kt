package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player
import com.tonihk00.clearplay.player.AudioPath
import com.tonihk00.clearplay.player.OutputPath
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.player.FullPlayer
import com.tonihk00.clearplay.ui.player.LyricsState
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.7.3 U2: whatever is known of a song, the full player's cover, seek bar and buttons stay in their place. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
class V173SteadyTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    @After fun tearDown() = AudioPath.set(OutputPath())

    @Test fun nothingMovesFromSongToSong() {
        val full = FakeServer.playing.copy(bitDepth = 24, samplingRate = 96_000, bitRate = 2304, suffix = "flac", starred = "2026-01-01T00:00:00Z", userRating = 4)
        val songs = linkedMapOf(
            "Hi-Res" to full,
            "CD quality" to full.copy(bitDepth = 16, samplingRate = 44_100, bitRate = 900),
            "nothing known" to full.copy(bitDepth = null, samplingRate = null, bitRate = null, suffix = null),
            "no artist or album" to full.copy(artist = null, album = null, albumId = null),
            "a very long title" to full.copy(title = "Една много дълга песен с още по-дълго заглавие, което не се събира на реда ".repeat(3), artist = "Изпълнител ".repeat(12)),
            "on the phone" to full.copy(id = "local:7", starred = null, userRating = 0),
        )
        var song by mutableStateOf(full)
        var font by mutableStateOf(1f)
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                val density = LocalDensity.current
                CompositionLocalProvider(LocalClient provides FakeServer.client, LocalFakeCovers provides FakeServer::cover, LocalActions provides NoActions, LocalDensity provides Density(density.density, font)) {
                    FullPlayer(
                        PlayerState(current = song, isPlaying = false, durationMs = 70_000, queue = listOf(song), index = 0, repeat = Player.REPEAT_MODE_OFF),
                        object : PlayerControls { override fun position() = 9_000L }, LyricsState.None, {},
                    )
                }
            }
        }
        fun places() = listOf("Previous", "Play", "Next", "Repeat", "Close").map { rule.onAllNodesWithContentDescription(it).onFirst().getBoundsInRoot() }
        for (f in listOf(1f, 1.3f, 2f)) {
            rule.runOnIdle { font = f; song = full; AudioPath.set(OutputPath()) }
            val at = places()
            assertTrue("the buttons are on the screen", at[1].bottom <= 880.dp)
            for ((name, s) in songs) for (path in listOf(OutputPath(), OutputPath(OutputPath.Kind.Mixer, sampleRate = 48_000, inputRate = 96_000), OutputPath(OutputPath.Kind.Bluetooth))) {
                rule.runOnIdle { song = s; AudioPath.set(path) }
                assertEquals("text size $f, $name, ${path.kind}", at, places())
            }
        }
    }
}
