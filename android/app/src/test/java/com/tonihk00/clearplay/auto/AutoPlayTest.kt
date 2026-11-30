package com.tonihk00.clearplay.auto

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.player.AutoBrowser
import com.tonihk00.clearplay.player.AutoPlay
import com.tonihk00.clearplay.player.AutoSource
import com.tonihk00.clearplay.player.QueueStore
import com.tonihk00.clearplay.player.SavedPlayback
import com.tonihk00.clearplay.player.queueItems
import com.tonihk00.clearplay.player.toMediaItem
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** 1.6.2 section 5: what a play request from the car turns into. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AutoPlayTest {
    @get:Rule val tmp = TemporaryFolder()

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    private val source = FakeAutoSource()
    private val browser = AutoBrowser(RuntimeEnvironment.getApplication(), scope, source)
    private val modes = ArrayList<String>()
    private val after = ArrayList<() -> Unit>()
    private var resumed: MediaSession.MediaItemsWithStartPosition? = null
    private val play = AutoPlay(
        source, browser,
        setEndless = { modes += "endless=$it" },
        setShuffle = { modes += "shuffle=$it" },
        resume = { resumed },
        afterSet = { after += it },
        random = { 3 },
    )

    @After fun stop() = scope.cancel()

    private fun plan(id: String) = runBlocking { play.plan(id) }

    /** A server with a 10 000-song playlist "big" (the rest is FakeServer). */
    private class BigPlaylistLibrary(val big: Playlist) : MusicLibrary by FakeServer.client {
        override suspend fun playlist(id: String): Playlist = if (id == big.id) big else throw IllegalStateException("no $id")
    }

    @Test fun albumSongPlaysTheWholeAlbumFromThere() {
        val p = plan("song/album/al1/al1-s3")!!
        assertEquals(FakeServer.album("al1").song.map { it.id }, p.songs.map { it.id })
        assertEquals(2, p.index)
        assertTrue(!p.shuffle && !p.endless)
        val items = play.apply(p)
        assertEquals(2, items.startIndex)
        assertEquals(listOf("endless=false", "shuffle=false"), modes)
        assertEquals("queue items keep the song id", "al1-s3", items.mediaItems[2].mediaId)
    }

    @Test fun searchSongPlaysItsAlbumFromThatSong() {
        val p = plan("song/search-album/al4/al4-s5")!!
        assertEquals(FakeServer.album("al4").song.map { it.id }, p.songs.map { it.id })
        assertEquals(4, p.index)
    }

    @Test fun searchSongWithoutALoadableAlbumPlaysAlone() {
        val gone = plan("song/search-album/no-such-album/al2-s1")!!
        assertEquals(listOf("al2-s1"), gone.songs.map { it.id })
        assertEquals("Paper Moons", gone.songs.single().title)
        assertEquals(listOf("al2-s2"), plan("song/search-album//al2-s2")!!.songs.map { it.id })
        source.goOffline()
        source.downloads = listOf(FakeServer.songs[0].copy(server = "http://demo.local"))
        assertEquals("offline, not downloaded album, downloaded song", listOf("al1-s1"), plan("song/search-album/al1/al1-s1")!!.songs.map { it.id })
        assertNull("offline, not downloaded at all", plan("song/search-album/al3/al3-s1"))
    }

    @Test fun song600OfTheBigPlaylistPlaysTheWholePlaylistFrom600() {
        val big = Playlist("big", "Big Playlist 10000", 10_000, entry = (1..10_000).map { Song("s$it", "Song $it") })
        source.override = AutoSource.Where.Online(BigPlaylistLibrary(big), FakeServer.client, "Demo")
        val p = plan("song/playlist/big/s600")!!
        assertEquals(10_000, p.songs.size)
        assertEquals(599, p.index)
        assertEquals("s600", p.songs[p.index].id)
        assertEquals("the car shows only the first 500", 500, runBlocking { browser.loaded(com.tonihk00.clearplay.player.AutoId.Playlist("big"), source.where())!!.nodes.size })
    }

    @Test fun shuffleAlbum() {
        val p = plan("shuffle-album/al4")!!
        assertEquals(11, p.songs.size)
        assertTrue(p.shuffle)
        assertEquals(3, p.index)
        play.apply(p)
        assertEquals(listOf("endless=false", "shuffle=true"), modes)
    }

    @Test fun shuffleLibraryTurnsEndlessOnAfterTheQueueIsSet() {
        val p = plan("shuffle")!!
        assertTrue(p.endless)
        assertEquals(FakeServer.songs.size.coerceAtMost(100), p.songs.size)
        play.apply(p)
        assertEquals(listOf("endless=false", "shuffle=false"), modes)
        assertEquals(1, after.size)
        after.single()()
        assertEquals("endless=true", modes.last())
    }

    @Test fun listsFromTheirFirstSong() {
        assertEquals(0, plan("album/al2")!!.index)
        assertEquals(FakeServer.songs.filter { it.starred != null }.map { it.id }, plan("fav")!!.songs.map { it.id })
        source.downloads = FakeServer.album("al3").song.map { it.copy(server = "http://demo.local") }
        assertEquals(5, plan("dl-album/al3")!!.songs.size)
        assertEquals(listOf("al3-s1", "al3-s2", "al3-s3", "al3-s4", "al3-s5"), plan("song/dl-album/al3/al3-s1")!!.songs.map { it.id })
    }

    @Test fun resumeUsesTheSavedQueue() {
        val store = QueueStore(tmp.newFile("queue.json"))
        val songs = FakeServer.album("al1").song
        store.save(SavedPlayback(QueueStore.keyOf(FakeServer.client), songs, 4, 61_000, shuffle = true, endless = true))
        // The service's resume is Resumption.restore, which reads this store; here the same reading.
        resumed = store.load()?.let { MediaSession.MediaItemsWithStartPosition(source.items(it.songs), it.index, it.positionMs) }
        val p = plan("resume")!!
        val items = play.apply(p)
        assertEquals(4, items.startIndex)
        assertEquals(61_000, items.startPositionMs)
        assertEquals(songs.map { it.id }, items.mediaItems.map { it.mediaId })
        assertTrue("resume keeps the saved modes (Resumption sets them)", modes.isEmpty())
        resumed = null
        assertNull(plan("resume"))
    }

    @Test fun itemsWithAStreamUrlPassThrough() = runBlocking {
        val own = FakeServer.songs.take(3).map { it.toMediaItem(FakeServer.client, 192, "opus") }
        // As they arrive at the session: Media3 dropped localConfiguration, the URL is in requestMetadata.
        val stripped = own.map { MediaItem.Builder().setMediaId(it.mediaId).setRequestMetadata(it.requestMetadata).setMediaMetadata(it.mediaMetadata).build() }
        val set = play.set(stripped, 1, 5_000)
        assertEquals(own.map { it.localConfiguration!!.uri }, set.mediaItems.map { it.localConfiguration!!.uri })
        assertEquals(1, set.startIndex)
        assertEquals(own.map { it.localConfiguration!!.uri }, play.add(stripped).map { it.localConfiguration!!.uri })
    }

    @Test fun phoneSongAndOfflineDownloadGetTheSameUriAsFromTheApp() = runBlocking {
        val phone = Song("local:42", "On the phone", albumId = "pa1", coverArt = "local:42")
        source.phone = listOf(phone)
        val dl = FakeServer.songs[5].copy(server = "http://demo.local")
        source.downloads = listOf(dl)
        // Online: the app builds phone songs from MediaStore and downloads with a stream URL + cache key.
        val fromApp = queueItems(listOf(phone, dl), FakeServer.client, null)
        val byId = play.set(listOf(MediaItem.Builder().setMediaId("local:42").build()), C.INDEX_UNSET, 0).mediaItems.single()
        assertEquals(fromApp[0].localConfiguration!!.uri, byId.localConfiguration!!.uri)
        assertEquals(Uri.parse("content://media/external/audio/media/42"), byId.localConfiguration!!.uri)
        val dlById = play.set(listOf(MediaItem.Builder().setMediaId(dl.id).build()), C.INDEX_UNSET, 0).mediaItems.single()
        assertEquals(fromApp[1].localConfiguration!!.uri, dlById.localConfiguration!!.uri)
        assertEquals("song:${dl.id}", dlById.localConfiguration!!.customCacheKey)
        // Offline without a server (signed in with phone music only): the same as the app's.
        source.client = null
        source.override = AutoSource.Where.Local(source.offline)
        val offlineApp = queueItems(listOf(dl), null, null).single()
        val offline = play.set(listOf(MediaItem.Builder().setMediaId(dl.id).build()), C.INDEX_UNSET, 0).mediaItems.single()
        assertEquals(offlineApp.localConfiguration!!.uri, offline.localConfiguration!!.uri)
        assertEquals(offlineApp.localConfiguration!!.customCacheKey, offline.localConfiguration!!.customCacheKey)
        val inAlbum = play.set(listOf(MediaItem.Builder().setMediaId(com.tonihk00.clearplay.player.AutoIds.encode(com.tonihk00.clearplay.player.AutoId.Song("dl-album", "pa1", "local:42"))).build()), C.INDEX_UNSET, 0)
        assertEquals(Uri.parse("content://media/external/audio/media/42"), inAlbum.mediaItems.single().localConfiguration!!.uri)
        assertNull("a raw ':' isn't one of our ids: read as a song id, which doesn't exist", runCatching { play.set(listOf(MediaItem.Builder().setMediaId("song/dl-album/pa1/local:42").build()), 0, 0) }.getOrNull())
    }

    @Test fun nothingToPlay() = runBlocking {
        assertNull(plan("album/no-such-album"))
        assertNull(plan("tab/home"))
        val failed = runCatching { play.set(listOf(MediaItem.Builder().setMediaId("no-such-song").build()), 0, 0) }
        assertTrue(failed.exceptionOrNull() is AutoPlay.NothingToPlay)
    }

    @Test fun longListsEndWhereTheyFitWithARowSayingSo() {
        val albums = com.tonihk00.clearplay.player.AutoTree.albumsAZ((1..5006).map { com.tonihk00.clearplay.data.api.Album("al-${"%05d".format(it)}_abcdef01", "Album number $it", "Some Artist $it", coverArt = "al-${"%05d".format(it)}_abcdef01") })
        val fitted = browser.fit(albums)
        val last = fitted.last()
        assertEquals(com.tonihk00.clearplay.player.AutoId.Message, last.id)
        assertEquals("Showing ${fitted.size - 1} of 5006", last.title)
        assertTrue("first ones kept, in order", fitted.dropLast(1) == albums.take(fitted.size - 1))
        assertEquals("Media3 sends every row of it, the closing row too", fitted.size, androidx.media3.session.RimelightLegacyLists.fittingCount(fitted.map(browser::item)))
        assertTrue("…and would have cut the whole list", androidx.media3.session.RimelightLegacyLists.fittingCount(albums.map(browser::item)) < albums.size)
        val few = albums.take(50)
        assertEquals("short lists untouched", few, browser.fit(few))
        // Long names take more room: fewer rows fit.
        val long = albums.map { it.copy(title = "x".repeat(300)) }
        assertTrue(browser.fit(long).size < fitted.size)
        // A playlist cut by size counts its songs against the whole playlist.
        val big = com.tonihk00.clearplay.data.api.Playlist("3meo5hiCLW7EL08pl3PLOz", "Big", 10_000, entry = (1..10_000).map { com.tonihk00.clearplay.data.api.Song("3meo5hiCLW7EL08pl3P%03d".format(it % 1000), "A song with a title of ordinary length $it", "Some Artist $it", coverArt = "al-77B8HqR8SxFFCcGDrgyb66_ea773280654d%04d".format(it)) })
        val rows = browser.fit(com.tonihk00.clearplay.player.AutoTree.playlistSongs(big), 10_000)
        assertEquals("Showing ${rows.size - 1} of 10000", rows.last().title)
        assertEquals("A song plays the whole list from there", rows.last().subtitle)
    }
}
