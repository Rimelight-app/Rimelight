package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.media3.exoplayer.offline.Download
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import com.tonihk00.clearplay.data.DownloadState
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.components.coverRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** The app with pictures from its server and an image cache of its own. */
abstract class V180CoverApp : V180App() {
    protected val loader get() = SingletonImageLoader.get(app)
    protected fun covers() = nd.log.filter { it.startsWith("getCoverArt") }.map { it.removePrefix("getCoverArt ") }

    private val picture = HashMap<Int, ByteArray>()

    @OptIn(coil3.annotation.DelicateCoilApi::class)
    @Before fun pictures() {
        // This JVM's apps share the loader's folder; it belongs to this test's app.
        SingletonImageLoader.setUnsafe(app.newImageLoader(app))
        loader.diskCache!!.clear()
        unmetered(true)
        nd.pictures = { _, size ->
            synchronized(picture) {
                picture.getOrPut(minOf(700, size ?: 700)) {
                    java.io.ByteArrayOutputStream().also { Bitmap.createBitmap(minOf(700, size ?: 700), minOf(700, size ?: 700), Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
                }
            }
        }
    }

    protected fun load(art: String, px: Int): Bitmap? {
        val request = ImageRequest.Builder(app).let { coverRequest(app, app.client, art, px)!! }
        val image = run { (loader.execute(request.newBuilder().memoryCachePolicy(coil3.request.CachePolicy.DISABLED).build()) as? SuccessResult)?.image }
        return (image as? coil3.BitmapImage)?.bitmap
    }
}

/** 1.8.0 (E1): covers of downloads are kept with them. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180CoversTest : V180CoverApp() {
    private val dir get() = app.filesDir.resolve("download-covers")
    private val files get() = dir.list().orEmpty().size

    /** [ids] are downloaded, from this server's address. */
    private fun download(vararg ids: String) =
        downloads(ids.associateWith { DownloadState(Download.STATE_COMPLETED, 100f) }, nd.songs.filter { it.id in ids }.map { it.copy(server = url) })

    private fun kept(art: String, base: String = url): File? = app.covers.ofDownloads.file(base, art)

    @Test fun keptWithTheDownloadsAndGoneWithTheLastOneThatUsesThem() {
        signIn()
        download("s1", "s2")
        await("each song's cover and the album's") { files == 3 }
        assertEquals("each asked once, in one size", setOf("id=mf-s1 size=600", "id=mf-s2 size=600", "id=al-al-neon tides size=600"), covers().toSet())
        assertEquals(3, covers().size)
        // Shown in every size from the one file, without the server and without the image cache.
        loader.diskCache!!.clear()
        nd.down = true
        for (px in listOf(150, 300, 600)) for (art in listOf("mf-s1", "al-al-neon tides", "srv:$url|mf-s2")) assertEquals("$art in $px", px, load(art, px)?.width)
        assertEquals("nothing was asked", 3, covers().size)
        assertEquals("nothing went into the image cache", 0L, loader.diskCache!!.size)
        nd.down = false

        download("s2")
        await("the song's own cover went with it") { kept("mf-s1") == null }
        assertEquals("the album's stays for the other song", 2, files)
        assertNotNull(kept("al-al-neon tides"))
        download()
        await("the last one took the rest") { files == 0 }
        assertEquals("from the server again", "id=mf-s1", (coverRequest(app, app.client, "mf-s1", 150)!!.data as String).substringAfter("&").split("&").first { it.startsWith("id=") })
    }

    @Test fun downloadsFromBeforeTakeThemFromTheImageCacheAndLaterFromTheServer() {
        signIn()
        // 1.7.3 had put this one into the image cache.
        assertTrue(run { loader.execute(coverRequest(app, app.client, "mf-s1", 600)!!) } is SuccessResult)
        connection(false)
        val before = covers().size
        download("s1", "s3")
        await("the one from the image cache") { files == 1 }
        assertNotNull(kept("mf-s1"))
        settle()
        assertEquals("nobody was asked", before, covers().size)
        // One of them is an error, sent as "200 OK".
        val good = nd.pictures!!
        nd.pictures = { id, size -> if (id == "mf-s3") null else good(id, size) }
        connection(true)
        await("the others once the server answers") { files == 3 && covers().size >= before + 3 }
        settle()
        assertEquals(before + 3, covers().size)
        assertEquals(null, kept("mf-s3"))
        download("s1", "s2", "s3")
        await("another download's") { kept("mf-s2") != null }
        settle()
        assertEquals("the refused one isn't asked for with every change", before + 4, covers().size)
        nd.pictures = good
        connection(false); connection(true)
        await("but again once the server was gone") { files == 5 }
        assertEquals(before + 5, covers().size)
    }

    @Test fun clearCacheAndAFullCacheLeaveThem() {
        signIn()
        download("s1")
        await("kept") { files == 2 }
        // "Clear cache", and what the cache does by itself when it is full: every entry goes.
        loader.memoryCache?.clear()
        loader.diskCache!!.clear()
        connection(false)
        assertEquals(2, files)
        assertEquals(300, load("al-al-neon tides", 300)?.width)
        assertTrue(coverRequest(app, null, "srv:$url|mf-s1", 150)!!.data is File)
    }

    @Test fun onMobileDataTheyWaitLikeTheDownloads() {
        signIn()
        run { app.settings.update { it.copy(downloadWifiOnly = true) } }
        unmetered(false)
        settle()
        val before = covers().size
        download("s1")
        settle()
        assertEquals(before, covers().size)
        unmetered(true)
        await("on Wi-Fi") { files == 2 }
    }

    @Test fun nothingGoesWhileItIsntKnownWhatIsNeeded() {
        signIn()
        download("s1")
        await("kept") { files == 2 }
        // The app starts again: the covers are found before the downloads are read.
        val again = com.tonihk00.clearplay.data.DownloadCovers(dir)
        assertNotNull("without having looked", again.file(url, "mf-s1"))
        again.open()
        assertNotNull(again.file(url, "mf-s1"))
        // The album's cover is only known to the library: without it, it stays.
        run { again.keep(mapOf(url to setOf("mf-s1")), unsure = setOf(url)) { _, _, _ -> false } }
        assertEquals(2, files)
        run { again.keep(emptyMap(), unsure = null) { _, _, _ -> false } }
        assertEquals(2, files)
        run { again.keep(mapOf(url to setOf("mf-s1")), unsure = emptySet()) { _, _, _ -> false } }
        assertEquals(1, files)
        assertEquals("a half written file is none", 1, dir.also { it.resolve("x-y.part").writeText("x") }.let { com.tonihk00.clearplay.data.DownloadCovers(it).open().size })
    }

    @Test fun oneServerUnderTwoAddresses() {
        signIn()
        download("s1")
        await("kept") { files == 2 }
        // The same account at home and through a VPN: what was downloaded at home has its cover away too.
        val away = url.replace("127.0.0.1", "localhost")
        run { app.servers.saveAndActivate(ServerConfig(away, "toni", "t", "s")) }
        await("the other address") { app.client?.server?.baseUrl == away && app.savedServers.value.size == 2 }
        assertNotNull(kept("al-al-neon tides", away))
        assertTrue(coverRequest(app, app.client, "mf-s1", 300)!!.data is File)
        // Another user's server isn't the same one.
        run { app.servers.saveAndActivate(ServerConfig("http://127.0.0.2:1", "someone", "t", "s")) }
        await("another server") { app.client?.server?.user == "someone" }
        assertEquals(null, kept("mf-s1", "http://127.0.0.2:1"))
        settle()
        assertEquals("the downloads are still there, so are their covers", 2, files)
    }
}
