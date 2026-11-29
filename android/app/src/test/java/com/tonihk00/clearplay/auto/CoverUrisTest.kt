package com.tonihk00.clearplay.auto

import android.net.Uri
import androidx.media3.common.util.UnstableApi
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.AutoAccess
import com.tonihk00.clearplay.player.CoverProvider
import com.tonihk00.clearplay.player.CoverUris
import com.tonihk00.clearplay.player.toMediaItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.6.2 section 3: cover URIs for Android Auto and who may read them. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CoverUrisTest {
    @get:Rule val tmp = TemporaryFolder()

    private val pkg = "com.tonihk00.clearplay.debug"
    private val server = "http://10.0.2.2:4534"
    private val other = "http://old-host:4533"

    private fun roundTrip(coverArt: String, current: String? = server, downloads: Set<String> = emptySet()): CoverUris.Request? {
        val uri = CoverUris.uri(pkg, coverArt, current)
        assertEquals("content", uri.scheme)
        assertEquals("$pkg.covers", uri.authority)
        assertEquals("one path segment for the cover", 2, uri.pathSegments.size)
        assertFalse("no server address in $uri", uri.toString().contains("10.0.2.2") || uri.toString().contains("old-host") || uri.toString().contains("http"))
        // Parsed again from text, as another app would hand it back.
        return CoverUris.parse(Uri.parse(uri.toString()), pkg, current, downloads)
    }

    @Test fun allThreeShapesComeBack() {
        assertEquals(CoverUris.Request("al-5Ab3_67a1b2c3", 300), roundTrip("al-5Ab3_67a1b2c3"))
        // A download from the signed-in server: the plain id (same cache key in Cover.kt's coverRequest).
        assertEquals(CoverUris.Request("al-1", 300), roundTrip("srv:$server|al-1"))
        assertEquals("a download from another server", CoverUris.Request("srv:$other|mf-9.x", 300), roundTrip("srv:$other|mf-9.x", downloads = setOf(other)))
        assertEquals("…also while signed out", CoverUris.Request("srv:$other|mf-9", 300), roundTrip("srv:$other|mf-9", current = null, downloads = setOf(other)))
        assertEquals("phone music", CoverUris.Request("local:123456", 300), roundTrip("local:123456", current = null))
        assertEquals(CoverUris.Request("local:7", 600), CoverUris.parse(CoverUris.uri(pkg, "local:7", null, 600), pkg, null, emptySet()))
    }

    @Test fun slashesAndColonsAreOneSegment() {
        val uri = CoverUris.uri(pkg, "srv:http://a:1/sub/path|id", null)
        assertEquals(2, uri.pathSegments.size)
        assertEquals(CoverUris.Request("srv:http://a:1/sub/path|id", 300), CoverUris.parse(uri, pkg, null, setOf("http://a:1/sub/path")))
        // A literal srv:<base> (not something this app writes) is taken only for a base it knows.
        val literal = Uri.Builder().scheme("content").authority("$pkg.covers").appendPath("300").appendPath("srv:$other|al-1").build()
        assertEquals(CoverUris.Request("srv:$other|al-1", 300), CoverUris.parse(literal, pkg, server, setOf(other)))
    }

    private fun raw(vararg segments: String, authority: String = "$pkg.covers"): Uri =
        Uri.Builder().scheme("content").authority(authority).apply { segments.forEach(::appendPath) }.build()

    @Test fun refusesWhatTheAppWouldNotShow() {
        val foreign = "http://attacker.example"
        assertNull("srv: base neither the server nor a download", CoverUris.parse(raw("300", "srv:$foreign|al-1"), pkg, server, setOf(other)))
        assertNull("hash of an unknown base", CoverUris.parse(raw("300", "srv#${CoverUris.hashOf(foreign)}|al-1"), pkg, server, setOf(other)))
        assertNull("..", CoverUris.parse(raw("300", ".."), pkg, server, emptySet()))
        assertNull("..", CoverUris.parse(raw("300", "srv:$other|../x"), pkg, server, setOf(other)))
        assertNull("other authority", CoverUris.parse(raw("300", "al-1", authority = "com.example.covers"), pkg, server, emptySet()))
        assertNull("release authority from the debug app", CoverUris.parse(raw("300", "al-1", authority = "com.tonihk00.clearplay.covers"), pkg, server, emptySet()))
        assertNull("odd size", CoverUris.parse(raw("301", "al-1"), pkg, server, emptySet()))
        assertNull("extra segment", CoverUris.parse(raw("300", "al", "1"), pkg, server, emptySet()))
        assertNull("server id while signed out", CoverUris.parse(raw("300", "al-1"), pkg, null, emptySet()))
        assertNull("a URL as the id", CoverUris.parse(raw("300", "http://x/y"), pkg, server, emptySet()))
        assertNull("local must be a MediaStore id", CoverUris.parse(raw("300", "local:../../etc"), pkg, server, emptySet()))
        assertNull("not content", CoverUris.parse(Uri.parse("file:///300/al-1"), pkg, server, emptySet()))
        assertNull("too long", CoverUris.parse(raw("300", "a".repeat(129)), pkg, server, emptySet()))
    }

    @Test fun queueItemsCarryTheContentUri() {
        val song = FakeServer.songs.first()
        val item = song.toMediaItem(FakeServer.client, 0, null)
        val art = item.mediaMetadata.artworkUri!!
        assertEquals("content", art.scheme)
        assertTrue(art.authority!!.endsWith(".covers"))
        assertEquals(CoverUris.Request(song.coverArt!!, 300), CoverUris.parse(art, art.authority!!.removeSuffix(".covers"), FakeServer.client.server.baseUrl, emptySet()))
        assertEquals("the app's screens keep using coverArt", song.coverArt, item.mediaMetadata.extras!!.getString("cp.song")!!.let { com.tonihk00.clearplay.data.api.SubsonicClient.json.decodeFromString(Song.serializer(), it) }.coverArt)
    }

    @Test fun whoMayRead() {
        assertTrue(CoverProvider.mayRead("anything", ownUid = true, debuggable = false, connected = emptySet()))
        assertTrue(CoverProvider.mayRead(AutoAccess.AUTO_PACKAGE, ownUid = false, debuggable = false, connected = emptySet()))
        assertTrue(CoverProvider.mayRead("com.android.systemui", ownUid = false, debuggable = false, connected = setOf("com.android.systemui")))
        assertFalse("the shell", CoverProvider.mayRead("com.android.shell", ownUid = false, debuggable = true, connected = emptySet()))
        assertFalse(CoverProvider.mayRead(null, ownUid = false, debuggable = true, connected = emptySet()))
        assertTrue(CoverProvider.mayRead(AutoAccess.TEST_APP_PACKAGE, ownUid = false, debuggable = true, connected = emptySet()))
        assertFalse("test app in a release build", CoverProvider.mayRead(AutoAccess.TEST_APP_PACKAGE, ownUid = false, debuggable = false, connected = emptySet()))
    }

    @Test fun folderIsCappedOldestFirst() {
        val dir = tmp.newFolder("auto-covers")
        val files = (1..5).map { i -> java.io.File(dir, "$i.jpg").apply { writeBytes(ByteArray(1000)); setLastModified(1_000_000L * i) } }
        CoverProvider.trim(dir, keep = files[0], max = 3000)
        assertEquals("the one just written stays even if oldest", listOf("1.jpg", "4.jpg", "5.jpg"), dir.list()!!.sorted())
        assertEquals("file names are hashes", 64, CoverProvider.sha256("300|al-1").length)
    }

    @Test fun systemMediaControlsAndNotificationListenersMayRead() {
        val ctx = org.robolectric.RuntimeEnvironment.getApplication()
        assertFalse(CoverProvider.trustedForMediaControl(ctx, "com.example.wear"))
        android.provider.Settings.Secure.putString(ctx.contentResolver, "enabled_notification_listeners", "com.example.wear/.Listener:com.other/.L")
        assertTrue("an app with notification access (Wear, Bluetooth companions)", CoverProvider.trustedForMediaControl(ctx, "com.example.wear"))
        assertFalse(CoverProvider.trustedForMediaControl(ctx, "com.example.wearx"))
        assertFalse(CoverProvider.trustedForMediaControl(ctx, null))
    }
}
