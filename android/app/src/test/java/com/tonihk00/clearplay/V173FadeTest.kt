package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onRoot
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.CoverFade
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import com.tonihk00.clearplay.ui.theme.Cp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

/** 1.7.3 U2: the backdrop's fade between two covers is the one of 1.7.2, but never keeps more than two pictures. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w360dp-h640dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class V173FadeTest {
    @get:Rule val rule = createComposeRule()

    private fun cover(seed: Int) = Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888).apply {
        for (x in 0 until 48) for (y in 0 until 48) setPixel(x, y, android.graphics.Color.rgb((x * 5 + seed * 90) % 256, (y * 5 + seed * 40) % 256, (seed * 70 + x + y) % 256))
    }.asImageBitmap()

    /** The backdrop of 1.7.2 (its Balanced wash). */
    @Composable private fun Before(blurred: ImageBitmap?) = Box(Modifier.fillMaxSize().clipToBounds().background(Cp.Base)) {
        Box(Modifier.fillMaxSize().background(Brush.radialGradient(listOf(Color(70, 70, 90).copy(alpha = 0.35f), Color.Transparent), Offset(200f, 0f), 1400f)))
        Crossfade(blurred, animationSpec = tween(700, easing = Cp.EaseOutSoft), label = "backdrop") { bmp ->
            if (bmp != null) Image(bmp, null, Modifier.fillMaxSize().graphicsLayer { scaleX = 1.12f; scaleY = 1.12f }, contentScale = ContentScale.Crop, filterQuality = FilterQuality.High)
        }
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = .35f), Color.Black.copy(alpha = .45f), Color.Black.copy(alpha = .65f)))))
    }

    private var art by mutableStateOf<ImageBitmap?>(null)
    private var old by mutableStateOf(false)

    private fun start(first: ImageBitmap?) {
        art = first
        rule.mainClock.autoAdvance = false
        rule.setContent { ClearPlayTheme { key(old) { if (old) Before(art) else BackdropLayer(art) } } }
        rule.mainClock.advanceTimeBy(1_000)
    }

    private fun shot(): IntArray {
        val b = rule.onRoot().captureToImage().asAndroidBitmap()
        return IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) }
    }

    private fun worst(a: IntArray, b: IntArray): Int {
        var w = 0
        for (k in a.indices) if (a[k] != b[k]) for (n in intArrayOf(16, 8, 0)) w = maxOf(w, abs((a[k] shr n and 255) - (b[k] shr n and 255)))
        return w
    }

    private fun set(change: () -> Unit) { rule.runOnUiThread { change(); Snapshot.sendApplyNotifications() } }

    /** The frames of [skips] cover changes, [gap] frames apart, and of the last one's whole fade. */
    private fun film(isOld: Boolean, covers: List<ImageBitmap?>, gap: Int): List<IntArray> {
        set { old = isOld; art = covers.first() }
        rule.mainClock.advanceTimeBy(1_500)
        val out = mutableListOf(shot())
        for (c in covers.drop(1)) { set { art = c }; repeat(gap) { rule.mainClock.advanceTimeByFrame(); out += shot() } }
        repeat(48 - gap) { rule.mainClock.advanceTimeByFrame(); out += shot() }
        return out
    }

    @Test fun oneFadeLooksAsItDid() {
        val a = cover(0); val b = cover(1)
        start(a)
        for ((name, covers) in listOf("a cover for another" to listOf(a, b), "the first one" to listOf(null, a), "none any more" to listOf(b, null))) {
            val before = film(true, covers, 48); val now = film(false, covers, 48)
            assertTrue("$name: the film shows something", before.map { it.contentHashCode() }.distinct().size > 15)
            val off = before.indices.map { worst(before[it], now[it]) }
            assertTrue("$name: levels off per frame $off", off.max() <= 2)
        }
    }

    /** Twenty skips, 80 ms apart: no jump at any change, and the last cover alone in the end. */
    @Test fun twentyQuickSkipsNeverJump() {
        val covers = List(21) { cover(it % 5 + if (it == 20) 7 else 0) }
        start(covers.first())
        val now = film(false, covers, 5)
        val steps = now.zipWithNext(::worst)
        val single = film(false, listOf(covers.first(), covers[1]), 48).zipWithNext(::worst)
        assertTrue("per frame ${steps.max()}, in one undisturbed fade ${single.max()}", steps.max() <= single.max() * 1.6)
        set { old = true; art = covers.last() }
        rule.mainClock.advanceTimeBy(1_500)
        assertTrue(worst(now.last(), shot()) <= 2)
    }

    /** What is held: two pictures at most, of the covers' own size, and one at rest. */
    @Test fun twoPicturesAtMost() {
        val covers = List(20) { cover(it) }
        val fade = CoverFade(covers.first())
        lateinit var scope: CoroutineScope
        rule.mainClock.autoAdvance = false
        rule.setContent { scope = androidx.compose.runtime.rememberCoroutineScope() }
        var job: Job? = null
        for (c in covers.drop(1)) {
            rule.runOnUiThread { job?.cancel(); job = scope.launch { fade.show(c, 700) } }
            repeat(3) { rule.mainClock.advanceTimeByFrame() }
            assertSame(c, fade.to)
            assertEquals(48, fade.from!!.width)
        }
        rule.mainClock.advanceTimeBy(1_000)
        assertNull(fade.from); assertTrue(fade.still)
        // Without motion: at once.
        rule.runOnUiThread { scope.launch { fade.show(covers[3], 0) } }
        rule.mainClock.advanceTimeByFrame(); rule.mainClock.advanceTimeByFrame()
        assertNull(fade.from); assertTrue(fade.still); assertSame(covers[3], fade.to)
    }
}
