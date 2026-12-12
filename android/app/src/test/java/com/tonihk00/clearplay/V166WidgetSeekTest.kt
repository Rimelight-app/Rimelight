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

/** 1.6.6 §1.5 (b): a seek redraws the widget (the Large size's position and progress line). */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "xxhdpi")
class V166WidgetSeekTest {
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

    // ---------------------------------------------------------------------------------- (b) a seek

    private class SeekPlayer(items: List<Song>) : SimpleBasePlayer(Looper.getMainLooper()) {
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
        }
        override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
            st = st.buildUpon().setCurrentMediaItemIndex(mediaItemIndex).setContentPositionMs(positionMs).build()
            return Futures.immediateVoidFuture()
        }
        override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> = Futures.immediateVoidFuture()
    }

    @Test fun aSeekRedrawsTheWidgetOnce() {
        val player = SeekPlayer(songs)
        val positions = mutableListOf<Long>()
        val updater = WidgetUpdater(player) { positions += it.currentPosition }
        player.addListener(updater)
        player.seekTo(150_000)
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("one update, with the new position", listOf(150_000L), positions)
        // Position ticks without a seek still don't redraw.
        player.set { setContentPositionMs(151_000) }
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(1, updater.updates)
    }
}
