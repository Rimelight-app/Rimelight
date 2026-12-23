package com.tonihk00.clearplay.auto

import android.content.ComponentName
import android.content.Intent
import android.os.Looper
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaBrowser
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.player.AutoBrowser
import com.tonihk00.clearplay.player.PlaybackService
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ServiceController
import org.robolectric.annotation.Config
import java.util.concurrent.TimeUnit

/**
 * 1.6.3 §2: Android Auto's Home changes while it stays open when the server goes away or comes
 * back. Media3's default onSubscribe asked onGetItem (not answered by this tree), so every
 * subscription was refused and notifyChildrenChanged never reached the car.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AutoHomeRefreshTest {
    private val app = RuntimeEnvironment.getApplication()
    private val source = FakeAutoSource()
    private lateinit var service: ServiceController<PlaybackService>
    private lateinit var browser: MediaBrowser
    private val changed = ArrayList<String>()

    @Before fun connect() {
        PlaybackService.sourceForTests = source
        service = Robolectric.buildService(PlaybackService::class.java).create()
        val component = ComponentName(app, PlaybackService::class.java)
        val binder = service.get().onBind(Intent(MediaLibraryService.SERVICE_INTERFACE).setComponent(component))
        shadowOf(app).setComponentNameAndServiceForBindServiceForIntent(
            Intent(MediaLibraryService.SERVICE_INTERFACE).setClassName(app.packageName, component.className), component, binder,
        )
        shadowOf(app).setComponentNameAndServiceForBindService(component, binder)
        browser = await(
            MediaBrowser.Builder(app, SessionToken(app, component)).setListener(object : MediaBrowser.Listener {
                override fun onChildrenChanged(browser: MediaBrowser, parentId: String, itemCount: Int, params: MediaLibraryService.LibraryParams?) {
                    changed += parentId
                }
            }).buildAsync(),
        )
    }

    @After fun release() {
        runCatching { browser.release() }
        runCatching { service.destroy() }
        PlaybackService.sourceForTests = null
        idle()
    }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    private fun <T> await(f: ListenableFuture<T>, timeoutMs: Long = 10_000): T {
        val end = System.currentTimeMillis() + timeoutMs
        while (!f.isDone) {
            shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS)
            if (System.currentTimeMillis() > end) throw AssertionError("timed out")
            Thread.sleep(2)
        }
        idle()
        return f.get()
    }

    private fun settle() { repeat(20) { shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS); Thread.sleep(2) }; idle() }

    private fun homeIds() = await(browser.getChildren(HOME, 0, Int.MAX_VALUE, null)).value!!.map { it.mediaId }

    @Test fun listsCanBeSubscribedSongsAndActionsCannot() {
        for (id in listOf("root", HOME, "tab/library", "lib/albums", "album/al1", "fav", "list/newest")) {
            assertEquals(id, LibraryResult.RESULT_SUCCESS, await(browser.subscribe(id, null)).resultCode)
        }
        for (id in listOf("song/album/al1/al1-s1", "shuffle", "resume", "msg", "nonsense/x")) {
            assertNotEquals(id, LibraryResult.RESULT_SUCCESS, await(browser.subscribe(id, null)).resultCode)
        }
    }

    @Test fun homeIsToldOncePerReachabilityChange() {
        assertEquals(LibraryResult.RESULT_SUCCESS, await(browser.subscribe(HOME, null)).resultCode)
        assertEquals(listOf("shuffle", "list/newest", "list/recent", "list/frequent"), homeIds())
        settle(); changed.clear()

        // The server goes away: the app's library switches to downloads (AutoSource.changes).
        source.goOffline()
        source.changes.tryEmit(Unit)
        settle()
        assertEquals("one notification for Home", 1, changed.count { it == HOME })
        assertEquals(listOf("msg"), homeIds().take(1))

        changed.clear()
        source.override = null
        source.changes.tryEmit(Unit)
        settle()
        assertEquals(1, changed.count { it == HOME })
        assertEquals(listOf("shuffle", "list/newest", "list/recent", "list/frequent"), homeIds())
    }

    /** 1.8.0 (D6): an open album page has a Start radio row, which goes with the server. */
    @Test fun anOpenAlbumPageIsToldToo() {
        await(browser.subscribe("album/al1", null))
        fun ids() = await(browser.getChildren("album/al1", 0, Int.MAX_VALUE, null)).value!!.map { it.mediaId }
        assertEquals(true, "radio-album/al1" in ids())
        settle(); changed.clear()
        source.downloads = com.tonihk00.clearplay.FakeServer.album("al1").song
        source.goOffline()
        source.changes.tryEmit(Unit)
        settle()
        assertEquals(listOf("album/al1"), changed.filter { it.startsWith("album/") })
        assertEquals(false, "radio-album/al1" in ids())

        await(browser.unsubscribe("album/al1"))
        changed.clear()
        source.changes.tryEmit(Unit)
        settle()
        assertEquals("closed: not told any more", 0, changed.count { it.startsWith("album/") })
    }

    @Test fun theServerIsCheckedOnlyWhileACarShowsHome() {
        val main = shadowOf(Looper.getMainLooper())
        main.idleFor(AutoBrowser.HOME_CHECK_MS * 3, TimeUnit.MILLISECONDS)
        assertEquals("nobody shows Home: no check", 0, source.serverFailures)
        await(browser.subscribe(HOME, null))
        main.idleFor(AutoBrowser.HOME_CHECK_MS + 1_000, TimeUnit.MILLISECONDS); settle()
        assertEquals(1, source.serverFailures)
        main.idleFor(AutoBrowser.HOME_CHECK_MS, TimeUnit.MILLISECONDS); settle()
        assertEquals(2, source.serverFailures)
        await(browser.unsubscribe(HOME))
        main.idleFor(AutoBrowser.HOME_CHECK_MS * 3, TimeUnit.MILLISECONDS); settle()
        assertEquals("unsubscribed: no more checks", 2, source.serverFailures)
    }

    companion object { const val HOME = "tab/home" }
}
