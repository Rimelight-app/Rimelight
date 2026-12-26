package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Color
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTextInput
import coil3.SingletonImageLoader
import com.tonihk00.clearplay.data.AppTheme
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.0: in Liquid Glass the search field shows what is behind it, also where no result lies under it: it was black there. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V180SearchFieldTest : V180App() {
    @OptIn(coil3.annotation.DelicateCoilApi::class)
    @Before fun covers() {
        SingletonImageLoader.setUnsafe(app.newImageLoader(app))
        SingletonImageLoader.get(app).diskCache!!.clear()
        nd.pictures = { _, size ->
            java.io.ByteArrayOutputStream().also { Bitmap.createBitmap(size ?: 700, size ?: 700, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.RED) }.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        }
    }

    /** The field right of its text, and the page right of the field. */
    private fun assertLikeThePage(what: String) {
        val field = rule.onNode(hasSetTextAction()).fetchSemanticsNode().boundsInRoot
        val b = rule.onRoot().captureToImage().asAndroidBitmap()
        val inIt = b.getPixel((field.right - 60).toInt(), field.center.y.toInt())
        val page = b.getPixel(b.width - 6, field.center.y.toInt())
        fun reds(c: Int) = Color.red(c) - Color.blue(c)
        assertTrue("$what: the page is red: ${Integer.toHexString(page)}", reds(page) > 30)
        assertTrue("$what: so is the field: ${Integer.toHexString(inIt)}, page ${Integer.toHexString(page)}", reds(inIt) > reds(page) / 2)
    }

    @Test fun itShowsThePageBehindIt() {
        signIn()
        run { app.settings.update { it.copy(theme = AppTheme.LiquidGlass, liveBlur = true) } }
        show(); plays(nd.songs)
        goTo("Search")
        await("the page has the song's colour") { Color.red(rule.onRoot().captureToImage().asAndroidBitmap().getPixel(4, 400)) > 60 }
        settle(2_400)
        assertLikeThePage("nothing typed")
        rule.onNode(hasSetTextAction()).performTextInput("paper")
        await("found") { sees("Paper Moons") }
        settle(2_400)
        assertLikeThePage("one album")
    }
}
