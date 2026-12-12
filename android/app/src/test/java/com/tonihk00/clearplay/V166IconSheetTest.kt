package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.RectF
import android.graphics.drawable.AdaptiveIconDrawable
import androidx.core.content.ContextCompat
import com.tonihk00.clearplay.icon.IconPresets
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * 1.6.6 §8: a contact sheet of the 25 presets rendered from the GENERATED adaptive icons, in a circle,
 * a squircle and a square mask, and the themed (monochrome) version: build/screens/icons-contact-sheet.png.
 * Also checks the disc is drawn where the logo puts it, in its colour, in every preset.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "xxhdpi")
class V166IconSheetTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    private val px = 192

    private fun layers(id: Int): AdaptiveIconDrawable = ContextCompat.getDrawable(ctx, id) as AdaptiveIconDrawable

    /** The icon's full 108 dp canvas (background + foreground), then clipped by [mask] over the 72 dp visible part. */
    private fun render(id: Int, mask: Path?, themed: Boolean = false): Bitmap {
        val d = layers(id)
        val full = Bitmap.createBitmap(px * 3 / 2, px * 3 / 2, Bitmap.Config.ARGB_8888)
        val c = Canvas(full)
        val all = android.graphics.Rect(0, 0, full.width, full.height)
        if (themed) {
            c.drawColor(0xFF3A3F55.toInt())
            d.monochrome!!.apply { bounds = all; colorFilter = PorterDuffColorFilter(0xFFD6DEFF.toInt(), PorterDuff.Mode.SRC_IN) }.draw(c)
        } else {
            d.background!!.apply { bounds = all }.draw(c)
            d.foreground!!.apply { bounds = all }.draw(c)
        }
        // The visible 72 of 108: the middle two thirds.
        val inner = Bitmap.createBitmap(full, full.width / 6, full.height / 6, px, px)
        if (mask == null) return inner
        val out = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
        val oc = Canvas(out)
        oc.clipPath(mask)
        oc.drawBitmap(inner, 0f, 0f, null)
        return out
    }

    private fun circle() = Path().apply { addOval(RectF(0f, 0f, px.toFloat(), px.toFloat()), Path.Direction.CW) }
    private fun squircle() = Path().apply { addRoundRect(RectF(0f, 0f, px.toFloat(), px.toFloat()), px * 0.3f, px * 0.3f, Path.Direction.CW) }

    @Test fun contactSheet() {
        val cols = 4
        val cell = px + 24
        val label = 40
        val rows = IconPresets.ALL.size
        val sheet = Bitmap.createBitmap(cols * cell + 260, rows * (cell + label / 2) + 20, Bitmap.Config.ARGB_8888)
        val c = Canvas(sheet)
        c.drawColor(0xFF15161A.toInt())
        val text = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textSize = 30f }
        IconPresets.ALL.forEachIndexed { i, p ->
            val y = 10 + i * (cell + label / 2)
            c.drawText(p.name, 10f, y + px / 2f + 10, text)
            listOf(render(p.icon, circle()), render(p.icon, squircle()), render(p.icon, null), render(p.icon, circle(), themed = true)).forEachIndexed { j, b ->
                c.drawBitmap(b, 260f + j * cell, y.toFloat(), null)
            }
        }
        File("build/screens").mkdirs()
        File("build/screens/icons-contact-sheet.png").outputStream().use { sheet.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun theDiscIsWhereTheLogoPutsItInItsColour() {
        for (p in IconPresets.ALL) {
            val b = render(p.icon, null)
            // Inside the disc, outside the rings: (x 24 of the logo's 100 → near the disc's left edge).
            // Logo units: the disc is centred at 50,50 with r 31; the group maps 0..100 to 16.5..91.5 of 108.
            fun at(lx: Float, ly: Float): Int {
                val x108 = 16.5f + lx * 0.75f; val y108 = 16.5f + ly * 0.75f
                val x = ((x108 - 18f) / 72f * px).toInt(); val y = ((y108 - 18f) / 72f * px).toInt()
                return b.getPixel(x, y)
            }
            val disc = at(50f, 21f) and 0xFFFFFF
            assertEquals("${p.id}: disc colour", (p.disc and 0xFFFFFF).toInt(), disc)
            if (p.background.size == 1) {
                val corner = b.getPixel(3, 3) and 0xFFFFFF
                assertEquals("${p.id}: background", (p.background.first() and 0xFFFFFF).toInt(), corner)
            }
            val centre = at(57.4f, 50f) and 0xFFFFFF
            assertEquals("${p.id}: centre colour", (p.centre and 0xFFFFFF).toInt(), centre)
        }
    }
}
