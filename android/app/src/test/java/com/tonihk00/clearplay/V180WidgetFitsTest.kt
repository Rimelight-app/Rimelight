package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.RemoteViews
import android.widget.TextView
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.ExperimentalGlanceRemoteViewsApi
import androidx.glance.appwidget.GlanceRemoteViews
import com.tonihk00.clearplay.widget.WidgetContent
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetOptions
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.roundToInt

/**
 * Everything the widget shows fits in it (found by looking at Settings > Widget before 1.8.0): in the Large size
 * the heart was cut off at the right edge in widgets narrower than 348 dp, and while a song played the total time
 * had no room at all, because the counting time took the whole line.
 */
@OptIn(ExperimentalGlanceRemoteViewsApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "xxhdpi")
class V180WidgetFitsTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    private val key = "toni@http://192.168.1.10:4533"
    private val songs = FakeServer.album("al1").song

    @Before fun setUp() {
        WidgetRepo.resetForTests()
        WidgetRepo.pusher = { _, _ -> }
    }

    @After fun tearDown() = WidgetRepo.resetForTests()

    private fun draw(size: DpSize, o: WidgetOptions, playing: Boolean): ViewGroup {
        val view = WidgetRules.view(
            WidgetRules.Account.Server, key,
            WidgetSnapshot(key, songs[1], songs[2], playing, positionMs = 61_000, durationMs = 200_000),
            null, online = true, serviceRunning = true,
        )
        val cover = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFF2050C0.toInt()) }
        val m = WidgetModel(view, cover, 0xFF203060.toInt())
        // On one thread, off the main one, with the main looper idling (see V165WidgetPressTest.draw).
        var views: RemoteViews? = null
        val job = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default.limitedParallelism(1)).launch {
            views = GlanceRemoteViews().compose(ctx, size) { WidgetContent(m, o, 0xFF3B82F6.toInt()) }.remoteViews
        }
        val end = System.currentTimeMillis() + 60_000
        while (!job.isCompleted && System.currentTimeMillis() < end) { shadowOf(android.os.Looper.getMainLooper()).idle(); Thread.sleep(5) }
        if (!job.isCompleted) job.cancel()
        val host = FrameLayout(ctx)
        host.addView((views ?: error("the widget didn't compose at $size")).apply(ctx, host))
        val d = ctx.resources.displayMetrics.density
        val w = (size.width.value * d).roundToInt()
        val h = (size.height.value * d).roundToInt()
        host.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        host.layout(0, 0, w, h)
        return host
    }

    private fun all(v: View): List<View> = listOf(v) + ((v as? ViewGroup)?.let { g -> (0 until g.childCount).flatMap { all(g.getChildAt(it)) } } ?: emptyList())

    /** How many px of [v]'s width are cut off by the views around it (all of it when it got no room). */
    private fun cut(v: View): Int {
        if (v.width == 0) return Int.MAX_VALUE
        var left = 0
        var child: View = v
        var worst = 0
        while (true) {
            val parent = child.parent as? View ?: return worst
            left += child.left
            worst = maxOf(worst, -left, left + v.width - parent.width)
            child = parent
        }
    }

    private val large = listOf(DpSize(250.dp, 190.dp), DpSize(290.dp, 190.dp), DpSize(320.dp, 190.dp), DpSize(330.dp, 230.dp), DpSize(348.dp, 230.dp), DpSize(416.dp, 230.dp))
    private val wide = listOf(DpSize(250.dp, 80.dp), DpSize(320.dp, 80.dp), DpSize(348.dp, 92.dp))

    @Test fun everyButtonIsWhole() {
        val bad = mutableListOf<String>()
        for (size in large + wide) for (o in listOf(WidgetOptions(), WidgetOptions(shuffle = true), WidgetOptions(heart = false, shuffle = true), WidgetOptions(heart = false))) {
            val views = all(draw(size, o, playing = true))
            val labels = listOfNotNull("Previous", "Pause", "Next", "Unlike".takeIf { o.heart }, "Shuffle off".takeIf { o.shuffle })
            for (label in labels) {
                val v = views.firstOrNull { it.contentDescription?.toString() == label } ?: error("no $label at $size")
                val px = cut(v)
                // A px or two is rounding from dp.
                if (px > 2) bad += "${size.width.value.toInt()}x${size.height.value.toInt()} heart=${o.heart} shuffle=${o.shuffle}: $label cut by $px px"
            }
        }
        assertEquals("", bad.joinToString("\n"))
    }

    @Test fun theTotalTimeIsThereWhilePlayingToo() {
        val bad = mutableListOf<String>()
        for (size in large) for (playing in listOf(true, false)) {
            val total = all(draw(size, WidgetOptions(), playing)).filterIsInstance<TextView>().first { it.text.toString() == "3:20" }
            val px = cut(total)
            if (px > 0 || total.width < total.paint.measureText("3:20")) bad += "${size.width.value.toInt()} dp playing=$playing: total ${total.width} px wide, cut $px"
        }
        assertEquals("", bad.joinToString("\n"))
    }

    /** Where there was room before, nothing changed: the buttons keep 36 dp and the cover its size. */
    @Test fun aWidgetWithRoomKeepsItsButtons() {
        val d = ctx.resources.displayMetrics.density
        for (size in listOf(DpSize(348.dp, 230.dp), DpSize(416.dp, 230.dp))) {
            val views = all(draw(size, WidgetOptions(), playing = true))
            for (label in listOf("Previous", "Next", "Unlike")) {
                val v = views.first { it.contentDescription?.toString() == label }
                val button = (listOf(v) + generateSequence(v.parent as? View) { it.parent as? View }).first { it.isClickable || it.hasOnClickListeners() }
                assertEquals("$label at $size", 36f * d, button.width.toFloat(), 1f)
            }
            assertEquals("cover at $size", 150f * d, views.first { it.contentDescription?.toString() == "Cover" }.width.toFloat(), 1f)
        }
    }
}
