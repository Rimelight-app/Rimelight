package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.LocalPageBackdrop
import com.tonihk00.clearplay.ui.components.Page
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import com.tonihk00.clearplay.ui.shell.underPages
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.7.3: the window's own backdrop is left out under a page at rest, where nobody can see it, and only there. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w320dp-h480dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class V173BackdropTest {
    @get:Rule val rule = createComposeRule()
    private lateinit var nav: NavHostController
    /** 1.7.3's rule, or the window's backdrop always drawn as in 1.7.2. */
    private var skip by mutableStateOf(true)
    private var composed = true

    /** A cover's colours, brightest at one corner. */
    private val cover = Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888).apply {
        for (x in 0 until 48) for (y in 0 until 48) setPixel(x, y, android.graphics.Color.rgb(x * 5, y * 5, 200))
    }.asImageBitmap()

    /** Two tabs over the window's backdrop, the way AppRoot stacks them. */
    private fun show(under: @Composable (Modifier) -> Unit, page: @Composable (Color) -> Unit) {
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme {
                key(skip) {
                    composed = skip
                    nav = rememberNavController()
                    CompositionLocalProvider(LocalPageBackdrop provides cover) {
                        Box(Modifier.fillMaxSize()) {
                            under(if (skip) Modifier.underPages(nav) else Modifier)
                            NavHost(nav, "a", enterTransition = { fadeIn(tween(200)) }, exitTransition = { fadeOut(tween(150)) },
                                popEnterTransition = { fadeIn(tween(200)) }, popExitTransition = { fadeOut(tween(150)) }) {
                                composable("a") { page(Color.Red) }
                                composable("b") { page(Color.Green) }
                            }
                        }
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(2_000)
    }

    private fun shot(): IntArray {
        val b = rule.onRoot().captureToImage().asAndroidBitmap()
        return IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) }
    }

    /** Every frame of going to b, turning back half-way, and going again to the end. */
    private fun film(): List<IntArray> = buildList {
        add(shot())
        fun go(frames: Int, move: () -> Unit) {
            rule.runOnUiThread(move)
            repeat(frames) { rule.mainClock.advanceTimeByFrame(); add(shot()) }
        }
        go(5) { nav.navigate("b") }
        go(5) { nav.popBackStack() }
        go(20) { nav.navigate("b") }
    }

    @Test fun everyFrameLooksAsItDid() {
        show({ BackdropLayer(cover, it) }) { c -> Page { Box(Modifier.size(90.dp).background(c)) } }
        val now = film()
        rule.runOnUiThread { skip = false; Snapshot.sendApplyNotifications() }
        rule.mainClock.advanceTimeBy(2_000)
        assertEquals("the control has started over, with the backdrop always drawn", "a" to false, nav.currentDestination?.route to composed)
        val before = film()
        assertTrue("the film shows something", now.map { it.contentHashCode() }.distinct().size > 10)
        for (i in before.indices) assertArrayEquals("frame $i", before[i], now[i])
    }

    /** The page's backdrop as one kept picture: the same picture, in every mode, also while the cover changes. */
    @Test @Config(qualifiers = "w360dp-h640dp-xhdpi") fun keptAsOnePictureItIsTheSamePicture() {
        var mode by mutableStateOf(com.tonihk00.clearplay.data.Backdrop.Balanced)
        var art by mutableStateOf(cover)
        val other = Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.rgb(250, 180, 40)) }.asImageBitmap()
        var kept by mutableStateOf(true)
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme {
                CompositionLocalProvider(LocalPageBackdrop provides art, com.tonihk00.clearplay.ui.LocalBackdropMode provides mode) {
                    key(kept) {
                        // On the left a page's, on the right the full player's.
                        Row(Modifier.fillMaxSize()) {
                            Box(Modifier.weight(1f)) { if (kept) Page {} else BackdropLayer(art) }
                            Box(Modifier.weight(1f)) { BackdropLayer(art, dim = 0.05f, kept = kept) }
                        }
                    }
                }
            }
        }
        fun set(change: () -> Unit) { rule.runOnUiThread { change(); Snapshot.sendApplyNotifications() } }
        fun part(v: Int, n: Int) = v shr n and 255
        for (m in com.tonihk00.clearplay.data.Backdrop.entries) {
            fun film(each: (Int, IntArray) -> Unit) {
                var i = 0
                set { mode = m; art = cover }; rule.mainClock.advanceTimeBy(2_000); each(i++, shot())
                set { art = other }
                // Frame by frame where the fade starts and where it ends (700 ms), then at rest.
                repeat(8) { rule.mainClock.advanceTimeByFrame(); each(i++, shot()) }
                rule.mainClock.advanceTimeBy(480); each(i++, shot())
                repeat(12) { rule.mainClock.advanceTimeByFrame(); each(i++, shot()) }
                rule.mainClock.advanceTimeBy(500); each(i, shot())
            }
            set { kept = true }
            val one = mutableListOf<IntArray>(); film { _, p -> one += p }
            if (m != com.tonihk00.clearplay.data.Backdrop.Off) assertTrue("the film shows something", one.map { it.contentHashCode() }.distinct().size > 7)
            set { kept = false }
            film { i, p ->
                val o = one[i]
                var off = 0; var worst = 0
                for (k in p.indices) if (p[k] != o[k]) {
                    off++
                    for (n in intArrayOf(16, 8, 0)) worst = maxOf(worst, kotlin.math.abs(part(p[k], n) - part(o[k], n)))
                }
                // Rounding where the layer is not at the window's edge: 1 of 255, in a few pixels of 100,000.
                assertTrue("$m frame $i: $off of ${p.size} pixels differ, by up to $worst", worst <= 1 && off * 10_000L < p.size)
            }
        }
    }

    /** With pages one can look through: what is under them shows during a cross-fade only. */
    @Test fun onlyDrawnWhilePagesCross() {
        show({ Box(it.fillMaxSize().background(Color.Magenta)) }) { }
        fun seen() = shot().any { it == android.graphics.Color.MAGENTA }
        assertFalse("under a page at rest", seen())
        rule.runOnUiThread { nav.navigate("b") }
        repeat(4) { rule.mainClock.advanceTimeByFrame() }
        assertTrue("while pages cross-fade", seen())
        rule.mainClock.advanceTimeBy(1_000)
        assertFalse("at rest again", seen())
        rule.runOnUiThread { nav.popBackStack() }
        repeat(4) { rule.mainClock.advanceTimeByFrame() }
        assertTrue("on the way back", seen())
        rule.mainClock.advanceTimeBy(1_000)
        assertFalse(seen())
    }
}
