package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ProgressBar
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
 * The Large widget's line before Android 12: there a widget can't be told the line's colours, so it had Glance's own,
 * dark purple on light lavender (what was left to play looked like what had played; also in 1.7.x). White on faint white, as on newer phones.
 */
@OptIn(ExperimentalGlanceRemoteViewsApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class V180WidgetOldLineTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    private val songs = FakeServer.album("al1").song

    @Before fun setUp() { WidgetRepo.resetForTests(); WidgetRepo.pusher = { _, _ -> } }
    @After fun tearDown() = WidgetRepo.resetForTests()

    private fun all(v: View): List<View> = listOf(v) + ((v as? ViewGroup)?.let { g -> (0 until g.childCount).flatMap { all(g.getChildAt(it)) } } ?: emptyList())

    private fun check() {
        val key = "k"
        val m = WidgetModel(WidgetRules.view(WidgetRules.Account.Server, key, WidgetSnapshot(key, songs[1], songs[2], false, positionMs = 100_000, durationMs = 200_000), null, true, true))
        var rv: RemoteViews? = null
        val job = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default.limitedParallelism(1)).launch {
            rv = GlanceRemoteViews().compose(ctx, DpSize(380.dp, 190.dp)) { WidgetContent(m, WidgetOptions(background = WidgetBackground.Black, opacity = 100), 0) }.remoteViews
        }
        val end = System.currentTimeMillis() + 60_000
        while (!job.isCompleted && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(5) }
        val host = FrameLayout(ctx); host.addView(rv!!.apply(ctx, host))
        val d = ctx.resources.displayMetrics.density; val w = (380 * d).toInt(); val h = (190 * d).toInt()
        host.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY)); host.layout(0, 0, w, h)
        val line = all(host).filterIsInstance<ProgressBar>().single()
        val b = Bitmap.createBitmap(line.width, line.height, Bitmap.Config.ARGB_8888)
        val c = Canvas(b); c.drawColor(Color.BLACK); line.draw(c)
        val (played, left) = listOf(.25, .75).map { b.getPixel((line.width * it).toInt(), line.height / 2) }
        assertTrue("what has played is white: ${Integer.toHexString(played)}", minOf(Color.red(played), Color.green(played), Color.blue(played)) > 240)
        assertTrue("what is left is faint and has no colour: ${Integer.toHexString(left)}", maxOf(Color.red(left), Color.green(left), Color.blue(left)) in 30..90 &&
            maxOf(Color.red(left), Color.green(left), Color.blue(left)) - minOf(Color.red(left), Color.green(left), Color.blue(left)) < 6)
    }

    @Test @Config(sdk = [26], qualifiers = "xxhdpi") fun android8() = check()
    @Test @Config(sdk = [30], qualifiers = "xxhdpi") fun android11() = check()
    @Test @Config(sdk = [30], qualifiers = "night-xxhdpi") fun android11Dark() = check()
    @Test @Config(sdk = [35], qualifiers = "xxhdpi") fun newerPhones() = check()
}
