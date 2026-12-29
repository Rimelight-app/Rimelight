package com.tonihk00.clearplay

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.graphics.Bitmap
import android.os.Bundle
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.widget.RimelightWidgetLarge
import com.tonihk00.clearplay.widget.WidgetPlacement
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** 1.8.1: what the widgets no longer do for nothing. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "xxhdpi")
class V181WidgetWorkTest {
    private val app get() = RuntimeEnvironment.getApplication() as ClearPlayApp
    private val songs = FakeServer.album("al1").song

    @Before fun setUp() { WidgetRepo.resetForTests(); WidgetRepo.pusher = { _, _ -> } }
    @After fun tearDown() = WidgetRepo.resetForTests()

    private fun place(id: Int, w: IntRange, h: IntRange) {
        val m = shadowOf(AppWidgetManager.getInstance(app))
        val cn = ComponentName(app, RimelightWidgetLarge::class.java)
        m.addInstalledProvider(android.appwidget.AppWidgetProviderInfo().apply { provider = cn })
        m.bindAppWidgetId(id, cn)
        size(id, w, h)
    }

    private fun size(id: Int, w: IntRange, h: IntRange) = AppWidgetManager.getInstance(app).updateAppWidgetOptions(id, Bundle().apply {
        putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, w.first); putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, w.last)
        putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, h.first); putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, h.last)
    })

    @Test fun onlyALargeWidgetHasTheTime() {
        place(1, 160..200, 160..200) // Small
        assertFalse(WidgetRepo.showsTime(app, 1))
        size(1, 340..340, 80..90) // Wide
        assertFalse(WidgetRepo.showsTime(app, 1))
        size(1, 340..340, 190..200) // Large
        assertTrue(WidgetRepo.showsTime(app, 1))
        // Large only when the phone lies on its side: it counts.
        size(1, 160..420, 190..400)
        assertTrue(WidgetPlacement.maybeLarge(app, 1))
        // The launcher hasn't told: it counts.
        size(1, 0..0, 0..0)
        assertTrue(WidgetPlacement.maybeLarge(app, 1))
    }

    @Test fun aTickDrawsNothingWithoutALargeWidget() {
        assertFalse("no widget", WidgetRepo.timeShown(app))
        place(1, 160..200, 160..200)
        place(2, 340..340, 80..90)
        assertFalse("Small and Wide", WidgetRepo.timeShown(app))
        place(3, 340..340, 190..200)
        assertTrue("one Large", WidgetRepo.timeShown(app))
        app.widgetOptions.set(3, app.widgetOptions.of(3).copy(time = false))
        assertFalse("its time is off", WidgetRepo.timeShown(app))
    }

    @Test fun theSavedQueueIsReadOnlyWhenItCounts() {
        val snap = WidgetSnapshot("k", songs[1], songs[2], playing = true)
        assertFalse(WidgetRules.needsQueue("k", snap))
        assertTrue("none yet", WidgetRules.needsQueue("k", null))
        assertTrue("another account's", WidgetRules.needsQueue("other", snap))
        assertFalse("signed out: nothing is shown", WidgetRules.needsQueue(null, null))
    }

    @Test fun theColourIsWorkedOutOncePerPicture() {
        val red = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFFC02020.toInt()) }
        val blue = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFF2020C0.toInt()) }
        val r = WidgetRepo.backdropColour(red)
        red.eraseColor(0xFF000000.toInt()) // Would give another colour if it were worked out again.
        assertEquals(r, WidgetRepo.backdropColour(red))
        assertTrue("another picture has its own", WidgetRepo.backdropColour(blue) != r)
    }

    /** Remembering the address after a sign-in is no new sign-in: it made a second client and session. */
    @Test fun rememberingTheAddressIsNoNewSession() = runBlocking {
        val a = ServerConfig("http://192.168.1.10:4533", "toni", "t", "s")
        // Every write to the file sends both again.
        val active = flowOf(null, a, a.copy(), a.copy(token = "t2", salt = "s2"))
        val made = sessions(active, flowOf(false, false, false)).toList()
        val clients = made.filterIsInstance<Session.Active>().map { it.client.server }
        assertEquals("one per sign-in", clients.distinct(), clients)
        assertEquals("a new password is a new one", "t2", clients.last().token)
    }
}
