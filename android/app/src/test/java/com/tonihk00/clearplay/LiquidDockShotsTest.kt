package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.shell.DockPreview
import com.tonihk00.clearplay.ui.LocalBackdropMode
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.blurOnce
import com.tonihk00.clearplay.ui.liquid.*
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Solid fallback reference. Refraction and presentation are checked separately on hardware. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class LiquidDockShotsTest {
    @get:Rule val rule = createComposeRule()

    @Test fun dockMatrix() {
        var mode by mutableStateOf(Backdrop.Off)
        var tab by mutableIntStateOf(0)
        val covers = listOf("white", "black", "colour").associateWith { name ->
            val image = Bitmap.createBitmap(150, 150, Bitmap.Config.ARGB_8888)
            for (x in 0 until 150) for (y in 0 until 150) {
                image.setPixel(x, y, when (name) {
                    "white" -> android.graphics.Color.WHITE
                    "black" -> android.graphics.Color.BLACK
                    else -> android.graphics.Color.rgb(50 + x, y, 250 - x)
                })
            }
            blurOnce(image).asImageBitmap()
        }
        var cover by mutableStateOf(covers.getValue("white"))
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted, LocalBackdropMode provides mode) {
                    Box(Modifier.fillMaxSize()) {
                        BackdropLayer(cover)
                        Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(126.dp).testTag("dock"),
                            contentAlignment = Alignment.BottomCenter) {
                            DockPreview(PlayerState(), tab)
                        }
                    }
                }
            }
        }
        val dock = rule.onNodeWithTag("dock")
        rule.mainClock.autoAdvance = false
        for ((key, image) in covers) for (background in Backdrop.entries) {
            mode = background
            cover = image
            fun shot(name: String, ms: Long) {
                rule.mainClock.advanceTimeBy(ms)
                rule.waitForIdle()
                dock.captureRoboImage("build/liquid/dock-$key-$background-$name.png")
            }
            for (i in 0..3) {
                rule.runOnUiThread { tab = i; androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications() }
                shot("rest$i", 850)
                rule.onNodeWithText(listOf("Library", "Search", "Stats", "Settings")[i]).assertIsSelected()
            }
            val settings = rule.onNodeWithText("Settings").fetchSemanticsNode().boundsInRoot.center
            val start = settings - dock.fetchSemanticsNode().boundsInRoot.topLeft
            dock.performTouchInput { down(start) }
            shot("pressed", 320)
            dock.performTouchInput { moveTo(Offset(width * .36f, start.y), 100) }
            shot("moving", 80)
            dock.performTouchInput { moveTo(Offset(width * .8f, start.y), 16) }
            shot("reversed", 16)
            dock.performTouchInput { cancel() }
            rule.onNodeWithText("Settings").assertIsSelected()
            rule.mainClock.advanceTimeBy(900)
        }
    }
}
