package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.widget.Chronometer
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.RemoteViews
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.ExperimentalGlanceRemoteViewsApi
import androidx.glance.appwidget.GlanceRemoteViews
import com.tonihk00.clearplay.widget.WidgetContent
import com.tonihk00.clearplay.widget.WidgetLivePreview
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetOptions
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import com.tonihk00.clearplay.widget.WidgetView
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSystemClock
import java.time.Duration

/**
 * The Large widget's time and line are the song's place when they are drawn, not when the song's data was put together:
 * Settings > Widget opened in the middle of a song counted from 0:00 beside the mini player's right time, and a
 * cover that took seconds to load set the widget back by as much (both also in 1.7.x).
 */
@OptIn(ExperimentalGlanceRemoteViewsApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class V180WidgetTimeTest {
    @get:Rule val rule = createAndroidComposeRule<androidx.activity.ComponentActivity>()
    private val app get() = RuntimeEnvironment.getApplication() as ClearPlayApp
    private val key = "toni@http://192.168.1.10:4533"
    private val songs = FakeServer.album("al1").song
    private val large = DpSize(320.dp, 190.dp)

    @Before fun setUp() { WidgetRepo.resetForTests(); WidgetRepo.pusher = { _, _ -> } }
    @After fun tearDown() = WidgetRepo.resetForTests()

    private fun model(playing: Boolean = true) = WidgetModel(
        WidgetRules.view(WidgetRules.Account.Server, key, WidgetSnapshot(key, songs[1], songs[2], playing, positionMs = 10_000, durationMs = 200_000), null, true, true),
    )

    private fun all(v: View): List<View> = listOf(v) + ((v as? ViewGroup)?.let { g -> (0 until g.childCount).flatMap { all(g.getChildAt(it)) } } ?: emptyList())

    private fun preview(m: WidgetModel): List<View> {
        rule.setContent { WidgetLivePreview(m, WidgetOptions(), 0xFF3B82F6.toInt(), large) }
        var views = emptyList<View>()
        rule.waitUntil(30_000) { shadowOf(Looper.getMainLooper()).idle(); views = all(rule.activity.window.decorView); views.any { it is ProgressBar } }
        return views
    }

    /** Seconds the counting time shows now. */
    private fun List<View>.counts() = (SystemClock.elapsedRealtime() - filterIsInstance<Chronometer>().single().base) / 1000.0
    private fun List<View>.line() = filterIsInstance<ProgressBar>().single().progress

    @Test fun thePreviewShowsWhereTheSongIsNow() {
        val m = model()
        ShadowSystemClock.advanceBy(Duration.ofSeconds(60))
        val views = preview(m)
        assertEquals(70.0, views.counts(), 2.0)
        assertEquals(35.0, views.line().toDouble(), 1.0)
    }

    @Test fun neverPastTheSongsEnd() {
        val m = model()
        ShadowSystemClock.advanceBy(Duration.ofSeconds(900))
        val views = preview(m)
        assertEquals(200.0, views.counts(), 2.0)
        assertEquals(100, views.line())
    }

    @Test fun pausedItStandsStill() {
        val m = model(playing = false)
        ShadowSystemClock.advanceBy(Duration.ofSeconds(60))
        val views = preview(m)
        assertEquals("no counting", 0, views.count { it is Chronometer })
        assertEquals(5, views.line())
    }

    /** The widget is drawn at once without the cover, and again when it has come: the time goes on. */
    @Test fun aSlowCoverDoesNotSetTheTimeBack() {
        val cover = Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888)
        app.client // (the app is up)
        val text = model()
        val later = with(text) { ShadowSystemClock.advanceBy(Duration.ofSeconds(7)); withCover(cover) }
        assertEquals(cover, later.cover)
        var rv: RemoteViews? = null
        val job = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default.limitedParallelism(1)).launch {
            rv = GlanceRemoteViews().compose(app, large) { WidgetContent(later, WidgetOptions(), 0) }.remoteViews
        }
        val end = System.currentTimeMillis() + 60_000
        while (!job.isCompleted && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(5) }
        val host = FrameLayout(app); host.addView(rv!!.apply(app, host))
        assertEquals(17.0, all(host).counts(), 1.0)
        assertEquals("compared without the moment", text, later.copy(cover = null, tint = null))
        assertEquals(10_000L, (later.view as WidgetView.Song).positionMs)
    }
}
