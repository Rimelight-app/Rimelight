package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.LayoutInflater
import android.view.View
import android.widget.FrameLayout
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * §1 (1.6.4): the widget picker's previews. Android 12+ draws the preview layouts; older launchers
 * show res/drawable-nodpi/widget_preview_*.png, which are these renders (build/screens/w1-widget-preview-*).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class WidgetPreviewTest {
    private fun render(layout: Int, wDp: Int, hDp: Int, name: String) {
        val ctx = RuntimeEnvironment.getApplication()
        val d = ctx.resources.displayMetrics.density
        val w = (wDp * d).toInt()
        val h = (hDp * d).toInt()
        val root = FrameLayout(ctx)
        val v = LayoutInflater.from(ctx).inflate(layout, root, false)
        root.addView(v, FrameLayout.LayoutParams(w, h))
        root.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        root.layout(0, 0, w, h)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        root.draw(Canvas(bmp))
        // Not empty: the card (or cover) is drawn.
        assertTrue(name, bmp.getPixel(w / 2, h / 2) ushr 24 > 0)
        File("build/screens").mkdirs()
        File("build/screens/w1-widget-preview-$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun small() = render(R.layout.widget_preview_small, 150, 150, "small")
    @Test fun wide() = render(R.layout.widget_preview_wide, 330, 76, "wide")
    @Test fun large() = render(R.layout.widget_preview_large, 330, 170, "large")
}
