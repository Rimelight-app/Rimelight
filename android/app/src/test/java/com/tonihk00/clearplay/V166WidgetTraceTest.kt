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

/** 1.6.6 §1.5 step 1: the widget trace (filesDir/widget-trace.txt, ~1,000 events, song ids only, only with a widget placed). */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "xxhdpi")
class V166WidgetTraceTest {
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

    // ---------------------------------------------------------------------------------- the trace

    @Test fun theTraceKeepsAboutTheLast1000Events() {
        val dir = tmp.newFolder()
        WidgetTrace.logcat = {}
        WidgetTrace.init(dir) { true }
        repeat(2_345) { WidgetTrace.log("event", "n" to it) }
        WidgetTrace.flush()
        val lines = java.io.File(dir, WidgetTrace.FILE).readLines().filter { " event n=" in it }
        assertTrue("${lines.size} lines", lines.size in WidgetTrace.MAX - 50 until WidgetTrace.MAX + WidgetTrace.SLACK)
        assertTrue(lines.last(), lines.last().endsWith(" event n=2344"))
        // Each line: time in ms, the process, the event and its fields.
        assertTrue(lines.last(), Regex("""^\d{13} p\d+ event n=2344$""").matches(lines.last()))
        // In order, nothing lost inside what is kept.
        val ns = lines.map { it.substringAfterLast("n=").toInt() }
        assertEquals((ns.first()..2344).toList(), ns)
        // A new process (init again) carries on from what is there.
        WidgetTrace.init(dir) { true }
        WidgetTrace.log("event", "n" to 2345)
        WidgetTrace.flush()
        assertTrue(java.io.File(dir, WidgetTrace.FILE).readLines().last().endsWith("n=2345"))
    }

    @Test fun noTraceWithoutAPlacedWidget() {
        val dir = tmp.newFolder()
        val seen = mutableListOf<String>()
        WidgetTrace.logcat = { seen += it }
        WidgetTrace.init(dir) { false }
        repeat(10) { WidgetTrace.log("event", "n" to it) }
        WidgetTrace.flush()
        assertFalse(java.io.File(dir, WidgetTrace.FILE).exists())
        assertEquals(emptyList<String>(), seen)
    }

    @Test fun theTraceHasSongIdsOnly() {
        val dir = tmp.newFolder()
        val seen = java.util.Collections.synchronizedList(mutableListOf<String>())
        WidgetTrace.logcat = { seen += it }
        WidgetTrace.init(dir) { true }
        val s = songs[1]
        WidgetRepo.post(app, WidgetSnapshot(key, s, songs[2], playing = true, positionMs = 61_000, durationMs = 200_000), sync = true)
        settle(500)
        WidgetTrace.flush()
        val text = WidgetTrace.text()
        assertTrue(text, text.contains(" post why=change song=${s.id} next=${songs[2].id} playing=true pos=61000"))
        assertTrue(text, text.contains(" queued seq="))
        for (secret in listOfNotNull(s.title, s.artist, s.album, songs[2].title, "192.168.1.10", "toni")) {
            assertFalse("'$secret' in the trace:\n$text", text.contains(secret))
        }
        assertEquals("logcat gets the same lines", text.trim().lines(), seen.toList())
    }

    @Test fun everyWidgetJsonWriteAndOptionsChangeIsTraced() {
        val dir = tmp.newFolder()
        val seen = java.util.Collections.synchronizedList(mutableListOf<String>())
        WidgetTrace.logcat = { seen += it }
        WidgetTrace.init(dir) { true }
        WidgetStore(java.io.File(tmp.newFolder(), "widget.json")).save(WidgetSnapshot(key, songs[1], songs[2], playing = true, positionMs = 61_000, durationMs = 200_000))
        val options = android.os.Bundle().apply {
            putInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 320); putInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 190)
            putInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 360); putInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 220)
        }
        // As the launcher sends it: a broadcast, so the receiver's goAsync() has its PendingResult (a direct
        // call has none, and Glance's cleanup then failed on another thread, into a later test).
        app.sendBroadcast(android.content.Intent(android.appwidget.AppWidgetManager.ACTION_APPWIDGET_OPTIONS_CHANGED)
            .setComponent(android.content.ComponentName(app, com.tonihk00.clearplay.widget.RimelightWidgetLarge::class.java))
            .putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 7)
            .putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_OPTIONS, options))
        val end = System.currentTimeMillis() + 5_000
        var text = ""
        while (System.currentTimeMillis() < end) {
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
            WidgetTrace.flush()
            text = WidgetTrace.text()
            if (text.contains(" options receiver=large")) break
            Thread.sleep(20)
        }
        assertTrue(text, text.contains(" widget-json song=${songs[1].id} next=${songs[2].id} playing=true pos=61000 ok=true"))
        assertTrue(text, text.contains(" options receiver=large id=7 w=320-360 h=190-220"))
    }
}
