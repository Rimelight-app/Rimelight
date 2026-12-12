package com.tonihk00.clearplay

import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.icon.IconPresets
import com.tonihk00.clearplay.widget.RimelightWidgetLarge
import com.tonihk00.clearplay.widget.WidgetButtonColour
import com.tonihk00.clearplay.widget.WidgetOptions
import com.tonihk00.clearplay.widget.WidgetPlayColour
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetUpdater
import kotlinx.coroutines.launch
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
import java.util.Collections

/** 1.6.6 §7: what an option change, an app icon change, a removed widget and a shuffle change redraw. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V166WidgetOptionsRedrawTest {
    private val app get() = RuntimeEnvironment.getApplication() as ClearPlayApp
    private val redrawn = Collections.synchronizedList(mutableListOf<Int>())

    @Before fun setUp() {
        WidgetRepo.resetForTests()
        WidgetRepo.pusher = { _, _ -> }
        WidgetRepo.redrawOne = { _, id -> redrawn += id }
        app.widgetOptions.remove(app.widgetOptions.all.value.keys)
    }

    @After fun tearDown() {
        app.widgetOptions.remove(app.widgetOptions.all.value.keys)
        WidgetRepo.resetForTests()
    }

    private fun settle(until: () -> Boolean) {
        val end = System.currentTimeMillis() + 5_000
        while (!until() && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idle(); Thread.sleep(10) }
        Thread.sleep(100)
        shadowOf(Looper.getMainLooper()).idle()
    }

    @Test fun anOptionChangeRedrawsOnlyItsWidget() {
        WidgetRepo.setOptions(app, 7, WidgetOptions(heart = false))
        settle { redrawn.isNotEmpty() }
        assertEquals(listOf(7), redrawn.toList())
        assertFalse(app.widgetOptions.of(7).heart)
        assertTrue(app.widgetOptions.of(9).heart)
        // The same options again: nothing to draw.
        redrawn.clear()
        WidgetRepo.setOptions(app, 7, WidgetOptions(heart = false))
        settle { false }
        assertEquals(emptyList<Int>(), redrawn.toList())
    }

    @Test fun anotherWidgetsChangeDoesntReachThisWidgetsSession() = runBlocking {
        val seen = Collections.synchronizedList(mutableListOf<WidgetOptions>())
        val job = launch(kotlinx.coroutines.Dispatchers.Default) { app.widgetOptions.flowOf(9).collect { seen += it } }
        Thread.sleep(200)
        app.widgetOptions.set(7, WidgetOptions(shuffle = true))
        app.widgetOptions.set(7, WidgetOptions(shuffle = true, heart = false))
        Thread.sleep(200)
        app.widgetOptions.set(9, WidgetOptions(time = false))
        Thread.sleep(300)
        job.cancel()
        // Widget 9's session saw its defaults, then its own change: never widget 7's.
        assertEquals(listOf(WidgetOptions(), WidgetOptions(time = false)), seen.toList())
    }

    @Test fun anAppIconChangeRedrawsOnlyTheWidgetsThatMatchIt() {
        app.widgetOptions.set(3, WidgetOptions(playColour = WidgetPlayColour.AppIcon))
        app.widgetOptions.set(4, WidgetOptions(buttonColour = WidgetButtonColour.AppIcon))
        app.widgetOptions.set(5, WidgetOptions(playColour = WidgetPlayColour.Cover, heart = false))
        // 6: the defaults (white).
        runBlocking { app.switchAppIcon(IconPresets.byId("blue")) }
        settle { redrawn.size >= 2 }
        assertEquals(setOf(3, 4), redrawn.toSet())
        assertEquals(2, redrawn.size)
        runBlocking { app.switchAppIcon(IconPresets.byId(IconPresets.DEFAULT)) }
    }

    @Test fun aRemovedWidgetsOptionsAreDeleted() {
        app.widgetOptions.set(11, WidgetOptions(shuffle = true))
        app.widgetOptions.set(12, WidgetOptions(heart = false))
        // Delivered as the launcher's broadcast, so the receiver's goAsync() gets its PendingResult (a direct
        // onDeleted call has none, and Glance's own cleanup then fails on another thread).
        app.sendBroadcast(android.content.Intent(android.appwidget.AppWidgetManager.ACTION_APPWIDGET_DELETED)
            .setComponent(android.content.ComponentName(app, RimelightWidgetLarge::class.java))
            .putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 11))
        settle { app.widgetOptions.all.value.keys == setOf(12) }
        assertEquals(setOf(12), app.widgetOptions.all.value.keys)
    }

    /** A player whose shuffle mode the test sets. */
    private class FakePlayer(items: List<Song>) : SimpleBasePlayer(Looper.getMainLooper()) {
        private val playlist = items.map { s -> MediaItemData.Builder(s.id).setMediaItem(MediaItem.Builder().setMediaId(s.id).build()).setDurationUs(200_000_000).build() }
        var st: State = State.Builder()
            .setAvailableCommands(Player.Commands.Builder().addAllCommands().build())
            .setPlaylist(playlist).setCurrentMediaItemIndex(0)
            .setPlaybackState(Player.STATE_READY)
            .setPlayWhenReady(true, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .build()

        override fun getState(): State = st
        fun set(f: State.Builder.() -> Unit) {
            st = st.buildUpon().apply(f).build()
            invalidateState()
            shadowOf(Looper.getMainLooper()).idle()
        }
        override fun handleSetShuffleModeEnabled(shuffleModeEnabled: Boolean): ListenableFuture<*> = Futures.immediateVoidFuture()
    }

    @Test fun aShuffleChangeIsPostedAndSnapshotted() {
        val songs = FakeServer.album("al1").song
        val player = FakePlayer(songs.take(1))   // one song: shuffle doesn't change "next"
        val posts = mutableListOf<Boolean>()
        player.addListener(WidgetUpdater(player) { p -> posts += WidgetRules.snapshot(p, "k", 0).shuffle })
        player.set { setShuffleModeEnabled(true) }
        player.set { setShuffleModeEnabled(false) }
        // Nothing else changed: no post.
        player.set { setContentPositionMs(30_000) }
        assertEquals(listOf(true, false), posts)
    }
}
