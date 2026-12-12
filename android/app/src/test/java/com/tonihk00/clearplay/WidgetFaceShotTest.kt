package com.tonihk00.clearplay

import androidx.glance.appwidget.compose
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.widget.RimelightWidget
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import com.tonihk00.clearplay.widget.WidgetView
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * The widget's faces as the launcher gets them (RimelightWidget's own session content → RemoteViews → views →
 * pixels), with no options set: build/screens/w2-face-*.png. Written to run unchanged on android-v1.6.5 and on
 * 1.6.6 before and after §7, so the default faces can be compared pixel for pixel (1.6.6 Phase 5).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class WidgetFaceShotTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    private val key = "toni@http://192.168.1.10:4533"
    private val songs = FakeServer.album("al1").song

    @Before fun setUp() {
        WidgetRepo.resetForTests()
        WidgetRepo.pusher = { _, _ -> }
    }

    @After fun tearDown() = WidgetRepo.resetForTests()

    private fun model(playing: Boolean, withCover: Boolean): WidgetModel {
        val view = WidgetRules.view(
            WidgetRules.Account.Server, key,
            WidgetSnapshot(key, songs[1], songs[2], playing = playing, positionMs = 61_000, durationMs = 200_000),
            null, online = true, serviceRunning = true,
        )
        // A two-colour cover (a flat one would hide a crop or scale change).
        val cover = if (withCover) Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply {
            eraseColor(0xFFE8873A.toInt())
            for (x in 0 until 32) for (y in 0 until 64) setPixel(x, y, 0xFF2050C0.toInt())
        } else null
        return WidgetModel(view, cover, cover?.let { 0xFF8A4B2A.toInt() })
    }

    private fun compose(m: WidgetModel, size: DpSize): RemoteViews {
        WidgetRepo.setForTests(m)
        var views: RemoteViews? = null
        val job = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default.limitedParallelism(1)).launch { views = RimelightWidget().compose(ctx, size = size) }
        val end = System.currentTimeMillis() + 60_000
        while (!job.isCompleted && System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(5)
        }
        if (!job.isCompleted) job.cancel()
        return views ?: error("the widget didn't compose")
    }

    private fun shot(name: String, m: WidgetModel, size: DpSize) {
        val rv = compose(m, size)
        val d = ctx.resources.displayMetrics.density
        val w = (size.width.value * d).toInt()
        val h = (size.height.value * d).toInt()
        val host = FrameLayout(ctx)
        host.addView(rv.apply(ctx, host), FrameLayout.LayoutParams(w, h))
        host.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        host.layout(0, 0, w, h)
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        host.draw(Canvas(bmp))
        assertTrue(name, bmp.getPixel(w / 2, h / 2) ushr 24 > 0)
        File("build/screens").mkdirs()
        File("build/screens/w2-face-$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private val small = DpSize(150.dp, 150.dp)
    private val wide = DpSize(320.dp, 80.dp)
    private val large = DpSize(320.dp, 190.dp)

    @Test fun smallPaused() = shot("small-paused", model(false, true), small)
    @Test fun smallNoCover() = shot("small-nocover", model(false, false), small)
    @Test fun widePaused() = shot("wide-paused", model(false, true), wide)
    @Test fun widePlaying() = shot("wide-playing", model(true, true), wide)
    @Test fun largePaused() = shot("large-paused", model(false, true), large)
    @Test fun largeNoCover() = shot("large-nocover", model(false, false), large)
    @Test fun nothingYet() = shot("large-nothing", WidgetModel(WidgetView.NothingYet), large)
    @Test fun signedOut() = shot("wide-signedout", WidgetModel(WidgetView.SignedOut), wide)
}
