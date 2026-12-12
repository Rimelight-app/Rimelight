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

/** 1.6.6 §1.5 (c): a process killed while playing: saved paused and drawn once when the process starts. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "xxhdpi")
class V166WidgetProcessTest {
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

    // ---------------------------------------------------------------------------------- (c) process death

    private fun placeOneWidget() {
        val mgr = shadowOf(android.appwidget.AppWidgetManager.getInstance(app))
        val cn = android.content.ComponentName(app, com.tonihk00.clearplay.widget.RimelightWidgetLarge::class.java)
        mgr.addInstalledProvider(android.appwidget.AppWidgetProviderInfo().apply { provider = cn })
        mgr.bindAppWidgetId(7, cn)
    }

    @Test fun aSnapshotLeftPlayingIsPausedWhenTheProcessStarts() {
        placeOneWidget()
        val store = WidgetRepo.store(app)
        store.save(WidgetSnapshot(key, songs[1], songs[2], playing = true, positionMs = 61_000, durationMs = 200_000, savedAt = 1))
        val drawn = mutableListOf<WidgetModel>()
        WidgetRepo.pusher = { _, m -> drawn += m }
        WidgetRepo.processStarted(app)
        val end = System.currentTimeMillis() + 10_000
        while (drawn.isEmpty() && System.currentTimeMillis() < end) settle(50)
        assertFalse("saved paused", store.load()!!.playing)
        assertEquals("one redraw", 1, drawn.size)
        // Even with the service started again (sticky restart, an empty player): Play, not Pause.
        val v = WidgetRules.view(WidgetRules.Account.Server, key, store.load(), null, online = true, serviceRunning = true)
        assertFalse((v as WidgetView.Song).playing)
        // A paused snapshot is left as it is.
        val before = tmp.newFile("w.json")
        val s2 = WidgetStore(before)
        s2.save(WidgetSnapshot(key, songs[1], playing = false, positionMs = 5))
        assertFalse(s2.pauseAfterProcessDeath())
        assertEquals(5L, s2.load()!!.positionMs)
    }

    @Test fun noRedrawAtProcessStartWithoutAPlacedWidget() {
        val store = WidgetRepo.store(app)
        store.save(WidgetSnapshot(key, songs[1], songs[2], playing = true, positionMs = 61_000, durationMs = 200_000, savedAt = 1))
        val drawn = mutableListOf<WidgetModel>()
        WidgetRepo.pusher = { _, m -> drawn += m }
        WidgetRepo.processStarted(app)
        settle(1_500)
        assertFalse("still saved paused (a widget placed later shows Play)", store.load()!!.playing)
        assertEquals("no redraw", 0, drawn.size)
    }
}
