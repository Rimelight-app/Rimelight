package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.RemoteViews
import android.widget.TextView
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.compose
import com.tonihk00.clearplay.widget.RimelightWidget
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import com.tonihk00.clearplay.widget.WidgetView
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/**
 * 1.6.5 §1, why the widget draws only through its Glance session (WidgetRepo.pushAll →
 * GlanceAppWidget.update), never GlanceAppWidget.compose + AppWidgetManager.updateAppWidget.
 *
 * compose() lays the widget out with a fresh layout configuration each time, where a session uses
 * the one it saved for that widget: two different faces get the same root layout. A launcher that
 * gets a new RemoteViews with the layout it already shows REAPPLIES it onto the views it has
 * (AppWidgetHostView: layoutId == mLayoutId), so a face meant for another tree is applied onto the
 * wrong one. With compose() pushes and a session's own draws mixed (1.6.5's first build), the
 * emulator's Wide widget once showed an empty card after a skip until the next song.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "xxhdpi")
class V165WidgetPushTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    private val key = "toni@http://192.168.1.10:4533"
    private val songs = FakeServer.album("al1").song
    private val wide = DpSize(340.dp, 80.dp)

    @org.junit.Before fun setUp() {
        WidgetRepo.resetForTests()
        WidgetRepo.pusher = { _, _ -> }
        val end = System.currentTimeMillis() + 1_500
        while (System.currentTimeMillis() < end) { org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle(); Thread.sleep(10) }
    }

    @After fun tearDown() = WidgetRepo.resetForTests()

    private fun song(withCover: Boolean): WidgetModel {
        val view = WidgetRules.view(
            WidgetRules.Account.Server, key,
            WidgetSnapshot(key, songs[1], songs[2], playing = true, positionMs = 61_000, durationMs = 200_000),
            null, online = true, serviceRunning = true,
        )
        val cover = if (withCover) Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFF2050C0.toInt()) } else null
        return WidgetModel(view, cover, cover?.let { 0xFF203060.toInt() })
    }

    /**
     * One-off compose (as 1.6.5's first build pushed), off the main thread with the main looper idling,
     * on ONE background thread. On Dispatchers.Default (until 1.6.6) Glance's recomposition and its
     * copy of the drawn tree (RemoteViewsRoot.copy) could run on two threads at once: now and then a
     * ConcurrentModificationException ("the widget didn't compose", and the next Glance test failing
     * on the uncaught exception), seen in 1.6.6's runs. A Glance session runs on one thread too.
     */
    private fun compose(m: WidgetModel): RemoteViews {
        WidgetRepo.setForTests(m)
        var views: RemoteViews? = null
        val job = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default.limitedParallelism(1)).launch { views = RimelightWidget().compose(ctx, size = wide) }
        val end = System.currentTimeMillis() + 60_000
        while (!job.isCompleted && System.currentTimeMillis() < end) {
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
            Thread.sleep(5)
        }
        if (!job.isCompleted) job.cancel()
        return views ?: error("the widget didn't compose")
    }

    private fun texts(rv: RemoteViews): List<String> {
        val host = FrameLayout(ctx)
        host.addView(rv.apply(ctx, host))
        fun all(v: View): List<View> = listOf(v) + ((v as? ViewGroup)?.let { g -> (0 until g.childCount).flatMap { all(g.getChildAt(it)) } } ?: emptyList())
        return all(host).filterIsInstance<TextView>().mapNotNull { it.text?.toString()?.takeIf(String::isNotBlank) }
    }

    @Test fun aOneOffComposeGivesDifferentFacesTheSameLayout() {
        val playing = compose(song(withCover = true))
        val nothing = compose(WidgetModel(WidgetView.NothingYet))
        // Two different faces...
        assertNotEquals(texts(playing), texts(nothing))
        // ...with the same root layout: a launcher reapplies one onto the other's views.
        assertEquals(playing.layoutId, nothing.layoutId)
    }
}
