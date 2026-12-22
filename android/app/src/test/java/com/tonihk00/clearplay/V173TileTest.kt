package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.ui.components.AlbumCard
import com.tonihk00.clearplay.ui.components.GridLive
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.components.LocalGridLive
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.abs

/** 1.7.3: an album tile kept as one picture looks exactly as it did drawn anew each time. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-420dpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class V173TileTest {
    @get:Rule val rule = createComposeRule()

    private val albums = List(30) { Album(id = "a$it", name = "Albüm $it with a long, long name", artist = "Artist $it", year = 1980 + it,
        coverArt = if (it % 5 == 4) null else "c$it") }

    @Test fun keptAsOnePictureItIsTheSamePicture() {
        // A tile whose live cover plays isn't kept: with the live covers themselves off, that is the control.
        val live = GridLive(); val grid = LazyGridState()
        val picked = mutableStateMapOf<String, Boolean>()
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme {
                CompositionLocalProvider(LocalGridLive provides live, LocalFakeCovers provides { id -> SolidColor(Color(0xFF000000 or (id.hashCode() * 2654435L and 0xFFFFFF))) }) {
                    Box(Modifier.fillMaxSize().drawBehind {
                        // Plain stripes: a gradient is dithered, and that differs from picture to picture by itself.
                        repeat(40) { i -> drawRect(listOf(Color(0xFFFFC040), Color(0xFF2040A0), Color.White, Color.Black)[i % 4], Offset(0f, size.height * i / 40), Size(size.width, size.height / 40)) }
                    }) {
                        LazyVerticalGrid(GridCells.Fixed(3), state = grid) {
                            items(albums, key = { it.id }) { AlbumCard(it, {}, selected = picked[it.id]) }
                        }
                    }
                }
            }
        }
        fun shot(): Bitmap = rule.onRoot().captureToImage().asAndroidBitmap()
        fun same(what: String) {
            rule.runOnIdle { live.playing = emptySet() }; val kept = shot()
            rule.runOnIdle { live.playing = albums.map { it.id }.toSet() }; val drawn = shot()
            var n = 0; var most = 0; val by = IntArray(256)
            for (y in 0 until kept.height) for (x in 0 until kept.width) {
                val a = kept.getPixel(x, y); val b = drawn.getPixel(x, y); if (a == b) continue
                n++; val d = listOf(0, 8, 16).maxOf { sh -> abs((a shr sh and 255) - (b shr sh and 255)) }; most = maxOf(most, d); by[d]++
            }
            println("tiles $what: $n pixels differ, at most $most/255 ${by.withIndex().filter { it.value > 0 }.map { "${it.index}:${it.value}" }}")
            // Rounding only (see-through parts are blended once more), and the smoothing of a few corner pixels of covers
            // cut off by the screen's edge.
            assertTrue("$what: ${by.toList()}", by.drop(4).sum() <= kept.width * kept.height / 5_000)
        }
        rule.mainClock.advanceTimeBy(1_000); same("at rest")
        for (px in listOf(1, 236, 777)) { rule.runOnIdle { grid.dispatchRawDelta(px.toFloat()) }; rule.mainClock.advanceTimeByFrame(); same("scrolled by $px") }
        rule.runOnIdle { albums.forEachIndexed { i, a -> picked[a.id] = i % 2 == 0 } }
        repeat(4) { rule.mainClock.advanceTimeByFrame(); same("being selected $it") }
        rule.mainClock.advanceTimeBy(1_000); same("selected")
        val some = grid.layoutInfo.visibleItemsInfo[4].key.toString().drop(1)
        // The press ripple sparkles by itself, so it can't be compared: it has to show on a kept tile, too.
        for (kept in listOf(false, true)) {
            rule.runOnIdle { live.playing = if (kept) emptySet() else albums.map { it.id }.toSet() }
            val tile = rule.onNodeWithText("Albüm $some with", substring = true)
            val before = shot()
            tile.performTouchInput { down(center) }
            repeat(4) { rule.mainClock.advanceTimeBy(100); org.robolectric.shadows.ShadowLooper.idleMainLooper(100, java.util.concurrent.TimeUnit.MILLISECONDS); shot() }
            val pressed = shot()
            tile.performTouchInput { cancel() }; rule.mainClock.advanceTimeBy(1_000)
            org.robolectric.shadows.ShadowLooper.idleMainLooper(1, java.util.concurrent.TimeUnit.SECONDS); shot()
            val n = (0 until before.height).sumOf { y -> (0 until before.width).count { x -> before.getPixel(x, y) != pressed.getPixel(x, y) } }
            println("tiles pressed, kept $kept: $n pixels change")
            assertTrue("the press shows, kept $kept: $n", n > 10_000)
        }
    }
}
