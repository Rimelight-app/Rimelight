package com.tonihk00.clearplay

import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.widget.Chronometer
import android.widget.FrameLayout
import android.widget.RemoteViews
import android.widget.TextView
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.compose
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.widget.RimelightWidget
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import com.tonihk00.clearplay.widget.WidgetStore
import com.tonihk00.clearplay.widget.WidgetTrace
import com.tonihk00.clearplay.widget.WidgetUpdater
import com.tonihk00.clearplay.widget.WidgetView
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** 1.6.6 §1.5 (a): the Large widget's time counts by itself while playing; the position is the one now. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "xxhdpi")
class V166WidgetTimeTest {
    @get:Rule val tmp = TemporaryFolder()
    private val app get() = RuntimeEnvironment.getApplication() as ClearPlayApp
    private val key = "toni@http://192.168.1.10:4533"
    private val songs = FakeServer.album("al1").song
    private val large = DpSize(320.dp, 190.dp)

    @Before fun setUp() {
        WidgetRepo.resetForTests()
        WidgetRepo.pusher = { _, _ -> }
        settle(1_500)
    }

    @After fun tearDown() {
        WidgetRepo.resetForTests()
        WidgetTrace.logcat = { runCatching { android.util.Log.i(WidgetTrace.TAG, it) } }
        WidgetTrace.init(app.filesDir) { WidgetRepo.placed(app) }
        WidgetTrace.flush()
    }

    private fun settle(ms: Long) {
        val end = System.currentTimeMillis() + ms
        while (System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(10) }
    }

    // ---------------------------------------------------------------------------------- (a) time and line

    @Test fun whilePlayingThePositionIsNowNotWhenSaved() {
        val snap = WidgetSnapshot(key, songs[1], songs[2], playing = true, positionMs = 61_000, durationMs = 200_000, savedAt = 1_000_000)
        val playing = WidgetRules.view(WidgetRules.Account.Server, key, snap, null, true, true, now = 1_010_000) as WidgetView.Song
        assertEquals(71_000L, playing.positionMs)
        val paused = WidgetRules.view(WidgetRules.Account.Server, key, snap.copy(playing = false), null, true, true, now = 1_010_000) as WidgetView.Song
        assertEquals(61_000L, paused.positionMs)
        // Never past the end.
        val late = WidgetRules.view(WidgetRules.Account.Server, key, snap, null, true, true, now = 9_000_000) as WidgetView.Song
        assertEquals(200_000L, late.positionMs)
    }

    private fun compose(m: WidgetModel): RemoteViews {
        WidgetRepo.setForTests(m)
        var views: RemoteViews? = null
        val job = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default).launch { views = RimelightWidget().compose(app, size = large) }
        val end = System.currentTimeMillis() + 60_000
        while (!job.isCompleted && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(5) }
        if (!job.isCompleted) job.cancel()
        return views ?: error("the widget didn't compose")
    }

    private fun views(rv: RemoteViews): List<View> {
        val host = FrameLayout(app)
        host.addView(rv.apply(app, host))
        fun all(v: View): List<View> = listOf(v) + ((v as? ViewGroup)?.let { g -> (0 until g.childCount).flatMap { all(g.getChildAt(it)) } } ?: emptyList())
        return all(host)
    }

    @Test fun theLargeWidgetCountsTheTimeItselfWhilePlaying() {
        val snap = WidgetSnapshot(key, songs[1], songs[2], playing = true, positionMs = 61_000, durationMs = 200_000)
        val before = SystemClock.elapsedRealtime()
        val playing = views(compose(WidgetModel(WidgetRules.view(WidgetRules.Account.Server, key, snap, null, true, true))))
        val after = SystemClock.elapsedRealtime()
        val chrono = playing.filterIsInstance<Chronometer>().singleOrNull()
        assertNotNull("a Chronometer while playing", chrono)
        assertTrue("its base is the song's start: ${chrono!!.base}", chrono.base in (before - 61_000)..(after - 61_000))
        assertTrue("the total stays", playing.filterIsInstance<TextView>().any { it !is Chronometer && it.text.toString() == "3:20" })

        val paused = views(compose(WidgetModel(WidgetRules.view(WidgetRules.Account.Server, key, snap.copy(playing = false), null, true, true))))
        assertTrue("paused: no Chronometer", paused.none { it is Chronometer })
        assertTrue("paused: the time as in 1.6.5", paused.filterIsInstance<TextView>().any { it.text.toString() == "1:01" })
    }
}
