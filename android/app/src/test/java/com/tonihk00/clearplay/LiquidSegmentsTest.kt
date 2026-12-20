package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.ui.graphics.*
import com.tonihk00.clearplay.ui.components.LocalPageBackdrop
import com.tonihk00.clearplay.ui.components.Page
import org.junit.Assert.assertTrue
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.library.LibraryTabs
import com.tonihk00.clearplay.ui.liquid.*
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LiquidSegmentsTest {
    @get:Rule val rule = createComposeRule()

    @Test fun libraryLabelsHaveNoDarkOutline() {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted) {
                    Box(Modifier.background(Color.LightGray)) {
                        LibrarySegments(listOf("Albums", "Songs"), 0) {}
                    }
                }
            }
        }
        for (label in listOf("Albums", "Songs")) {
            val pixels = rule.onNodeWithText(label, useUnmergedTree = true).captureToImage().toPixelMap()
            val reds = (0 until pixels.height).flatMap { y ->
                (0 until pixels.width).map { x -> pixels[x, y].red }
            }
            assertTrue("$label should have visible light text", reds.max() > .85f)
            assertTrue("$label has a dark outline on light grey", reds.min() > .5f)
        }
    }

    @Test fun allSevenStayReachableInBothDirections() {
        var selected by mutableIntStateOf(0)
        var rtl by mutableStateOf(false)
        rule.setContent {
            ClearPlayTheme(reduceMotion = rtl) {
                CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted,
                    LocalLayoutDirection provides if (rtl) LayoutDirection.Rtl else LayoutDirection.Ltr) {
                    Box(Modifier.width(310.dp)) { LibrarySegments(LibraryTabs, selected) { selected = it } }
                }
            }
        }
        for (reverse in listOf(false, true)) {
            rule.runOnIdle { rtl = reverse }
            for (i in if (reverse) 6 downTo 0 else 0..6) {
                val tab = rule.onNodeWithText(LibraryTabs[i])
                tab.performClick()
                rule.mainClock.advanceTimeBy(900)
                tab.assertIsSelected().assertIsDisplayed()
            }
        }
    }

    @Test fun listAndBackdropShareThePinnedInput() {
        var mode by mutableStateOf(LiquidMode.Full)
        var live by mutableStateOf(true)
        var cover by mutableStateOf<ImageBitmap?>(null)
        lateinit var scroll: androidx.compose.foundation.ScrollState
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLiquidMode provides mode, LocalLiquidBlur provides live,
                    LocalPageBackdrop provides cover) {
                    val haze = surfaceHaze()
                    scroll = rememberScrollState()
                    Page(backdropHaze = haze) {
                        Column {
                            Spacer(Modifier.height(24.dp))
                            PinnedControl(haze, header = { LibrarySegments(LibraryTabs, 0) {} }) { inset ->
                                Column(Modifier.verticalScroll(scroll)) {
                                    Spacer(Modifier.height(inset))
                                    Box(Modifier.fillMaxWidth().height(100.dp).background(Color.Blue))
                                    Spacer(Modifier.height(900.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
        fun sample(): Color {
            rule.mainClock.advanceTimeBy(950)
            val image = rule.onRoot().captureToImage()
            return image.toPixelMap()[image.width / 2, with(rule.density) { 37.dp.roundToPx() }]
        }
        for (path in 0..2) {
            mode = if (path == 0) LiquidMode.Full else LiquidMode.Frosted
            live = path != 2
            for (color in listOf(Color.Blue, Color.Green, Color(0xffaf6537))) {
                cover = Bitmap.createBitmap(32, 32, Bitmap.Config.ARGB_8888).apply {
                    eraseColor(color.toArgb())
                }.asImageBitmap()
                val pixel = sample()
                assertTrue("path=$path cover=$color sample=$pixel", when (color) {
                    Color.Blue -> pixel.blue > pixel.red + .15f
                    Color.Green -> pixel.green > pixel.blue + .15f
                    else -> pixel.red > pixel.blue + .10f
                })
            }
            fun advance(dp: Int) = rule.runOnIdle { scroll.dispatchRawDelta(with(rule.density) { dp.dp.toPx() }) }
            advance(80)
            assertTrue(sample().blue > .3f)
            advance(120)
            assertTrue(sample().red > .2f)
            advance(-200)
        }
    }
}
