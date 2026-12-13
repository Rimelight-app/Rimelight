package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.ExperimentalGlanceRemoteViewsApi
import androidx.glance.appwidget.GlanceRemoteViews
import com.tonihk00.clearplay.widget.WidgetBackground
import com.tonihk00.clearplay.widget.WidgetContent
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetOptions
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import com.tonihk00.clearplay.widget.WidgetTextSize
import com.tonihk00.clearplay.widget.clipsForTests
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

/**
 * 1.6.6 §7 on rl-oldest (Android 8): before Android 12 the launcher doesn't round a widget, so the widget draws
 * its own corners. The Transparent Small's title fade was a plain rectangle there: square dark corners at the
 * bottom, past the rounded cover. Drawn here as before Android 12 (no cornerRadius): every style in every size
 * must leave the widget's four corners see-through.
 */
@OptIn(ExperimentalGlanceRemoteViewsApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class V166WidgetOldCornersTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    private val key = "k"

    @Before fun setUp() { clipsForTests = false }
    @After fun tearDown() { clipsForTests = null; WidgetRepo.resetForTests() }

    private fun model(): WidgetModel {
        val songs = FakeServer.album("al1").song
        val view = WidgetRules.view(
            WidgetRules.Account.Server, key,
            WidgetSnapshot(key, songs[1], songs[2], playing = false, positionMs = 61_000, durationMs = 200_000),
            null, online = true, serviceRunning = true,
        )
        val cover = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFFE8873A.toInt()) }
        return WidgetModel(view, cover, 0xFF8A4B2A.toInt())
    }

    private fun compose(o: WidgetOptions, size: DpSize): RemoteViews {
        var views: RemoteViews? = null
        val m = model()
        val job = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default.limitedParallelism(1))
            .launch { views = GlanceRemoteViews().compose(ctx, size) { WidgetContent(m, o, 0xFF3B82F6.toInt()) }.remoteViews }
        val end = System.currentTimeMillis() + 60_000
        while (!job.isCompleted && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(5) }
        if (!job.isCompleted) job.cancel()
        return views ?: error("the widget didn't compose")
    }

    private fun pixels(rv: RemoteViews, size: DpSize): Bitmap {
        val d = ctx.resources.displayMetrics.density
        val w = (size.width.value * d).toInt()
        val h = (size.height.value * d).toInt()
        val host = FrameLayout(ctx)
        host.addView(rv.apply(ctx, host), FrameLayout.LayoutParams(w, h))
        host.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        host.layout(0, 0, w, h)
        return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { host.draw(Canvas(it)) }
    }

    private val sizes = mapOf("small" to DpSize(150.dp, 150.dp), "wide" to DpSize(320.dp, 80.dp), "large" to DpSize(380.dp, 190.dp))

    @Test fun everyStyleLeavesTheCornersSeeThroughBeforeAndroid12() {
        val bad = mutableListOf<String>()
        // Cover colour is 1.6.5's own face (its Small cover fills the widget, square before Android 12 since 1.6.5):
        // the defaults must keep drawing 1.6.5's screen, so it isn't changed here (report: backlog).
        val styles = WidgetBackground.entries.filter { it != WidgetBackground.Cover }
        for ((name, size) in sizes) for (b in styles) for (t in listOf(WidgetTextSize.Normal, WidgetTextSize.Large)) {
            val px = pixels(compose(WidgetOptions(background = b, textSize = t), size), size)
            val w = px.width; val h = px.height
            val corners = listOf(1 to 1, w - 2 to 1, 1 to h - 2, w - 2 to h - 2)
            val alphas = corners.map { (x, y) -> android.graphics.Color.alpha(px.getPixel(x, y)) }
            if (alphas.any { it > 40 }) bad += "$name ${b.name} ${t.name}: corner alphas $alphas"
        }
        assertTrue(bad.joinToString("\n"), bad.isEmpty())
    }
}
