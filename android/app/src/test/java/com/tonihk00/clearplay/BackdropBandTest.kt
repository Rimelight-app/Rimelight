package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.ui.LocalBackdropMode
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * §2 (1.6.4): a page caught mid-slide must not paint its cover backdrop outside its own edge.
 * 1.6.3 drew the blurred cover 1.12x and unclipped, so ~6 % of the page width hung past the page's
 * left edge, without the page's dark wash: the bright strip between two sliding pages.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h400dp-mdpi")
class BackdropBandTest {
    @get:Rule val rule = createComposeRule()

    private fun white(): androidx.compose.ui.graphics.ImageBitmap =
        Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.WHITE) }.asImageBitmap()

    private fun leftOfPageIsUntouched(mode: Backdrop) {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalBackdropMode provides mode) {
                    // The "page below" is plain black; the sliding page (full height) starts at x = 200 px.
                    Box(Modifier.size(400.dp).background(Color.Black).testTag("root")) {
                        Box(Modifier.offset(x = 200.dp).size(200.dp, 400.dp)) { BackdropLayer(white()) }
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(2_000)
        rule.waitForIdle()
        val px = rule.onNodeWithTag("root").captureToImage().toPixelMap()
        // 6 % of 200 px = 12 px of overhang in 1.6.3: check the 20 px left of the page edge.
        for (x in 180 until 200) for (y in listOf(20, 100, 200, 300, 380)) {
            val c = px[x, y]
            assertTrue("x=$x y=$y is $c, not the page below ($mode)", c.red < 0.02f && c.green < 0.02f && c.blue < 0.02f)
        }
        // The page itself still shows its (washed) cover.
        val inside = px[300, 200]
        assertTrue("page lost its backdrop: $inside", inside.red > 0.2f)
    }

    @Test fun balancedNoBandLeftOfThePage() = leftOfPageIsUntouched(Backdrop.Balanced)
    @Test fun vividNoBandLeftOfThePage() = leftOfPageIsUntouched(Backdrop.Vivid)
    @Test fun dimNoBandLeftOfThePage() = leftOfPageIsUntouched(Backdrop.Dim)
}
