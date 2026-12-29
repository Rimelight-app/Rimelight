package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.shell.AppRoot
import com.tonihk00.clearplay.ui.components.GlassTint
import com.tonihk00.clearplay.ui.components.liveGlass
import com.tonihk00.clearplay.ui.player.MiniPlayer
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

/**
 * 1.6.7 §6: the mini player and the tab bar are neutral glass (tint 21,21,21 over 11,11,11), with
 * the navy glass's alpha and about its brightness; everything else glass (toast, Continue pill,
 * sheets) keeps the navy tint.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V167NeutralBarsTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private data class Rgb(val r: Int, val g: Int, val b: Int) {
        /** WCAG relative luminance. */
        val luminance: Double get() {
            fun lin(c: Int) = (c / 255.0).let { if (it <= 0.03928) it / 12.92 else Math.pow((it + 0.055) / 1.055, 2.4) }
            return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
        }
        val neutral get() = abs(r - g) <= 1 && abs(g - b) <= 1 && abs(r - b) <= 1
    }

    private fun Bitmap.at(x: Int, y: Int) = getPixel(x, y).let { Rgb((it shr 16) and 255, (it shr 8) and 255, it and 255) }
    private fun tagged(tag: String) = rule.onNodeWithTag(tag).captureToImage().asAndroidBitmap()
    private fun centre(tag: String) = tagged(tag).let { it.at(it.width / 2, it.height / 2) }

    @Test fun neutralGlassHasNoBlueAndTheNavysBrightnessBlurOnAndOff() {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                val haze = rememberHazeState()
                Box(Modifier.fillMaxSize()) {
                    // A plain grey page under the blur: whatever colour shows comes from the glass.
                    Box(Modifier.fillMaxSize().hazeSource(haze).background(Color(128, 128, 128)))
                    Column(Modifier.padding(16.dp)) {
                        val shape = RoundedCornerShape(20.dp)
                        Box(Modifier.size(120.dp, 60.dp).testTag("navySolid").liveGlass(null, shape, opaque = true))
                        Box(Modifier.size(120.dp, 60.dp).testTag("neutralSolid").liveGlass(null, shape, opaque = true, tint = GlassTint.Neutral))
                        Box(Modifier.size(120.dp, 60.dp).testTag("navyBlur").liveGlass(haze, shape, opaque = true))
                        Box(Modifier.size(120.dp, 60.dp).testTag("neutralBlur").liveGlass(haze, shape, opaque = true, tint = GlassTint.Neutral))
                        // The toast's and the pill's call (no tint): still navy.
                        Box(Modifier.size(120.dp, 60.dp).testTag("defaultBlur").liveGlass(haze, shape))
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(500); rule.waitForIdle()
        for (mode in listOf("Solid", "Blur")) {
            val navy = centre("navy$mode")
            val neutral = centre("neutral$mode")
            assertTrue("$mode navy is blue-ish: $navy", navy.b - navy.r >= 2)
            assertTrue("$mode neutral has no blue: $neutral", neutral.neutral)
            val dl = abs(neutral.luminance - navy.luminance) / navy.luminance
            assertTrue("$mode about the same brightness: $navy vs $neutral (${"%.3f".format(dl)})", dl <= 0.06)
        }
        assertEquals("the default (toast, pill) is the navy", centre("navyBlur").let { it.b - it.r >= 2 }, centre("defaultBlur").let { it.b - it.r >= 2 })
        assertEquals(GlassTint.Navy, GlassTint.entries.first())
        assertEquals(Color(21, 21, 21), GlassTint.Neutral.color)
        assertEquals(Color(11, 11, 11), GlassTint.Neutral.base)
    }

    @Test fun theMiniPlayerIsNeutral() {
        val song = FakeServer.songs[0]
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                Box(Modifier.fillMaxSize().background(Color(128, 128, 128))) {
                    MiniPlayer(PlayerState(current = song, queue = listOf(song), index = 0), object : PlayerControls {}, {}, null, Modifier.testTag("mini").padding(10.dp))
                }
            }
        }
        rule.mainClock.advanceTimeBy(500); rule.waitForIdle()
        val img = tagged("mini")
        // Inside the glass, above the row's content (8 dp padding): the bare glass.
        val px = img.at(img.width / 2, (10 + 4) * 3)
        assertTrue("mini player glass: $px", px.neutral && px.r in 20..60)
    }

    @Test fun theTabBarIsNeutral() {
        val app = ClearPlayApp.instance
        ClearPlayApp::class.java.getDeclaredField("session").apply { isAccessible = true }
            .set(app, MutableStateFlow<Session>(Session.Active(FakeServer.client)))
        // The library comes from the session, but whether it was built before or after the line above depended on
        // the app's start: then Settings had no "Reload library" row, now and then. It gets the one of this login.
        val ofLogin = ClearPlayApp::class.java.getDeclaredMethod("libraryOf", com.tonihk00.clearplay.data.api.SubsonicClient::class.java)
            .apply { isAccessible = true }.invoke(app, FakeServer.client) as com.tonihk00.clearplay.data.api.MusicLibrary
        ClearPlayApp::class.java.getDeclaredField("library\$delegate").apply { isAccessible = true }
            .set(app, lazyOf(MutableStateFlow<com.tonihk00.clearplay.data.api.MusicLibrary?>(ofLogin)))
        rule.setContent { ClearPlayTheme(reduceMotion = true) { AppRoot() } }
        rule.mainClock.advanceTimeBy(3_000); rule.waitForIdle()
        val tabs = rule.onAllNodesWithText("Settings")
        val lowest = tabs.fetchSemanticsNodes().withIndex().maxBy { it.value.boundsInRoot.top }.index
        tabs[lowest].performClick()
        rule.mainClock.advanceTimeBy(1_500); rule.waitForIdle()
        rule.onNodeWithText("Storage and backup").assertExists()
        rule.onRoot().captureRoboImage("build/screens/v167-bars-tab.png")
        val library = rule.onAllNodesWithText("Library").fetchSemanticsNodes().maxBy { it.boundsInRoot.top }
        val img = rule.onRoot().captureToImage().asAndroidBitmap()
        // Left of the (unselected) Library tab, inside the bar (10 dp margin, 22 dp corners): bare glass.
        val px = img.at(16 * 3, library.boundsInRoot.center.y.toInt())
        assertTrue("tab bar glass: $px", px.neutral && px.r in 20..60)
    }
}
