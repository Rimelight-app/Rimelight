package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onRoot
import com.tonihk00.clearplay.icon.IconPresets
import com.tonihk00.clearplay.ui.components.IconTile
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** Settings > App icon: the tick on the icon in use was white on see-through glass, so half of it was lost on the white Original icon (also in 1.7.3). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V180IconTickTest {
    @get:Rule val rule = createComposeRule()

    /** The tick's own square, 13 dp in the middle of the 20 dp badge at the bottom right of the 72 dp picture (6 dp under the tile's top). */
    private fun tick(name: String): Bitmap {
        val icon = IconPresets.ALL.first { it.name == name }.icon
        rule.setContent { ClearPlayTheme(reduceMotion = true) { IconTile(icon, name, current = true) {} } }
        rule.waitForIdle()
        val b = rule.onRoot().captureToImage().asAndroidBitmap().copy(Bitmap.Config.ARGB_8888, false)
        val dp = 3; val left = (72 - 20) * dp + 10; val top = left + 6 * dp
        return Bitmap.createBitmap(b, left, top, 13 * dp + 1, 13 * dp + 1)
    }

    private fun Bitmap.shades() = (0 until width * height).map { val c = getPixel(it % width, it / width); (Color.red(c) + Color.green(c) + Color.blue(c)) / 3 }

    private fun seen(name: String) {
        val shades = tick(name).shades()
        val ground = shades.groupingBy { it / 32 }.eachCount().maxBy { it.value }.key * 32 + 16
        val ink = shades.count { kotlin.math.abs(it - ground) > 110 }
        assertEquals("$name: the badge has one colour under the tick", true, shades.count { kotlin.math.abs(it - ground) < 40 } > shades.size * .6)
        assertTrue("$name: the tick stands out: $ink of ${shades.size} pixels", ink > shades.size * .08)
    }

    @Test fun onTheWhiteIcon() = seen("Original")
    @Test fun onTheBlackIcon() = seen("AMOLED")
    @Test fun onAColour() = seen("Orange")
}
