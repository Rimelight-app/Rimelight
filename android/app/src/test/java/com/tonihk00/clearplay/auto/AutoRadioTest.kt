package com.tonihk00.clearplay.auto

import androidx.media3.common.util.UnstableApi
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.AutoBrowser
import com.tonihk00.clearplay.player.AutoId
import com.tonihk00.clearplay.player.AutoIds
import com.tonihk00.clearplay.player.AutoNode
import com.tonihk00.clearplay.player.AutoPlay
import com.tonihk00.clearplay.player.AutoTree
import com.tonihk00.clearplay.player.AutoTree.Mode
import com.tonihk00.clearplay.player.Radio
import com.tonihk00.clearplay.player.SimilarSource
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** 1.6.5 §4: Start radio from an album or an artist in Android Auto. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AutoRadioTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    private val source = FakeAutoSource()
    private val browser = AutoBrowser(RuntimeEnvironment.getApplication(), scope, source)
    private val modes = ArrayList<String>()
    private var similarOn = 0
    private val play = AutoPlay(
        source, browser,
        setEndless = { modes += "endless=$it" },
        setShuffle = { modes += "shuffle=$it" },
        resume = { null },
        afterSet = { it() },
        similarOn = { similarOn++ },
    )

    @After fun stop() = scope.cancel()

    // ---- ids

    @Test fun radioIdsRoundTrip() {
        for (raw in listOf("al1", "a/b c:ü?&=%", "local-album:12", "song:x/y", "Нощна смяна")) {
            for (id in listOf(AutoId.RadioAlbum(raw), AutoId.RadioArtist(raw))) {
                val enc = AutoIds.encode(id)
                assertEquals(1, enc.count { it == '/' })
                assertEquals(id, AutoIds.parse(enc))
            }
        }
        assertEquals("radio-album/al-1", AutoIds.encode(AutoId.RadioAlbum("al-1")))
        assertEquals("radio-artist/ar%201", AutoIds.encode(AutoId.RadioArtist("ar 1")))
        for (bad in listOf("radio-album", "radio-album/", "radio-artist", "radio-artist/a/b", "radio-album/%zz", "radio-song/x", "radio-album/a/")) {
            assertNull(bad, AutoIds.parse(bad))
        }
    }

    // ---- rows

    private val album = Album("al1", "Neon Tides", song = (1..3).map { Song("s$it", "T$it", albumId = "al1") })
    private val artist = Artist("ar1", "Mira Vale", album = listOf(Album("al1", "Neon Tides"), Album("al2", "Paper Moons")))

    @Test fun albumHasStartRadioUnderShuffleOnlineOnly() {
        val rows = AutoTree.albumSongs(album, radio = AutoTree.radioOffered(Mode.Online, album.id))
        assertEquals(AutoId.ShuffleAlbum("al1"), rows[0].id)
        assertEquals(AutoId.RadioAlbum("al1"), rows[1].id)
        assertEquals("Start radio", rows[1].title)
        assertEquals("Neon Tides", rows[1].subtitle)
        assertEquals(AutoNode.Kind.Action, rows[1].kind)
        assertEquals(AutoNode.Icon.Radio, rows[1].icon)
        assertTrue(rows[1].playable && !rows[1].browsable)
        assertEquals(listOf("s1", "s2", "s3"), rows.drop(2).map { (it.id as AutoId.Song).songId })
        // Not offline, not with music on this phone only, not for phone music, not in Downloads.
        for (mode in listOf(Mode.Offline, Mode.Local)) {
            assertFalse(mode.name, AutoTree.albumSongs(album, radio = AutoTree.radioOffered(mode, album.id)).any { it.id is AutoId.RadioAlbum })
        }
        assertFalse(AutoTree.radioOffered(Mode.Online, "local-album:7"))
        assertFalse(AutoTree.radioOffered(Mode.Online, "local-artist:7"))
        assertFalse(AutoTree.radioOffered(Mode.Online, "local:7"))
        assertFalse("Downloads", AutoTree.albumSongs(album, downloaded = true, radio = true).any { it.id is AutoId.RadioAlbum })
    }

    @Test fun artistHasStartRadioFirstOnlineOnly() {
        val rows = AutoTree.artistAlbums(artist, radio = AutoTree.radioOffered(Mode.Online, artist.id))
        assertEquals(AutoId.RadioArtist("ar1"), rows[0].id)
        assertEquals("Start radio", rows[0].title)
        assertEquals("Mira Vale", rows[0].subtitle)
        assertEquals(AutoNode.Icon.Radio, rows[0].icon)
        assertEquals(listOf(AutoId.Album("al1"), AutoId.Album("al2")), rows.drop(1).map { it.id })
        for (mode in listOf(Mode.Offline, Mode.Local)) {
            assertEquals(mode.name, listOf(AutoId.Album("al1"), AutoId.Album("al2")), AutoTree.artistAlbums(artist, radio = AutoTree.radioOffered(mode, artist.id)).map { it.id })
        }
    }

    @Test fun browserShowsTheRowsOnlineAndNotOffline() = runBlocking {
        val online = browser.loaded(AutoId.Album("al1"), source.where())!!.nodes
        assertEquals(listOf("shuffle-album/al1", "radio-album/al1"), online.take(2).map { AutoIds.encode(it.id) })
        val artistId = FakeServer.album("al1").artistId!!
        assertEquals(AutoId.RadioArtist(artistId), browser.loaded(AutoId.Artist(artistId), source.where())!!.nodes.first().id)
        browser.invalidate()
        source.downloads = FakeServer.album("al1").song.map { it.copy(server = "http://demo.local") }
        source.goOffline()
        val offline = browser.loaded(AutoId.Album("al1"), source.where())?.nodes.orEmpty()
        assertFalse(offline.any { it.id is AutoId.RadioAlbum })
        val dl = browser.loaded(AutoId.DownloadedAlbum("al1"), source.where())?.nodes.orEmpty()
        assertFalse(dl.any { it.id is AutoId.RadioAlbum })
    }

    // ---- playing it

    private class FakeSimilar(val songs: List<Song>, val fail: Boolean = false, val hang: Boolean = false) : SimilarSource {
        val calls = ArrayList<String>()
        override suspend fun similarSongs(id: String, count: Int): List<Song> = answer("similar:$id:$count")
        override suspend fun similarSongs2(artistId: String, count: Int): List<Song> = answer("similar2:$artistId:$count")
        override suspend fun randomSongs(size: Int, genre: String?): List<Song> = error("not used")
        private suspend fun answer(call: String): List<Song> {
            calls += call
            if (hang) kotlinx.coroutines.delay(60_000)
            if (fail) error("down")
            return songs
        }
    }

    private val others = FakeServer.songs.filter { it.albumId != "al1" }

    @Test fun albumRadioPlan() = runBlocking {
        val sim = FakeSimilar(others.take(5))
        source.similarOverride = sim
        // The name comes from the album page the row was on (no extra call).
        browser.loaded(AutoId.Album("al1"), source.where())
        val p = play.plan("radio-album/al1")!!
        assertEquals(listOf("similar:al1:50"), sim.calls)
        assertEquals(others.take(5).map { it.id }, p.songs.map { it.id })
        assertEquals(0, p.index)
        assertEquals("Radio: Neon Tides", p.queue)
        assertTrue(p.similarMusic)
        assertFalse(p.shuffle || p.endless)
        assertEquals("similar music turned on once", 1, similarOn)
        val items = play.apply(p)
        assertEquals("radio ends shuffle library", listOf("endless=false", "shuffle=false"), modes)
        assertEquals(5, items.mediaItems.size)
    }

    @Test fun artistRadioPlanNamesTheArtistByOneServerCallWhenNotCached() = runBlocking {
        val sim = FakeSimilar(others.take(4))
        source.similarOverride = sim
        val artistId = FakeServer.album("al1").artistId!!
        val p = play.plan(AutoIds.encode(AutoId.RadioArtist(artistId)))!!
        assertEquals(listOf("similar2:$artistId:50"), sim.calls)
        assertEquals("Radio: Mira Vale", p.queue)
        assertEquals(others.take(4).map { it.id }, p.songs.map { it.id })
        assertEquals(1, similarOn)
    }

    private fun nothing(id: String): String {
        try {
            runBlocking { play.plan(id) }
        } catch (e: AutoPlay.NothingToPlay) {
            return e.message!!
        }
        fail("expected NothingToPlay for $id")
        error("unreachable")
    }

    @Test fun emptyFailedOrOfflineIsNothingToPlayAndTheQueueIsUntouched() {
        runBlocking { browser.loaded(AutoId.Album("al1"), source.where()) }
        source.similarOverride = FakeSimilar(emptyList())
        assertEquals("No similar music found for Neon Tides", nothing("radio-album/al1"))
        source.similarOverride = FakeSimilar(others, fail = true)
        assertEquals("No similar music found for Neon Tides", nothing("radio-album/al1"))
        source.similarOverride = FakeSimilar(others)
        source.goOffline()
        assertTrue(nothing("radio-album/al1").startsWith("No similar music found for"))
        assertEquals("nothing changed", 0, similarOn)
        assertTrue("no modes set", modes.isEmpty())
    }

    @Test(timeout = 30_000) fun timeoutIsNothingToPlay() {
        runBlocking { browser.loaded(AutoId.Album("al1"), source.where()) }
        source.similarOverride = FakeSimilar(others, hang = true)
        val t0 = System.currentTimeMillis()
        assertEquals("No similar music found for Neon Tides", nothing("radio-album/al1"))
        val took = System.currentTimeMillis() - t0
        assertTrue("gave up after ~${AutoBrowser.CALL_TIMEOUT_MS * 2} ms (took $took)", took in (AutoBrowser.CALL_TIMEOUT_MS * 2 - 100)..(AutoBrowser.CALL_TIMEOUT_MS * 2 + 5_000))
        assertEquals(0, similarOn)
        assertTrue(modes.isEmpty())
    }

    @Test fun radioIsNeverAddedToAQueue() = runBlocking {
        source.similarOverride = FakeSimilar(others)
        val added = play.add(listOf(androidx.media3.common.MediaItem.Builder().setMediaId("radio-album/al1").build()))
        assertTrue(added.isEmpty())
        assertEquals(0, similarOn)
    }

    @Test fun sharedStartKeepsTheAppsOrder() = runBlocking {
        val steps = ArrayList<String>()
        val ok = Radio.start(FakeSimilar(others.take(3)), Radio.Seed.OfAlbum("al1", "Neon Tides"), similarOn = { steps += "similar" }) { songs, title ->
            steps += "play ${songs.size} $title"
        }
        assertTrue(ok)
        assertEquals(listOf("similar", "play 3 Radio: Neon Tides"), steps)
        steps.clear()
        assertFalse(Radio.start(FakeSimilar(emptyList()), Radio.Seed.OfArtist("ar", "Mira Vale"), similarOn = { steps += "similar" }) { _, _ -> steps += "play" })
        assertTrue("nothing found: nothing changes", steps.isEmpty())
    }

    @Test fun startRadioRowIsTheServersOnly() {
        // The car's Start radio rows follow the app's rule.
        assertTrue(Radio.available(online = true, remote = true))
        assertFalse(Radio.available(online = false, remote = true))
        assertFalse(Radio.available(online = true, remote = false))
        assertTrue(source.similar() != null)
    }
}
