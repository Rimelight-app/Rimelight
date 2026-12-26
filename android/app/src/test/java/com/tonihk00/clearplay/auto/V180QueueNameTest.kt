package com.tonihk00.clearplay.auto

import android.content.ComponentName
import android.content.Intent
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaBrowser
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.player.AutoSource
import com.tonihk00.clearplay.player.PlaybackService
import com.tonihk00.clearplay.player.QueueTitle
import com.tonihk00.clearplay.player.named
import com.tonihk00.clearplay.player.queueItems
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.util.concurrent.TimeUnit

/** 1.8.0 (F2): a playlist gets another name while its songs are the queue: the car's title and the saved queue follow. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180QueueNameTest {
    private val app get() = RuntimeEnvironment.getApplication()
    @After fun forget() { QueueTitle.renames.value = emptyMap() }

    private fun titleOf(items: List<MediaItem>) = QueueTitle.of(false, items.map(QueueTitle::entry))

    @Test fun theNameFollowsAsOftenAsItChanges() {
        val queue = queueItems(FakeServer.songs.takeLast(3), FakeServer.client, null).named("Late drive")
        QueueTitle.renamed("Late drive", "Night drive")
        assertEquals("Night drive", titleOf(queue)); assertEquals("Night drive", QueueTitle.sharedName(queue))
        QueueTitle.renamed("Night drive", "Long drive")
        assertEquals("Long drive", titleOf(queue))
        // Songs that came later carry the new name: still one list.
        assertEquals("Long drive", titleOf(queue + queueItems(FakeServer.songs.take(1), FakeServer.client, null).named("Long drive")))
        QueueTitle.renamed("Long drive", "Late drive")
        assertEquals("Late drive", titleOf(queue))
        // Another list gets the name that is free now: it is called what it is called.
        QueueTitle.renamed("Late drive", "Night drive")
        assertEquals("Late drive", titleOf(queue.named("Late drive")))
        assertNull(QueueTitle.nowCalled(null))
        QueueTitle.renamed("Other", "Else"); assertEquals("not somebody else's", "Late drive", titleOf(queue))
    }

    private fun waitFor(what: String, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + 10_000
        while (!cond()) {
            if (System.currentTimeMillis() > end) throw AssertionError(what)
            shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS); Thread.sleep(2)
        }
    }

    private fun <T> await(f: ListenableFuture<T>): T { waitFor("an answer") { f.isDone }; return f.get() }

    @Test fun theCarsTitleAndTheSavedQueueFollow() {
        val lib = object : MusicLibrary by FakeServer.client {
            override suspend fun playlist(id: String) = Playlist("p1", "Late drive", 3, entry = FakeServer.songs.takeLast(3))
        }
        PlaybackService.sourceForTests = FakeAutoSource().apply { override = AutoSource.Where.Online(lib, FakeServer.client, "Demo") }
        val service = Robolectric.buildService(PlaybackService::class.java).create()
        try {
            val component = ComponentName(app, PlaybackService::class.java)
            val binder = service.get().onBind(Intent(MediaLibraryService.SERVICE_INTERFACE).setComponent(component))
            shadowOf(app).setComponentNameAndServiceForBindServiceForIntent(Intent(MediaLibraryService.SERVICE_INTERFACE).setClassName(app.packageName, component.className), component, binder)
            shadowOf(app).setComponentNameAndServiceForBindService(component, binder)
            val car = await(MediaBrowser.Builder(app, SessionToken(app, component)).buildAsync())
            fun title() = car.playlistMetadata.title?.toString()
            car.setMediaItem(MediaItem.Builder().setMediaId("playlist/p1").build())
            waitFor("the list plays") { car.mediaItemCount == 3 && title() == "Late drive" }
            val file = app.filesDir.resolve("queue.json")
            fun saved() = file.takeIf { it.exists() }?.readText().orEmpty()
            waitFor("saved") { "Late drive" in saved() }
            QueueTitle.renamed("Late drive", "Night drive")
            waitFor("the new title: ${title()}") { title() == "Night drive" }
            waitFor("saved with it") { "Night drive" in saved() && "Late drive" !in saved() }
            car.release()
        } finally {
            runCatching { service.destroy() }
            PlaybackService.sourceForTests = null
            shadowOf(Looper.getMainLooper()).idle()
        }
    }
}
