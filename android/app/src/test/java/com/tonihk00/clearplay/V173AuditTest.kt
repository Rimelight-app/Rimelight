package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.shell.DockPreview
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.library.AlbumScreen
import com.tonihk00.clearplay.ui.library.LibraryScreen
import com.tonihk00.clearplay.ui.player.FullPlayer
import com.tonihk00.clearplay.ui.player.LyricsState
import com.tonihk00.clearplay.ui.player.Panel
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.search.SearchScreen
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * 1.7.3 (U1): every control on the main screens has a name and room for a finger, at three widths, three text sizes and
 * right to left. "Room" is what a finger really gets: the node's own area, grown towards 48 dp as Compose does, but only
 * to half way to the next control. Everything found is written to build/audit/.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class V173AuditTest(private val screen: String, private val look: String) {
    companion object {
        private val screens = listOf("albums", "songs", "favorites", "downloads", "album", "search", "player", "lyrics", "queue")
        private val looks = listOf("w320-1.0", "w360-1.3", "w411-2.0", "w360-1.0-rtl", "w780h360-1.0", "w780h360-1.3", "w780h360-2.0", "w360h600-2.0")
        /**
         * Side by side as designed, closer together than 48 dp: more room means moving what is drawn, which is the owner's
         * decision. Their height is full; the numbers are the least a finger has, so a change can't make it less.
         */
        private val known = mapOf(
            setOf("1 star", "2 stars", "3 stars", "4 stars", "5 stars") to 28.5f,
            setOf("Lyrics", "Queue", "Sleep timer") to 37.5f,   // Glass only; Liquid Glass has 48 dp
            setOf("More") to 38.5f,                              // on both lines of a list whose rows are that close
        )
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0} {1}")
        fun cases() = screens.flatMap { s -> looks.map { arrayOf(s, it) } }
    }

    @get:Rule val rule = createComposeRule()

    private val long = "Дълго българско заглавие на песен, което не се побира на един ред (Remastered Deluxe Edition)"
    private val queue = FakeServer.songs.take(7).mapIndexed { i, s -> if (i == 2) s.copy(title = long, artist = long) else s }
    private val state = PlayerState(current = FakeServer.playing, isPlaying = true, durationMs = 70_000, queue = queue, index = 1, repeat = Player.REPEAT_MODE_OFF)
    private val controls = object : PlayerControls { override fun position() = 39_000L }

    @Composable private fun Content() {
        fun tab(i: Int): @Composable () -> Unit = { LibraryScreen(170.dp, FakeServer.playing.id, initialTab = i) }
        val page: (@Composable () -> Unit)? = when (screen) {
            "albums" -> tab(0); "songs" -> tab(2); "favorites" -> tab(4); "downloads" -> tab(6)
            "album" -> { { AlbumScreen("al1", 170.dp, FakeServer.playing.id) {} } }
            "search" -> { { SearchScreen(170.dp, FakeServer.playing.id, autoFocus = false, initialQuery = "a") } }
            else -> null
        }
        if (page != null) { page(); Box(Modifier.fillMaxSize(), Alignment.BottomCenter) { DockPreview(state, if (screen == "search") 1 else 0) } }
        else FullPlayer(state, controls, LyricsState.Ready(FakeServer.lyrics), {}, initialPanel = when (screen) { "lyrics" -> Panel.Lyrics; "queue" -> Panel.Queue; else -> Panel.None })
    }

    @Test fun controlsHaveRoomAndAName() {
        val (w, font) = look.split("-")
        org.robolectric.RuntimeEnvironment.setQualifiers((if ('h' in w) w.replace("h", "dp-h") + "dp-land" else w + "dp-h800dp") + "-xhdpi")
        rule.setContent {
            val d = LocalDensity.current
            CompositionLocalProvider(
                LocalDensity provides Density(d.density, font.toFloat()),
                LocalLayoutDirection provides if (look.endsWith("rtl")) LayoutDirection.Rtl else LayoutDirection.Ltr,
                LocalClient provides FakeServer.client, LocalFakeCovers provides FakeServer::cover, LocalActions provides NoActions,
            ) { ClearPlayTheme(reduceMotion = true) { Box(Modifier.fillMaxSize()) { com.tonihk00.clearplay.ui.components.BackdropLayer(null); Content() } } }
        }
        rule.waitForIdle(); rule.mainClock.advanceTimeBy(1_500)
        repeat(20) { Thread.sleep(20); rule.waitForIdle() }
        val nodes = mutableListOf<SemanticsNode>()
        fun walk(n: SemanticsNode) { nodes += n; n.children.forEach(::walk) }
        walk(rule.onRoot().fetchSemanticsNode())
        val px = rule.density.density
        val view = rule.onRoot().fetchSemanticsNode().boundsInRoot
        fun name(n: SemanticsNode) = ((n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty()) +
            n.config.getOrNull(SemanticsProperties.Text).orEmpty().map { it.text }).joinToString(" / ")
        val taps = nodes.filter { SemanticsActions.OnClick in it.config && SemanticsProperties.Disabled !in it.config && it.boundsInRoot.width > 0 && it.boundsInRoot.height > 0 }
        val found = mutableListOf<String>()
        val small = mutableListOf<String>()
        for (n in taps) {
            val b = n.boundsInRoot
            // Cut by the page's edge or by a list's end: not its size.
            if (b.top <= view.top || b.bottom >= view.bottom || b.left <= view.left || b.right >= view.right) continue
            if (n.size.width > b.width + 1 || n.size.height > b.height + 1) continue
            fun room(from: Float, to: Float, low: Float, high: Float): Float {
                val need = ((48 * px - (to - from)) / 2).coerceAtLeast(0f)
                return to - from + minOf(need, low) + minOf(need, high)
            }
            var left = 1e9f; var right = 1e9f; var up = 1e9f; var down = 1e9f
            for (o in taps) if (o !== n) {
                val c = o.boundsInRoot
                if (c.left <= b.left && c.right >= b.right && c.top <= b.top && c.bottom >= b.bottom) continue   // the row it is in
                if (c.top < b.bottom && c.bottom > b.top) {
                    if (c.right <= b.left) left = minOf(left, (b.left - c.right) / 2)
                    if (c.left >= b.right) right = minOf(right, (c.left - b.right) / 2)
                }
                if (c.left < b.right && c.right > b.left) {
                    if (c.bottom <= b.top) up = minOf(up, (b.top - c.bottom) / 2)
                    if (c.top >= b.bottom) down = minOf(down, (c.top - b.bottom) / 2)
                }
            }
            val w = room(b.left, b.right, left, right) / px; val h = room(b.top, b.bottom, up, down) / px
            val least = known.entries.firstOrNull { name(n) in it.key }?.value ?: 41.5f
            if (w < 47.5f || h < 47.5f) small += "%.0f x %.0f (drawn %.0f x %.0f) '%s'".format(w, h, b.width / px, b.height / px, name(n))
            if (w < least || h < least) found += "SMALL %.0f x %.0f (drawn %.0f x %.0f) '%s'".format(w, h, b.width / px, b.height / px, name(n))
            fun named(m: SemanticsNode): Boolean = name(m).isNotBlank() || m.children.any(::named)
            if (!named(n)) found += "NO NAME at %.0f,%.0f dp".format(b.left / px, b.top / px)
        }
        // The tab bar's labels are whole at every text size.
        for (label in listOf("Library", "Search", "Stats", "Settings")) for (n in nodes) {
            if (n.config.getOrNull(SemanticsProperties.Text)?.singleOrNull()?.text != label || n.boundsInRoot.top < view.bottom - 90 * px) continue
            val layout = mutableListOf<androidx.compose.ui.text.TextLayoutResult>()
            n.config.getOrNull(SemanticsActions.GetTextLayoutResult)?.action?.invoke(layout)
            if (layout.any { it.didOverflowWidth }) found += "CUT '$label'"
        }
        // What plays and seeks is on the screen, whole, whichever way the phone is held.
        if (screen in setOf("player", "lyrics", "queue")) for (what in listOf("Previous", "Pause", "Next", "Shuffle", "Repeat", "Close")) {
            val n = taps.lastOrNull { name(it) == what }
            if (n == null || n.boundsInRoot.bottom > view.bottom || n.size.height > n.boundsInRoot.height + 1) found += "OFF SCREEN '$what'"
        }
        if (screen in setOf("player", "lyrics", "queue") && nodes.none { SemanticsActions.SetProgress in it.config && it.boundsInRoot.height >= 24 * px }) found += "OFF SCREEN seek bar"
        // Playing runs left to right in every language.
        fun left(what: String) = taps.lastOrNull { name(it) == what }?.boundsInRoot?.left
        val previous = left("Previous"); val next = left("Next"); val play = left("Pause")
        if (next != null && play != null && next < play || previous != null && play != null && previous > play) found += "MIRRORED transport"
        File("build/audit").apply { mkdirs() }.resolve("$screen-$look.txt").writeText("${taps.size} controls\n" + (found + small).joinToString("\n"))
        rule.onRoot().captureRoboImage("build/audit/$screen-$look.png")
        assertEquals("$screen $look", emptyList<String>(), found)
    }
}
