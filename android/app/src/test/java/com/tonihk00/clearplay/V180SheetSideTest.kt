package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsCompat.Type
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.ui.components.LocalSheetHost
import com.tonihk00.clearplay.ui.components.SheetHost
import com.tonihk00.clearplay.ui.library.AddToPlaylistSheet
import com.tonihk00.clearplay.ui.library.NameSheet
import com.tonihk00.clearplay.ui.library.PlaylistAsk
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.player.SleepSheet
import com.tonihk00.clearplay.ui.player.SongMenu
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.8.0 (G): the sheets with the phone on its side: below the clock, clear of the camera and the buttons, and with the keyboard open. */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w800dp-h360dp-land-xhdpi")
class V180SheetSideTest(private val mode: LiquidMode) {
    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0}") fun modes() = listOf(LiquidMode.Off, LiquidMode.Frosted)
        const val TOP = 24; const val LEFT = 40; const val RIGHT = 48
    }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val d get() = rule.density.density

    private fun show(keyboard: Int = 0, sheet: @Composable () -> Unit) {
        rule.setContent {
            ClearPlayTheme {
                val host = androidx.compose.runtime.remember { SheetHost() }
                CompositionLocalProvider(LocalLiquidMode provides mode, LocalSheetHost provides host) {
                    Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Color.Black)); sheet(); host.Overlay()
                }
            }
        }
        rule.waitForIdle()
        fun px(dp: Int) = (dp * d).toInt()
        val insets = WindowInsetsCompat.Builder().setInsets(Type.statusBars(), Insets.of(0, px(TOP), 0, 0)).setInsets(Type.navigationBars(), Insets.of(0, 0, px(RIGHT), 0))
            .setInsets(Type.displayCutout(), Insets.of(px(LEFT), 0, 0, 0)).setInsets(Type.ime(), Insets.of(0, 0, 0, px(keyboard))).setVisible(Type.ime(), keyboard > 0).build()
        rule.runOnUiThread { ViewCompat.dispatchApplyWindowInsets(rule.activity.window.decorView, insets) }
        rule.waitForIdle()
    }

    /** What is in the sheet, by its name: where it is (dp). */
    private fun places(): Map<String, Rect> {
        val out = linkedMapOf<String, Rect>()
        fun walk(n: SemanticsNode) {
            val name = n.config.getOrNull(SemanticsProperties.ContentDescription)?.joinToString() ?: n.config.getOrNull(SemanticsProperties.Text)?.joinToString { it.text }
            val b = n.boundsInRoot
            if ((name != null || SemanticsActions.OnClick in n.config) && b.width > 0 && b.height > 0) out[name ?: "without a name"] = Rect(b.left / d, b.top / d, b.right / d, b.bottom / d)
            n.children.forEach(::walk)
        }
        walk(rule.onNode(hasTestTag("sheet")).fetchSemanticsNode()); return out
    }

    private fun clear(what: String) {
        val sheet = rule.onNode(hasTestTag("sheet")).fetchSemanticsNode().boundsInRoot
        assertTrue("$what: the sheet stays below the clock: ${sheet.top / d}", sheet.top / d >= TOP - .5f)
        assertTrue("$what: it has something in it", places().size > 1)
        assertEquals("$what: under the camera or the buttons", emptyMap<String, Rect>(), places().filterValues { it.left < LEFT || it.right > 800 - RIGHT + .5f })
    }

    private val song = FakeServer.playing
    private fun lists(n: Int) = List(n) { Playlist("$it", "List $it", songCount = 3) }

    @Test fun theSongMenu() { show { SongMenu(song) {} }; clear("song menu") }
    @Test fun addToPlaylist() { show { AddToPlaylistSheet(PlaylistAsk.Add(listOf(song), lists(12)), {}, {}) {} }; clear("add") }

    @Test fun theSleepTimer() {
        show { SleepSheet(com.tonihk00.clearplay.player.PlayerConnection.Sleep(System.currentTimeMillis() + 60_000, false), { _, _ -> }, {}) }
        clear("sleep timer")
        rule.onNode(hasText("Turn off")).performScrollTo(); rule.waitForIdle()
        assertTrue("the last row can be reached: ${places()["Turn off"]}", places()["Turn off"]!!.let { it.bottom <= 360 && it.height > 40 })
    }

    /** Many settings to restore: the list gives way, not the buttons. */
    @Test fun theRestoreQuestion() {
        val changes = List(14) { com.tonihk00.clearplay.data.SettingsBackup.Change("k$it", "Setting $it", "old", "new") }
        show { com.tonihk00.clearplay.ui.settings.RestorePreviewSheet(com.tonihk00.clearplay.data.SettingsBackup.Restore(com.tonihk00.clearplay.data.Settings(), null, changes, 1, "Rimelight", "1.7.3", "2026-12-20"), {}, {}) }
        clear("restore")
        for (x in listOf("Cancel", "Restore")) assertTrue("$x is whole: ${places()[x]}", places()[x]!!.let { it.bottom <= 360 - 10 && it.height > 30 })
        rule.onNode(hasText("Setting 13: old → new")).performScrollTo(); rule.waitForIdle()
        assertTrue("the last setting can be reached", places()["Setting 13: old → new"]!!.height > 15)
    }

    @Test fun theAppIcon() {
        show { com.tonihk00.clearplay.ui.settings.AppIconSheet(com.tonihk00.clearplay.icon.IconPresets.ALL.first(), {}, {}) }; clear("app icon")
        rule.onNode(hasText("Change")).performScrollTo(); rule.waitForIdle()
        assertTrue("${places()["Change"]}", places()["Change"]!!.let { it.bottom <= 360 - 10 && it.height > 30 })
    }

    /** Between the clock and the keyboard there are about 130 dp. */
    @Test fun aNewName() {
        show(keyboard = 206) { NameSheet("New playlist", "", null, {}, { true }) {} }
        clear("name")
        fun whole(when_: String) {
            val p = places()
            for (x in listOf("New playlist", "Playlist name", "Cancel", "Save")) {
                val at = p[x] ?: error("$when_: $x isn't there: $p")
                assertTrue("$when_: $x can be seen: $at", at.top >= TOP && at.bottom <= 360 - 206 + .5f)
            }
            for (x in listOf("Cancel", "Save")) assertTrue("$when_: $x is whole: ${p[x]}", p[x]!!.height >= 47.5f)
        }
        whole("empty")
        rule.onNode(hasSetTextAction()).performTextInput("Road trip"); rule.waitForIdle()
        whole("typed")
    }

    @Test @Config(qualifiers = "w360dp-h800dp-port-xhdpi") fun uprightTheAnswersStandBelowTheField() {
        show { NameSheet("New playlist", "", null, {}, { true }) {} }
        val p = places(); assertTrue("$p", p["Save"]!!.top > p["Playlist name"]!!.bottom)
    }
}
