package com.tonihk00.clearplay.auto

import android.content.ComponentName
import android.content.Intent
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaBrowser
import androidx.media3.session.MediaConstants
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.SessionToken
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.player.PlaybackService
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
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
 * 1.6.2: a Media3 MediaBrowser against the real PlaybackService (in-process binder), with the
 * car's tree reading FakeServer through [FakeAutoSource].
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AutoServiceTest {
    private val app = RuntimeEnvironment.getApplication()
    private val source = FakeAutoSource()
    private lateinit var service: ServiceController<PlaybackService>
    private lateinit var browser: MediaBrowser

    @Before fun connect() {
        PlaybackService.sourceForTests = source
        service = Robolectric.buildService(PlaybackService::class.java).create()
        val component = ComponentName(app, PlaybackService::class.java)
        val binder = service.get().onBind(Intent(MediaLibraryService.SERVICE_INTERFACE).setComponent(component))
        shadowOf(app).setComponentNameAndServiceForBindServiceForIntent(
            Intent(MediaLibraryService.SERVICE_INTERFACE).setClassName(app.packageName, component.className), component, binder,
        )
        shadowOf(app).setComponentNameAndServiceForBindService(component, binder)
        browser = await(MediaBrowser.Builder(app, SessionToken(app, component)).buildAsync())
    }

    @After fun release() {
        runCatching { browser.release() }
        runCatching { service.destroy() }
        PlaybackService.sourceForTests = null
        idle()
    }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    /** Waits for [f], letting the main looper and the loaders' threads run. */
    fun <T> await(f: ListenableFuture<T>, timeoutMs: Long = 10_000): T {
        val end = System.currentTimeMillis() + timeoutMs
        while (!f.isDone) {
            shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS)
            if (System.currentTimeMillis() > end) throw AssertionError("timed out")
            Thread.sleep(2)
        }
        idle()
        return f.get()
    }

    private val autoHints = LibraryParams.Builder().setExtras(android.os.Bundle().apply { putInt(MediaConstants.EXTRAS_KEY_ROOT_CHILDREN_LIMIT, 4) }).build()

    fun children(id: String): LibraryResult<ImmutableList<MediaItem>> = await(browser.getChildren(id, 0, Int.MAX_VALUE, null))

    fun titles(id: String) = children(id).value!!.map { it.mediaMetadata.title.toString() }

    @Test fun rootTabsAlbumSongs() {
        val root = await(browser.getLibraryRoot(autoHints))
        assertEquals(LibraryResult.RESULT_SUCCESS, root.resultCode)
        assertEquals("root", root.value!!.mediaId)
        val tabs = children("root").value!!
        assertEquals(listOf("tab/home", "tab/library", "tab/playlists", "tab/downloads"), tabs.map { it.mediaId })
        assertTrue(tabs.all { it.mediaMetadata.isBrowsable == true && it.mediaMetadata.artworkUri.toString().startsWith("android.resource://") })
        assertEquals(listOf("Shuffle library", "Recently added", "Recently played", "Most played"), titles("tab/home"))
        assertEquals(listOf("Albums A–Z", "Artists A–Z", "Favourite songs"), titles("tab/library"))
        val albums = children("lib/albums").value!!
        assertEquals(listOf("Field Notes", "Neon Tides", "Paper Moons", "Static Bloom"), albums.map { it.mediaMetadata.title.toString() })
        assertTrue("covers through the provider", albums.all { it.mediaMetadata.artworkUri!!.toString().startsWith("content://${app.packageName}.covers/300/") })
        val songs = children("album/al1").value!!
        assertEquals("shuffle-album/al1", songs.first().mediaId)
        // 1.6.5 §4: a server album online has "Start radio" under "Shuffle".
        assertEquals("radio-album/al1", songs[1].mediaId)
        assertEquals("song/album/al1/al1-s3", songs[4].mediaId)
        assertEquals("Glass Harbour", songs[4].mediaMetadata.title.toString())
        assertEquals(listOf("Late drive", "Sunday"), titles("tab/playlists"))
    }

    @Test fun playingTheThirdSongOfAnAlbumPlaysTheAlbumFromThere() {
        children("album/al1")
        browser.setMediaItem(MediaItem.Builder().setMediaId("song/album/al1/al1-s3").build())
        browser.prepare()
        val end = System.currentTimeMillis() + 10_000
        while (browser.mediaItemCount != 7 && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS); Thread.sleep(2) }
        assertEquals(7, browser.mediaItemCount)
        assertEquals(2, browser.currentMediaItemIndex)
        assertEquals("al1-s3", browser.currentMediaItem!!.mediaId)
        assertEquals(listOf("al1-s1", "al1-s2", "al1-s3"), (0 until 3).map { browser.getMediaItemAt(it).mediaId })
        assertTrue("covers through the provider", browser.currentMediaItem!!.mediaMetadata.artworkUri.toString().startsWith("content://"))
    }

    /** 1.6.5 §4: an album's "Start radio" row, played through the session like the car does it. */
    @Test fun startRadioFromAnAlbumPlaysARadioQueueWithSimilarMusicOn() {
        run {
            val rows = children("album/al1").value!!
            assertEquals("radio-album/al1", rows[1].mediaId)
            assertEquals("Start radio", rows[1].mediaMetadata.title.toString())
            assertTrue(rows[1].mediaMetadata.isPlayable == true && rows[1].mediaMetadata.isBrowsable == false)
            assertTrue(rows[1].mediaMetadata.artworkUri.toString().startsWith("android.resource://"))
            browser.setMediaItem(MediaItem.Builder().setMediaId("radio-album/al1").build())
            browser.prepare()
            val radio = FakeServer.songs.filter { it.albumId != "al1" }.map { it.id }
            val end = System.currentTimeMillis() + 10_000
            while ((browser.mediaItemCount != radio.size || browser.playlistMetadata.title == null) && System.currentTimeMillis() < end) {
                shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS); Thread.sleep(2)
            }
            assertEquals(radio, (0 until browser.mediaItemCount).map { browser.getMediaItemAt(it).mediaId })
            assertEquals("Radio: Neon Tides", browser.playlistMetadata.title.toString())
            // Through AutoSource.similarOn: in the app, the same settings update as the app's own Start radio.
            assertEquals("Keep playing similar music turned on", 1, source.similarTurnedOn)
        }
    }

    @Test fun recentRootIsTheSavedSongFromDiskOnly() {
        var requests = 0
        source.client = FakeServer.faultyClient { _, _ -> requests++; 500 to "down" }
        val root = await(browser.getLibraryRoot(LibraryParams.Builder().setRecent(true).build()))
        assertEquals("recent", root.value!!.mediaId)
        assertTrue(root.params!!.isRecent)
        val empty = children("recent")
        assertEquals("nothing saved: an empty list, not an error", LibraryResult.RESULT_SUCCESS, empty.resultCode)
        assertTrue(empty.value!!.isEmpty())
        val songs = FakeServer.album("al2").song
        source.saved = com.tonihk00.clearplay.player.SavedPlayback("demo@http://demo.local", songs, 3, 12_000)
        val one = children("recent").value!!
        assertEquals(listOf("resume"), one.map { it.mediaId })
        assertEquals("Kites", one.single().mediaMetadata.title.toString())
        assertEquals("The Quiet Hours", one.single().mediaMetadata.subtitle.toString())
        assertTrue(one.single().mediaMetadata.isPlayable == true)
        assertEquals("content://${app.packageName}.covers/300/al2", one.single().mediaMetadata.artworkUri.toString())
        source.signOut()
        source.saved = null
        assertEquals(LibraryResult.RESULT_SUCCESS, children("recent").resultCode)
        assertEquals("no network", 0, requests)
    }

    @Test fun searchReturnsGroups() {
        assertEquals(LibraryResult.RESULT_SUCCESS, await(browser.search("glass", null)).resultCode)
        val found = await(browser.getSearchResult("glass", 0, 100, null)).value!!
        val groups = found.map { it.mediaMetadata.extras!!.getString(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_GROUP_TITLE) }
        assertEquals(listOf("Songs", "Albums", "Artists"), groups.distinct())
        assertEquals(9, groups.count { it == "Songs" })
        assertTrue(found.first().mediaId.startsWith("song/search-album/al1/"))
        assertEquals("album/al4", found.first { it.mediaMetadata.title.toString() == "Static Bloom" }.mediaId)
        assertEquals("artist/ar-1", found.last().mediaId)
    }

    @Test fun signedOutListsAnswerTheSignInError() {
        source.signOut()
        val root = await(browser.getLibraryRoot(autoHints))
        assertEquals("the root still answers (a failed root would disconnect a legacy browser)", LibraryResult.RESULT_SUCCESS, root.resultCode)
        for (id in listOf("root", "tab/home", "tab/downloads", "album/al1")) {
            val r = children(id)
            assertEquals(id, androidx.media3.session.SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED, r.resultCode)
            assertEquals("Open Rimelight on your phone to sign in", r.sessionError!!.message)
        }
    }

    @Test fun serverDownCantReachButDownloadsStillListed() {
        source.downloads = FakeServer.album("al3").song.map { it.copy(server = "http://demo.local") }
        source.client = FakeServer.faultyClient { _, _ -> 503 to "down" }
        val playlists = children("tab/playlists")
        assertEquals(androidx.media3.session.SessionError.ERROR_IO, playlists.resultCode)
        assertEquals("Can't reach Demo server. Downloads still work.", playlists.sessionError!!.message)
        assertTrue("the app is asked to check the server", source.serverFailures > 0)
        assertEquals(androidx.media3.session.SessionError.ERROR_IO, children("lib/albums").resultCode)
        assertEquals(listOf("Field Notes"), titles("tab/downloads"))
        assertEquals(listOf("shuffle-album/al3", "song/dl-album/al3/al3-s1"), children("dl-album/al3").value!!.take(2).map { it.mediaId })
        // Once the app knows the server is unreachable (offline library):
        source.goOffline()
        browser.release(); browser = await(MediaBrowser.Builder(app, SessionToken(app, ComponentName(app, PlaybackService::class.java))).buildAsync())
        val home = children("tab/home").value!!
        assertEquals("Can't reach Demo server.", home.first().mediaMetadata.title.toString())
        assertEquals("msg", home.first().mediaId)
        assertEquals(listOf("msg", "shuffle"), home.map { it.mediaId })
        assertEquals(listOf("msg"), children("tab/library").value!!.map { it.mediaId })
        assertEquals(listOf("Field Notes"), titles("tab/downloads"))
        browser.setMediaItem(MediaItem.Builder().setMediaId("song/dl-album/al3/al3-s2").build())
        val end = System.currentTimeMillis() + 10_000
        while (browser.mediaItemCount != 5 && System.currentTimeMillis() < end) { shadowOf(Looper.getMainLooper()).idleFor(10, TimeUnit.MILLISECONDS); Thread.sleep(2) }
        assertEquals("a download plays offline, its album from that song", 1, browser.currentMediaItemIndex)
    }
}
