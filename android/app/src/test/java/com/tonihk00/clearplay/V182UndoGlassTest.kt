package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.media3.common.MediaItem
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.UiActions
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidBlur
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.player.FullPlayer
import com.tonihk00.clearplay.ui.player.LyricsState
import com.tonihk00.clearplay.ui.player.Panel
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.player.QueueGlass
import com.tonihk00.clearplay.ui.player.QueueList
import com.tonihk00.clearplay.ui.player.UndoPill
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.hazeSource
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.8.2: "Removed … Undo" is made of the theme's glass, over the queue it lies on; it was a solid grey one in both themes. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V182UndoGlassTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val songs = (0 until 41).map { i -> Song("q$i", "Track %03d".format(i), artist = "Artist $i", duration = 180) }
    private val removed = mutableStateOf<String?>(null)
    private var moves = 0

    private fun show(mode: LiquidMode, glass: QueueGlass?) {
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalActions provides object : UiActions {}, LocalLiquidMode provides mode) {
                    Box(Modifier.size(400.dp, 640.dp).testTag("box")) {
                        val cover = @Composable { Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Color(0xFFE0479E), Color(0xFF3E7CB1))))) }
                        glass?.Backdrop(content = cover) ?: cover()
                        QueueList(PlayerState(current = songs[20], queue = songs, index = 20, isPlaying = true), object : PlayerControls {}, glass = glass)
                        UndoPill(removed.value, { it }, {}, {}, Modifier.align(Alignment.BottomCenter).padding(8.dp), over = glass)
                    }
                }
            }
        }
        frames(60)
    }
    private fun say(what: String?) = rule.runOnUiThread { removed.value = what; Snapshot.sendApplyNotifications() }
    private fun frames(n: Int) = repeat(n) { rule.mainClock.advanceTimeByFrame() }

    /** The pill's own colour, right of its text: red, green, blue. */
    private fun colour(): List<Int> {
        val at = rule.onNodeWithText("Removed Jesus Walks").fetchSemanticsNode().boundsInRoot
        val c = rule.onNodeWithTag("box").captureToImage().asAndroidBitmap().getPixel((at.right + 5 * rule.density.density).toInt(), at.center.y.toInt())
        return listOf((c shr 16) and 255, (c shr 8) and 255, c and 255)
    }
    private fun spread(c: List<Int>) = c.max() - c.min()

    private fun glassIn(mode: LiquidMode, name: String) {
        val glass = QueueGlass(HazeState())
        show(mode, glass)
        assertFalse("nothing lies over the queue: no Haze work", glass.liesOver)
        say("Jesus Walks"); frames(40)
        assertTrue("the queue is what the pill blurs", glass.liesOver)
        rule.onNodeWithTag("box").captureRoboImage("build/screens/v182-undo-$name.png")
        val c = colour()
        assertTrue("$name: the cover's colours come through: $c", spread(c) >= 20)
        assertTrue("$name: dark enough for white text: $c", c.max() <= 150)
        say(null); frames(60)
        assertFalse("gone: no Haze work", glass.liesOver)
    }

    @Test fun frostedInGlass() = glassIn(LiquidMode.Off, "glass")
    @Test fun liquidInLiquidGlass() = glassIn(LiquidMode.Full, "liquid")

    /**
     * The player itself, whose backdrop the header's glass blurs too in Liquid Glass. That second source on the same
     * box, added while the first was in use, ended in a layer that drew itself: SIGSEGV in the render thread.
     */
    private fun player(mode: LiquidMode, act: (drawn: (Int) -> Unit, gone: (Song?) -> Unit) -> Unit) {
        // Drawn by the hardware renderer, as on a phone: only that walks the tree of layers.
        System.setProperty("robolectric.pixelCopyRenderMode", "hardware")
        try {
            val queue = mutableStateOf(songs)
            val removed = MutableStateFlow<PlayerConnection.Removed?>(null)
            val controls = object : PlayerControls {
                override val removed get() = removed
                override fun move(from: Int, to: Int) { moves++; queue.value = queue.value.toMutableList().apply { add(to, removeAt(from)) } }
            }
            rule.mainClock.autoAdvance = false
            rule.setContent {
                ClearPlayTheme(reduceMotion = false) {
                    CompositionLocalProvider(LocalActions provides object : UiActions {}, LocalLiquidMode provides mode, LocalLiquidBlur provides (mode != LiquidMode.Off)) {
                        Box(Modifier.fillMaxSize().testTag("box")) {
                            FullPlayer(
                                PlayerState(current = songs[20], queue = queue.value, index = 20, isPlaying = false, durationMs = 180_000), controls,
                                LyricsState.None, {}, initialPanel = Panel.Queue, liveBlur = true,
                                backdrop = { Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(Color(0xFFE0479E), Color(0xFF3E7CB1))))) },
                            )
                        }
                    }
                }
            }
            // (Each picture is ~12 MB outside the heap: hundreds of them, not let go, took the whole machine's memory.)
            fun drawn(n: Int) = repeat(n) { rule.mainClock.advanceTimeByFrame(); rule.onNodeWithTag("box").captureToImage().asAndroidBitmap().recycle() }
            frames(60); drawn(2)
            act(::drawn) { song ->
                rule.runOnUiThread {
                    queue.value = if (song == null) songs else songs - song
                    removed.value = song?.let { PlayerConnection.Removed(it.title, MediaItem.EMPTY, songs.indexOf(it), before = null, after = null, size = 40, last = null, server = "", song = it) }
                    Snapshot.sendApplyNotifications()
                }
            }
        } finally { System.clearProperty("robolectric.pixelCopyRenderMode") }
    }

    private fun songsGoInThePlayer(mode: LiquidMode) = player(mode) { drawn, gone ->
        repeat(2) {
            gone(songs[24]); drawn(25)
            rule.onNodeWithText("Removed ${songs[24].title}").assertExists()
            gone(null); drawn(25)
        }
    }

    /** A row is held and dropped, also while Undo lies over the list. */
    private fun aRowIsHeld(mode: LiquidMode, undo: Boolean) = player(mode) { drawn, gone ->
        if (undo) { gone(songs[24]); drawn(20) }
        repeat(2) {
            val at = rule.onNodeWithText(songs[22].title).fetchSemanticsNode().boundsInRoot.center
            val box = rule.onNodeWithTag("box")
            box.performTouchInput { down(at) }
            drawn(45)
            repeat(20) { i -> box.performTouchInput { moveTo(Offset(at.x, at.y + 90.dp.toPx() * (i + 1) / 20)) }; drawn(1) }
            box.performTouchInput { up() }
            drawn(40)
            assertEquals("held, moved and dropped", it + 1, moves)
        }
        if (undo) { gone(null); drawn(25) }
    }

    @Test fun songsGoInThePlayerInGlass() = songsGoInThePlayer(LiquidMode.Off)
    @Test fun songsGoInThePlayerInLiquidGlass() = songsGoInThePlayer(LiquidMode.Full)
    @Test fun aRowIsHeldInGlass() = aRowIsHeld(LiquidMode.Off, undo = false)
    @Test fun aRowIsHeldInLiquidGlass() = aRowIsHeld(LiquidMode.Full, undo = false)
    @Test fun aRowIsHeldUnderUndoInGlass() = aRowIsHeld(LiquidMode.Off, undo = true)
    @Test fun aRowIsHeldUnderUndoInLiquidGlass() = aRowIsHeld(LiquidMode.Full, undo = true)

    /** Without the blur nothing hides the rows under it: solid, in both themes. */
    @Test fun solidWithoutTheBlur() {
        show(LiquidMode.Off, null)
        say("Jesus Walks"); frames(40)
        val c = colour()
        rule.onNodeWithTag("box").captureRoboImage("build/screens/v182-undo-solid.png")
        assertTrue("dark, and nothing of the page: $c", spread(c) <= 12 && c.max() <= 70)
    }
}
