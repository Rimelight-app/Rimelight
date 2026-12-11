package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.SearchRanking
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.player.Panel
import org.junit.Assert.assertEquals
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.components.LocalSheetHost
import com.tonihk00.clearplay.ui.components.SheetHost
import com.tonihk00.clearplay.ui.components.blurOnce
import com.tonihk00.clearplay.ui.library.AlbumScreen
import com.tonihk00.clearplay.ui.player.FullPlayer
import com.tonihk00.clearplay.ui.player.LyricsState
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.player.SongMenu
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.6.2 section 11: small UI fixes from the real-phone test of 1.6.1. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V162UiTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val state = PlayerState(current = FakeServer.playing, isPlaying = false, durationMs = 70_000, queue = FakeServer.songs.take(7), index = 1, repeat = Player.REPEAT_MODE_OFF)
    private val controls = object : PlayerControls { override fun position() = 39_000L }

    private fun blur() = Bitmap.createBitmap(150, 150, Bitmap.Config.ARGB_8888).also { b ->
        Canvas(b).drawRect(0f, 0f, 150f, 150f, Paint().apply { shader = LinearGradient(0f, 0f, 150f, 150f, intArrayOf(0xFF0B1424.toInt(), 0xFF17284A.toInt(), 0xFF2A3F6B.toInt()), null, Shader.TileMode.CLAMP) })
    }.let { blurOnce(it).asImageBitmap() }

    /**
     * The song menu over the open full player, layered as AppRoot does it: the page is a Haze source
     * at zIndex 0, the full player at zIndex 2, the sheet above everything (blur on).
     */
    @Test fun songMenuOverTheFullPlayerHidesThePlayButton() {
        val backdrop = blur()
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalClient provides FakeServer.client, LocalFakeCovers provides FakeServer::cover, LocalActions provides NoActions) {
                    val haze = rememberHazeState()
                    val host = remember { SheetHost() }
                    host.haze = haze
                    host.overFullPlayer = true // AppRoot: the full player is open
                    CompositionLocalProvider(LocalSheetHost provides host) {
                        Box(Modifier.fillMaxSize()) {
                            Box(Modifier.fillMaxSize().hazeSource(haze)) {
                                BackdropLayer(backdrop)
                                AlbumScreen("al2", 170.dp, null) {}
                            }
                            Box(Modifier.fillMaxSize().hazeSource(haze, zIndex = 2f)) {
                                FullPlayer(state, controls, LyricsState.None, {}, backdrop = { BackdropLayer(backdrop, dim = 0.05f) })
                            }
                            SongMenu(FakeServer.playing) {}
                            host.Overlay()
                        }
                    }
                }
            }
        }
        rule.waitUntil(10_000) { rule.onAllNodesWithText("Go to artist").fetchSemanticsNodes().isNotEmpty() }
        rule.mainClock.advanceTimeBy(1_500)
        rule.waitForIdle()
        com.github.takahirom.roborazzi.captureScreenRoboImage("build/screens/16-song-menu-over-player-blur.png")
    }

    // ---------------------------------------------------------------- Back from lyrics

    private var closed = 0

    private fun playerOnLyrics() {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalClient provides FakeServer.client, LocalFakeCovers provides FakeServer::cover, LocalActions provides NoActions) {
                    FullPlayer(state, controls, LyricsState.Ready(FakeServer.lyrics), { closed++ }, initialPanel = Panel.Lyrics, fixedPositionMs = 0)
                }
            }
        }
        rule.mainClock.advanceTimeBy(1_000)
        rule.waitForIdle()
        // The line appears three times in the song.
        assertEquals(true, rule.onAllNodesWithText("Hold the moment, let it linger", substring = true, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty())
    }

    private fun onPlayer() {
        rule.mainClock.advanceTimeBy(1_000)
        rule.waitForIdle()
        rule.onAllNodesWithText("Hold the moment, let it linger", substring = true, useUnmergedTree = true).fetchSemanticsNodes().let { assertEquals("lyrics gone", 0, it.size) }
        assertEquals("the player is still open", 0, closed)
    }

    @Test fun backFromLyricsReturnsToThePlayerThenCloses() {
        playerOnLyrics()
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        onPlayer()
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.mainClock.advanceTimeBy(1_000)
        rule.waitForIdle()
        assertEquals("Back again closes the player", 1, closed)
    }

    @Test fun backGestureFromLyricsReturnsToThePlayer() {
        playerOnLyrics()
        rule.runOnUiThread {
            val d = rule.activity.onBackPressedDispatcher
            d.dispatchOnBackStarted(BackEventCompat(10f, 900f, 0f, BackEventCompat.EDGE_LEFT))
            d.dispatchOnBackProgressed(BackEventCompat(120f, 900f, 0.5f, BackEventCompat.EDGE_LEFT))
            d.onBackPressed()
        }
        onPlayer()
        rule.runOnUiThread {
            val d = rule.activity.onBackPressedDispatcher
            d.dispatchOnBackStarted(BackEventCompat(10f, 900f, 0f, BackEventCompat.EDGE_LEFT))
            d.dispatchOnBackProgressed(BackEventCompat(120f, 900f, 0.5f, BackEventCompat.EDGE_LEFT))
            d.onBackPressed()
        }
        rule.mainClock.advanceTimeBy(1_000)
        rule.waitForIdle()
        assertEquals(1, closed)
    }

    // 1.6.6 §3: Back from the queue panel closes the queue, not the whole player (it used to close
    // the player: ui/player/FullPlayer.kt enabled its BackHandler for the lyrics panel only).
    private fun playerOnQueue() {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalClient provides FakeServer.client, LocalFakeCovers provides FakeServer::cover, LocalActions provides NoActions) {
                    FullPlayer(state, controls, LyricsState.None, { closed++ }, initialPanel = Panel.Queue)
                }
            }
        }
        rule.mainClock.advanceTimeBy(1_000)
        rule.waitForIdle()
        assertEquals("the queue panel shows", 1, rule.onAllNodesWithText("Clear", useUnmergedTree = true).fetchSemanticsNodes().size)
    }

    private fun queueClosedPlayerOpen() {
        rule.mainClock.advanceTimeBy(1_000)
        rule.waitForIdle()
        assertEquals("the queue closed", 0, rule.onAllNodesWithText("Clear", useUnmergedTree = true).fetchSemanticsNodes().size)
        assertEquals("the player is still open", 0, closed)
    }

    @Test fun backFromTheQueueClosesTheQueueThenThePlayer() {
        playerOnQueue()
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        queueClosedPlayerOpen()
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        rule.mainClock.advanceTimeBy(1_000)
        rule.waitForIdle()
        assertEquals("Back again closes the player", 1, closed)
    }

    @Test fun backGestureFromTheQueueClosesTheQueue() {
        playerOnQueue()
        rule.runOnUiThread {
            val d = rule.activity.onBackPressedDispatcher
            d.dispatchOnBackStarted(BackEventCompat(10f, 900f, 0f, BackEventCompat.EDGE_LEFT))
            d.dispatchOnBackProgressed(BackEventCompat(120f, 900f, 0.5f, BackEventCompat.EDGE_LEFT))
            d.onBackPressed()
        }
        queueClosedPlayerOpen()
        rule.runOnUiThread {
            val d = rule.activity.onBackPressedDispatcher
            d.dispatchOnBackStarted(BackEventCompat(10f, 900f, 0f, BackEventCompat.EDGE_LEFT))
            d.dispatchOnBackProgressed(BackEventCompat(120f, 900f, 0.5f, BackEventCompat.EDGE_LEFT))
            d.onBackPressed()
        }
        rule.mainClock.advanceTimeBy(1_000)
        rule.waitForIdle()
        assertEquals(1, closed)
    }

    // ---------------------------------------------------------------- search ranking

    @Test fun artistsRankByMatchThenAlbums() {
        // What the server sent for "don" on the owner's phone (by name), plus Don Toliver further down.
        val fromServer = listOf(
            Artist("1", "Don C", albumCount = 0), Artist("2", "Don Cannon", albumCount = 0), Artist("3", "Don Grolnick", albumCount = 0),
            Artist("4", "Don Jazzy", albumCount = 0), Artist("5", "Don Toliver", albumCount = 7), Artist("6", "Brandon Flowers", albumCount = 2),
            Artist("7", "Dona Ivone Lara", albumCount = 1), Artist("8", "Madonna", albumCount = 12),
        )
        val songs = listOf(Song("s1", "Way Out", artist = "Don Jazzy", artistId = "4"))
        val ranked = SearchRanking.artists("don", fromServer, songs).map { it.name }
        assertEquals("Don Toliver", ranked.first())
        assertEquals(
            listOf("Don Toliver", "Dona Ivone Lara", "Don Jazzy", "Madonna", "Brandon Flowers", "Don C", "Don Cannon", "Don Grolnick"),
            ranked,
        )
        assertEquals("exact beats more albums", "Don", SearchRanking.artists("don", fromServer + Artist("9", "Don", albumCount = 1)).first().name)
        assertEquals("accents and case don't matter", 0, SearchRanking.matchClass("don", "DÖN"))
        assertEquals(listOf("Don Toliver", "Dona Ivone Lara", "Madonna", "Brandon Flowers"), SearchRanking.ranked("don", com.tonihk00.clearplay.data.api.SearchResult(fromServer), 4).artists.map { it.name })
    }
}
