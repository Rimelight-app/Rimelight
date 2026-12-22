package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.player.ActiveArt
import com.tonihk00.clearplay.player.ActiveArtPlayer
import com.tonihk00.clearplay.player.CoverBitmapLoader
import com.tonihk00.clearplay.player.CoverUris
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowLooper

/** 1.7.3: the system's media card opens the playing song's cover in full; everything else stays small. */
@androidx.media3.common.util.UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class V173ArtTest {
    private val app get() = RuntimeEnvironment.getApplication() as ClearPlayApp
    private val max = 1200
    private var mobile = false
    private val servers = ArrayList<com.sun.net.httpserver.HttpServer>()

    /** Two songs, nothing plays; what the session asks a player for. */
    private class Songs(items: List<MediaItem>) : SimpleBasePlayer(Looper.getMainLooper()) {
        private var at = 0
        private val list = items.map { MediaItemData.Builder(it.mediaId).setMediaItem(it).setMediaMetadata(it.mediaMetadata).build() }
        override fun getState(): State = State.Builder()
            .setAvailableCommands(Player.Commands.Builder().addAllCommands().build())
            .setPlaylist(list).setCurrentMediaItemIndex(at).build()
        override fun handleSeek(mediaItemIndex: Int, positionMs: Long, seekCommand: Int): ListenableFuture<*> {
            at = mediaItemIndex
            return Futures.immediateVoidFuture()
        }
    }

    @OptIn(coil3.annotation.DelicateCoilApi::class)
    @Before fun clean() {
        ActiveArt.clear(app)
        coil3.SingletonImageLoader.setUnsafe(app.newImageLoader(app))
    }
    @After fun stop() { servers.forEach { it.stop(0) } }

    private fun server(px: Int, format: Bitmap.CompressFormat = Bitmap.CompressFormat.PNG, original: ByteArray? = null, originals: () -> Boolean = { true }): Pair<SubsonicClient, MutableList<String>> {
        val asked = java.util.Collections.synchronizedList(ArrayList<String>())
        val http = com.sun.net.httpserver.HttpServer.create(java.net.InetSocketAddress("127.0.0.1", 0), 0)
        http.createContext("/rest/getCoverArt") { x ->
            val size = Regex("size=(\\d+)").find(x.requestURI.query)?.groupValues?.get(1)?.toInt()
            asked += size?.toString() ?: "original"
            if (size == null && !originals()) { x.sendResponseHeaders(500, -1); x.close(); return@createContext }
            val side = minOf(px, size ?: px)
            val out = java.io.ByteArrayOutputStream()
            if (size == null && original != null) out.write(original)
            else Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888).compress(format, 100, out)
            x.sendResponseHeaders(200, out.size().toLong())
            x.responseBody.use { it.write(out.toByteArray()) }
        }
        http.start(); servers += http
        return SubsonicClient(ServerConfig("http://127.0.0.1:${http.address.port}", "demo", "t", "s"), HttpClient(MockEngine { respond("{}") })) to asked
    }

    private fun use(c: SubsonicClient) {
        ClearPlayApp::class.java.getDeclaredField("session").apply { isAccessible = true }.set(app, MutableStateFlow<Session>(Session.Active(c)))
        @Suppress("UNCHECKED_CAST")
        (com.tonihk00.clearplay.data.ConnectionMonitor::class.java.getDeclaredField("_online").apply { isAccessible = true }.get(app.connection) as MutableStateFlow<Boolean>).value = true
    }

    private fun item(c: SubsonicClient, art: String) = MediaItem.Builder().setMediaId("song-$art").setMediaMetadata(
        MediaMetadata.Builder().setTitle(art).setArtworkUri(CoverUris.uri(app.packageName, art, c.server.baseUrl)).build()).build()

    private fun player(vararg items: MediaItem) = ActiveArtPlayer(Songs(items.toList()))
    private fun loader(p: ActiveArtPlayer) = CoverBitmapLoader(app, CoroutineScope(SupervisorJob() + Dispatchers.Main), max, p::show) { mobile }

    private fun until(what: String, ok: () -> Boolean) {
        val end = System.nanoTime() + 15_000_000_000
        while (!ok()) { assertTrue(what, System.nanoTime() < end); ShadowLooper.idleMainLooper(); Thread.sleep(10) }
    }

    private fun provider() = Robolectric.setupContentProvider(com.tonihk00.clearplay.player.CoverProvider::class.java, CoverUris.authority(app.packageName))
    private fun size(uri: Uri): Int = provider().openFile(uri, "r").use { fd ->
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFileDescriptor(fd.fileDescriptor, null, o); o.outWidth
    }
    private fun sharp(u: Uri?) = u?.pathSegments?.firstOrNull() == "now"

    @Test fun theSystemsUriOpensTheSameImageAsTheBitmap() {
        val (c, asked) = server(px = max + 500); use(c)
        val p = player(item(c, "a"), item(c, "b")); val l = loader(p)
        val heard = ArrayList<Uri?>()
        p.addListener(object : Player.Listener { override fun onMediaMetadataChanged(m: MediaMetadata) { heard += m.artworkUri } })
        val own = p.mediaMetadata
        val first = l.loadBitmapFromMetadata(own)!!
        until("sharp URI") { sharp(p.mediaMetadata.artworkUri) }
        assertEquals(max, first.get().width)
        assertEquals("too large to hand over as it is: the same size as the bitmap", max, size(p.mediaMetadata.artworkUri!!))
        assertEquals("told once", listOf(p.mediaMetadata.artworkUri), heard)
        assertEquals("nothing but the artwork changed", own, p.mediaMetadata.buildUpon().setArtworkUri(own.artworkUri).build())
        assertTrue("one load for both", first === l.loadBitmapFromMetadata(p.mediaMetadata) && first === l.loadBitmap(p.mediaMetadata.artworkUri!!))
        assertEquals(listOf("original"), asked.toList())
        // The queue keeps its small covers.
        assertEquals(own.artworkUri, p.currentMediaItem!!.mediaMetadata.artworkUri)
        assertEquals(300, size(own.artworkUri!!))
    }

    @Test fun anOriginalThatFitsIsHandedOverUntouched() {
        val (c, _) = server(px = 420); use(c)
        val p = player(item(c, "a")); loader(p).loadBitmapFromMetadata(p.mediaMetadata)
        until("sharp URI") { sharp(p.mediaMetadata.artworkUri) }
        assertEquals("not enlarged", 420, size(p.mediaMetadata.artworkUri!!))
        assertEquals("image/png", provider().getType(p.mediaMetadata.artworkUri!!))
    }

    @Test fun skippingQuicklyNeverShowsAnotherSongsCover() {
        val (c, _) = server(px = 700); use(c)
        val p = player(item(c, "a"), item(c, "b")); val l = loader(p)
        l.loadBitmapFromMetadata(p.mediaMetadata)
        p.seekTo(1, 0); val b = l.loadBitmapFromMetadata(p.mediaMetadata)!!
        assertEquals("until b is ready, its own small cover", CoverUris.uri(app.packageName, "b", c.server.baseUrl), p.mediaMetadata.artworkUri)
        until("b") { b.isDone && sharp(p.mediaMetadata.artworkUri) }
        val ofB = p.mediaMetadata.artworkUri
        p.seekTo(0, 0)
        assertEquals("b's cover is not a's", CoverUris.uri(app.packageName, "a", c.server.baseUrl), p.mediaMetadata.artworkUri)
        l.loadBitmapFromMetadata(p.mediaMetadata)
        until("a") { sharp(p.mediaMetadata.artworkUri) }
        assertNotEquals(ofB, p.mediaMetadata.artworkUri)
    }

    @Test fun theSameIdOnAnotherServerIsAnotherCover() {
        val (one, _) = server(px = 500); val (two, asked) = server(px = 800); use(one)
        val p = player(item(one, "a")); val l = loader(p)
        l.loadBitmapFromMetadata(p.mediaMetadata)
        until("one") { sharp(p.mediaMetadata.artworkUri) }
        val old = p.mediaMetadata.artworkUri!!
        use(two); p.show(null, null); ActiveArt.clear(app)
        assertThrows(java.io.FileNotFoundException::class.java) { provider().openFile(old, "r") }
        l.loadBitmapFromMetadata(p.mediaMetadata)
        until("two") { sharp(p.mediaMetadata.artworkUri) }
        assertEquals(800, size(p.mediaMetadata.artworkUri!!))
        assertEquals(listOf("original"), asked.toList())
    }

    @Test fun aSmallCoverIsReplacedOnceTheServerAnswers() {
        var up = false
        val (c, _) = server(px = 900, originals = { up }); use(c)
        val p = player(item(c, "a")); val l = loader(p)
        l.loadBitmapFromMetadata(p.mediaMetadata)
        until("small") { sharp(p.mediaMetadata.artworkUri) }
        val small = p.mediaMetadata.artworkUri!!
        assertEquals(600, size(small))
        up = true
        l.retrySmall()
        assertNotNull("the shown one still answers meanwhile", l.loadBitmapFromMetadata(p.mediaMetadata))
        until("full") { p.mediaMetadata.artworkUri != small }
        assertEquals(900, size(p.mediaMetadata.artworkUri!!))
    }

    @Test fun aTurnedPhotoIsHandedOverTheRightWayUp() {
        val f = java.io.File.createTempFile("turned", ".jpg")
        f.outputStream().use { Bitmap.createBitmap(500, 300, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.JPEG, 95, it) }
        android.media.ExifInterface(f.path).apply { setAttribute(android.media.ExifInterface.TAG_ORIENTATION, "6"); saveAttributes() }
        val (c, _) = server(px = 500, original = f.readBytes()); use(c)
        val p = player(item(c, "a")); val b = loader(p).loadBitmapFromMetadata(p.mediaMetadata)!!
        until("sharp URI") { sharp(p.mediaMetadata.artworkUri) }
        assertEquals("as the app shows it", 300 to 500, b.get().width to b.get().height)
        assertEquals("not every reader follows the camera's note", 300, size(p.mediaMetadata.artworkUri!!))
    }

    @Test fun onMobileDataBothRoutesGetTheResizedCopy() {
        mobile = true
        val (c, asked) = server(px = 3000); use(c)
        val p = player(item(c, "a")); val b = loader(p).loadBitmapFromMetadata(p.mediaMetadata)!!
        until("sharp URI") { sharp(p.mediaMetadata.artworkUri) }
        assertEquals(max, b.get().width)
        assertEquals(max, size(p.mediaMetadata.artworkUri!!))
        assertEquals("never the original", listOf("$max"), asked.toList())
    }

    @Test @Config(shadows = [Embedded::class]) fun aPhoneSongsOwnPictureIsUsed() {
        val out = java.io.ByteArrayOutputStream()
        Bitmap.createBitmap(1000, 1000, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, out)
        Embedded.picture = out.toByteArray()
        val (c, asked) = server(px = 100); use(c)
        val p = player(item(c, com.tonihk00.clearplay.data.api.Song.LOCAL_PREFIX + "7"))
        val b = loader(p).loadBitmapFromMetadata(p.mediaMetadata)!!
        until("sharp URI") { sharp(p.mediaMetadata.artworkUri) }
        assertEquals(1000, b.get().width)
        assertEquals(1000, size(p.mediaMetadata.artworkUri!!))
        assertEquals("the server has nothing to do with it", emptyList<String>(), asked.toList())
    }

    @Test fun readersAtTheSameTimeAllGetTheWholeCover() {
        val (c, asked) = server(px = 900); use(c)
        val p = player(item(c, "a")); loader(p).loadBitmapFromMetadata(p.mediaMetadata)
        until("sharp URI") { sharp(p.mediaMetadata.artworkUri) }
        val uri = p.mediaMetadata.artworkUri!!
        val whole = provider().openFile(uri, "r").use { it.statSize }
        val provider = provider()
        val pool = java.util.concurrent.Executors.newFixedThreadPool(8)
        try {
            val sizes = (1..24).map { pool.submit(java.util.concurrent.Callable { provider.openFile(uri, "r").use { it.statSize } }) }.map { it.get() }
            assertEquals(List(24) { whole }, sizes)
        } finally { pool.shutdownNow() }
        assertEquals(listOf("original"), asked.toList())
    }

    @Test fun anotherAppIsRefused() {
        val (c, _) = server(px = 900); use(c)
        val p = player(item(c, "a")); loader(p).loadBitmapFromMetadata(p.mediaMetadata)
        until("sharp URI") { sharp(p.mediaMetadata.artworkUri) }
        val provider = provider()
        org.robolectric.Shadows.shadowOf(provider as android.content.ContentProvider).setCallingPackage("com.example.other")
        org.robolectric.shadows.ShadowBinder.setCallingUid(android.os.Process.myUid() + 1)
        try {
            assertThrows(SecurityException::class.java) { provider.openFile(p.mediaMetadata.artworkUri!!, "r") }
        } finally { org.robolectric.shadows.ShadowBinder.reset() }
    }

    /** Through a real session: controllers are told once, and playback, queue and position stay. */
    @Test fun aControllerSeesTheSharpCoverAndNothingElseChange() {
        val (c, _) = server(px = 900); use(c)
        val p = player(item(c, "a"), item(c, "b"))
        val session = androidx.media3.session.MediaSession.Builder(app, p).setId("v173-art").setBitmapLoader(loader(p)).build()
        try {
            val future = androidx.media3.session.MediaController.Builder(app, session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync()
            until("connected") { future.isDone }
            val controller = future.get()
            val heard = ArrayList<Uri?>(); val other = ArrayList<String>()
            controller.addListener(object : Player.Listener {
                override fun onMediaMetadataChanged(m: MediaMetadata) { heard += m.artworkUri }
                override fun onMediaItemTransition(i: MediaItem?, reason: Int) { other += "transition" }
                override fun onTimelineChanged(t: androidx.media3.common.Timeline, reason: Int) { other += "timeline" }
                override fun onPositionDiscontinuity(a: Player.PositionInfo, b: Player.PositionInfo, reason: Int) { other += "jump" }
                override fun onPlaybackStateChanged(state: Int) { other += "state" }
            })
            until("sharp URI") { sharp(controller.mediaMetadata.artworkUri) }
            ShadowLooper.idleMainLooper()
            assertEquals("told once", listOf(controller.mediaMetadata.artworkUri), heard)
            assertEquals(emptyList<String>(), other)
            assertEquals(900, size(controller.mediaMetadata.artworkUri!!))
            assertEquals("the queue keeps its small cover", 300, size(controller.getMediaItemAt(0).mediaMetadata.artworkUri!!))
            controller.release()
        } finally { session.release() }
    }

    @Test fun onlyKnownNamesOpen() {
        val authority = CoverUris.authority(app.packageName)
        for (path in listOf("now/${"0".repeat(64)}", "now/../covers", "now/x", "now/${"0".repeat(64)}/x"))
            assertNull(path, ActiveArt.find(Uri.parse("content://$authority/$path"), app.packageName))
        assertNull(ActiveArt.find(Uri.parse("content://other/now/${"0".repeat(64)}"), app.packageName))
    }

    /** A phone song with a picture in its file (Robolectric reads no media files). */
    @org.robolectric.annotation.Implements(android.media.MediaMetadataRetriever::class)
    class Embedded {
        @org.robolectric.annotation.Implementation fun setDataSource(context: android.content.Context, uri: Uri) = Unit
        @org.robolectric.annotation.Implementation fun getEmbeddedPicture(): ByteArray? = picture
        @org.robolectric.annotation.Implementation fun release() = Unit
        companion object { var picture: ByteArray? = null }
    }

    @Test fun oldCoversAreDropped() {
        val b = Bitmap.createBitmap(8, 8, Bitmap.Config.ARGB_8888)
        val uris = (0..5).map { ActiveArt.publish(app, "k$it", b, null, max)!! }
        assertEquals(3, java.io.File(app.cacheDir, ActiveArt.DIR).listFiles()!!.size)
        assertNull(ActiveArt.find(uris[0], app.packageName))
        assertNotNull(ActiveArt.find(uris[5], app.packageName))
        assertEquals("same cover, same name", uris[5], ActiveArt.publish(app, "k5", b, null, max))
    }
}
