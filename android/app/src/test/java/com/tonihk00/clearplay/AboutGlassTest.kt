package com.tonihk00.clearplay

import android.content.ClipboardManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureScreenRoboImage
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.LocalPageBackdrop
import com.tonihk00.clearplay.ui.components.LocalSheetHost
import com.tonihk00.clearplay.ui.components.SheetHost
import com.tonihk00.clearplay.ui.components.blurOnce
import com.tonihk00.clearplay.ui.settings.GITHUB_URL
import com.tonihk00.clearplay.ui.settings.SettingsActions
import com.tonihk00.clearplay.ui.settings.SettingsScreen
import com.tonihk00.clearplay.ui.settings.SettingsUi
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * §4 (1.6.4): the About window is an overlay in the app's window with the Settings cards' glass.
 * Screenshots (build/screens/15-*): About over Settings, and Settings alone in the same state, for a
 * dark, a bright and a busy cover, Live glass blur on and off. UI: scrim, X, Back (key and
 * gesture) close it; TalkBack sees a dialog and focus moves into it; GitHub and Copy debug info work.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class AboutGlassTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private fun cover(paint: (Canvas) -> Unit): ImageBitmap {
        val src = Bitmap.createBitmap(150, 150, Bitmap.Config.ARGB_8888)
        paint(Canvas(src))
        return blurOnce(src).asImageBitmap()
    }

    private fun gradient(vararg colors: Int) = cover { c ->
        c.drawRect(0f, 0f, 150f, 150f, Paint().apply { shader = LinearGradient(0f, 0f, 150f, 150f, colors, null, Shader.TileMode.CLAMP) })
    }

    private val dark get() = gradient(0xFF0B1424.toInt(), 0xFF17284A.toInt(), 0xFF2A3F6B.toInt())
    private val bright get() = gradient(0xFFFFFFFF.toInt(), 0xFFF6F5EF.toInt(), 0xFFFFFDF6.toInt())
    /** Busy: hard stripes of saturated colours (a collage-like cover). */
    private val busy get() = cover { c ->
        val cols = intArrayOf(0xFFFFD400.toInt(), 0xFF00A2FF.toInt(), 0xFFFF2D55.toInt(), 0xFFFFFFFF.toInt(), 0xFF1DB954.toInt(), 0xFF000000.toInt())
        for (i in 0 until 15) c.drawRect(i * 10f, 0f, i * 10f + 10f, 150f, Paint().apply { color = cols[i % cols.size] })
        for (j in 0 until 5) c.drawRect(0f, j * 30f, 150f, j * 30f + 8f, Paint().apply { color = cols[(j + 2) % cols.size] })
    }

    private val ui = SettingsUi(
        servers = listOf(com.tonihk00.clearplay.data.api.ServerConfig("http://192.168.1.10:4533", "toni", "t", "s")),
        active = com.tonihk00.clearplay.data.api.ServerConfig("http://192.168.1.10:4533", "toni", "t", "s"),
        latency = mapOf("http://192.168.1.10:4533" to 12L),
        version = "1.6.4", versionCode = 60, serverVersion = "Navidrome 0.64.2 (10114574)",
        licence = "MIT licence · Copyright (c) 2026 Victor Alves",
    )

    /** Settings as the app shows it: the page (with the cover backdrop) is a Haze source; sheets and About draw in the host. */
    private fun settings(backdrop: ImageBitmap, blur: Boolean, openAbout: Boolean) {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalActions provides NoActions) {
                    val haze = rememberHazeState()
                    val host = remember { SheetHost() }
                    host.haze = if (blur) haze else null
                    CompositionLocalProvider(LocalSheetHost provides host, LocalPageBackdrop provides backdrop) {
                        Box(Modifier.fillMaxSize()) {
                            Box(Modifier.fillMaxSize().hazeSource(haze)) {
                                BackdropLayer(backdrop)
                                SettingsScreen(ui, object : SettingsActions {}, 24.dp)
                            }
                            host.Overlay()
                        }
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(1_000)
        rule.waitForIdle()
        if (openAbout) {
            rule.onNodeWithText("About Rimelight").performScrollTo().performClick()
            rule.mainClock.advanceTimeBy(1_500)
            rule.waitForIdle()
        }
    }

    private fun pair(name: String, backdrop: () -> ImageBitmap, blur: Boolean) {
        val tag = if (blur) "blur" else "solid"
        settings(backdrop(), blur, openAbout = false)
        rule.onNodeWithText("About Rimelight").performScrollTo()
        rule.mainClock.advanceTimeBy(500); rule.waitForIdle()
        captureScreenRoboImage("build/screens/15-settings-$name-$tag.png")
        rule.onNodeWithText("About Rimelight").performClick()
        rule.mainClock.advanceTimeBy(1_500); rule.waitForIdle()
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Copy debug info").fetchSemanticsNodes().isNotEmpty() }
        captureScreenRoboImage("build/screens/15-about-$name-$tag.png")
    }

    @Test fun darkBlur() = pair("dark", { dark }, true)
    @Test fun darkSolid() = pair("dark", { dark }, false)
    @Test fun brightBlur() = pair("bright", { bright }, true)
    @Test fun brightSolid() = pair("bright", { bright }, false)
    @Test fun busyBlur() = pair("busy", { busy }, true)
    @Test fun busySolid() = pair("busy", { busy }, false)

    private fun aboutShowing() = rule.onAllNodesWithText("Copy debug info").fetchSemanticsNodes().isNotEmpty()

    private fun settle() { rule.mainClock.advanceTimeBy(800); rule.waitForIdle() }

    @Test fun scrimTapCloses() {
        settings(dark, blur = true, openAbout = true)
        assertTrue(aboutShowing())
        rule.onNodeWithTag("aboutScrim").performTouchInput { click(androidx.compose.ui.geometry.Offset(30f, 30f)) }
        settle()
        assertTrue("a tap outside closes About", !aboutShowing())
    }

    @Test fun tapOnTheCardDoesNotClose() {
        settings(dark, blur = true, openAbout = true)
        rule.onNodeWithText("A Navidrome client focused on sound quality.").performClick()
        settle()
        assertTrue(aboutShowing())
    }

    @Test fun xCloses() {
        settings(dark, blur = false, openAbout = true)
        rule.onNodeWithContentDescription("Close").performClick()
        settle()
        assertTrue(!aboutShowing())
    }

    @Test fun backButtonCloses() {
        settings(bright, blur = true, openAbout = true)
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }
        settle()
        assertTrue(!aboutShowing())
    }

    @Test fun backGestureCloses() {
        settings(bright, blur = true, openAbout = true)
        rule.runOnUiThread {
            val d = rule.activity.onBackPressedDispatcher
            d.dispatchOnBackStarted(BackEventCompat(10f, 900f, 0f, BackEventCompat.EDGE_LEFT))
            d.dispatchOnBackProgressed(BackEventCompat(120f, 900f, 0.5f, BackEventCompat.EDGE_LEFT))
            d.onBackPressed()
        }
        settle()
        assertTrue(!aboutShowing())
    }

    @Test fun talkBackSeesADialogAndFocusMovesIn() {
        settings(dark, blur = true, openAbout = true)
        rule.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.IsDialog)).assertExists()
        rule.onNode(SemanticsMatcher.expectValue(SemanticsProperties.PaneTitle, "About Rimelight")).assertExists()
        rule.onNodeWithTag("about").assertIsFocused()
    }

    @Test fun gitHubOpensTheRepository() {
        settings(dark, blur = true, openAbout = true)
        rule.onNodeWithText("View on GitHub").performClick()
        settle()
        val started = shadowOf(rule.activity.application).nextStartedActivity
        assertEquals(GITHUB_URL, started?.data?.toString())
    }

    @Test fun copyDebugInfoCopies() {
        settings(dark, blur = true, openAbout = true)
        rule.onNodeWithText("Copy debug info").performClick()
        settle()
        val clip = rule.activity.getSystemService(ClipboardManager::class.java).primaryClip
        val text = clip?.getItemAt(0)?.text?.toString().orEmpty()
        assertTrue(text, text.startsWith("Rimelight 1.6.4 (build 60)") && "Navidrome 0.64.2" in text)
        assertTrue(rule.onAllNodesWithText("Copied").fetchSemanticsNodes().isNotEmpty())
    }

    /** Without a host (previews, the old screenshot tests) it still draws, in place. */
    @Test fun drawsInPlaceWithoutAHost() {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                var open by remember { mutableStateOf(true) }
                if (open) com.tonihk00.clearplay.ui.settings.AboutDialog(com.tonihk00.clearplay.ui.settings.AboutInfo("1.6.4", 60, null, null)) { open = false }
            }
        }
        settle()
        assertTrue(aboutShowing())
        rule.onNodeWithContentDescription("Close").performClick()
        settle()
        assertTrue(!aboutShowing())
    }
}
