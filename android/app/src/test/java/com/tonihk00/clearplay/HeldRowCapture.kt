package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.captureToImage
import com.github.takahirom.roborazzi.captureRoboImage
import org.junit.Assert.assertTrue

/**
 * Keep the held row on its original, paused Compose frame. RippleDrawable uses wall time
 * and only advances when drawn on Robolectric. Sample through the fade before recording.
 * Require full-frame stability and reject any animation outside the clickable row.
 */
internal fun SemanticsNodeInteraction.captureHeldAfterRipple(path: String, row: Rect): Bitmap {
    val first = captureToImage().asAndroidBitmap()
    repeat(12) {
        Thread.sleep(100)
        captureToImage()
    }
    val settled = captureToImage().asAndroidBitmap()
    Thread.sleep(100)
    assertTrue("Held frame still changing", settled.sameAs(captureToImage().asAndroidBitmap()))
    val before = IntArray(first.width)
    val after = IntArray(first.width)
    // Bounds are in root space. These fixtures place the captured box at the root origin.
    val left = kotlin.math.floor(row.left).toInt()
    val right = kotlin.math.ceil(row.right).toInt()
    val top = kotlin.math.floor(row.top).toInt()
    val bottom = kotlin.math.ceil(row.bottom).toInt()
    for (y in 0 until first.height) {
        first.getPixels(before, 0, first.width, 0, y, first.width, 1)
        settled.getPixels(after, 0, first.width, 0, y, first.width, 1)
        for (x in before.indices) {
            if (before[x] != after[x] && (x !in left until right || y !in top until bottom)) {
                throw AssertionError("Unexpected change at ($x, $y) outside held row $row")
            }
        }
    }
    captureRoboImage(path)
    return settled
}
