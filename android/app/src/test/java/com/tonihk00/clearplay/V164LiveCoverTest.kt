package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.LiveCoverSettings
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.ArtistRef
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.live.LiveCoverRules
import com.tonihk00.clearplay.live.LiveCoverRules.Tile
import com.tonihk00.clearplay.live.LiveCovers
import com.tonihk00.clearplay.live.LivePlace
import com.tonihk00.clearplay.ui.components.summary
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** §3 (1.6.4): live covers' rules, copied from the desktop (v0.6.4). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V164LiveCoverTest {
    private fun refs(vararg names: String?) = names.map { ArtistRef(name = it) }

    // ------------------------------------------------------------------------------ candidates

    @Test fun twoArtistAlbumTriesEachThenTheJoinedString() {
        val a = Album("al", "Life of a DON", artist = "Don Toliver • Travis Scott", artists = refs("Don Toliver", "Travis Scott"))
        assertEquals(listOf("Don Toliver", "Travis Scott", "Don Toliver • Travis Scott"), LiveCoverRules.forAlbum(a)!!.artists)
    }

    @Test fun featuredArtistSongAsksWhatItsAlbumPageAsks() {
        val album = Album("al", "Graduation", artist = "Kanye West", artists = refs("Kanye West"))
        val song = Song(
            "s", "Homecoming", artist = "Kanye West feat. Chris Martin", album = "Graduation",
            albumArtists = refs("Kanye West"), displayAlbumArtist = "Kanye West",
        )
        val fromSong = LiveCoverRules.forSong(song)!!
        assertEquals(listOf("Kanye West", "Kanye West feat. Chris Martin"), fromSong.artists)
        // The first name, and so the first request, is the album page's.
        assertEquals(LiveCoverRules.forAlbum(album)!!.artists.first(), fromSong.artists.first())
        assertEquals("Graduation", fromSong.album)
    }

    @Test fun oneArtistAlbum() {
        assertEquals(listOf("Kanye West"), LiveCoverRules.forAlbum(Album("al", "Graduation", artist = "Kanye West", artists = refs("Kanye West")))!!.artists)
    }

    @Test fun missingOpenSubsonicFieldsFallBackToThePlainArtist() {
        assertEquals(listOf("Kanye West"), LiveCoverRules.forAlbum(Album("al", "Graduation", artist = "Kanye West"))!!.artists)
        assertEquals(listOf("Kanye West"), LiveCoverRules.forSong(Song("s", "Stronger", artist = "Kanye West", album = "Graduation"))!!.artists)
        // A phone song: artist only.
        assertEquals(listOf("Oda Lind"), LiveCoverRules.forSong(Song("local:1", "x", artist = "Oda Lind", album = "Field Notes"))!!.artists)
    }

    @Test fun duplicatesAndEmptyNamesAreSkipped() {
        assertEquals(listOf("A", "B"), LiveCoverRules.candidates(listOf(" A ", "a", "", null, "   ", "B", "b ")))
        val song = Song("s", album = "X", artist = "kanye west", albumArtists = refs("Kanye West", ""), displayAlbumArtist = "KANYE WEST")
        assertEquals(listOf("Kanye West"), LiveCoverRules.forSong(song)!!.artists)
        // Nothing to ask with: no lookup at all.
        assertNull(LiveCoverRules.forAlbum(Album("al", "X", artist = " ")))
        assertNull(LiveCoverRules.forAlbum(Album("al", "", artist = "A")))
        assertNull(LiveCoverRules.forSong(Song("s", artist = "A")))
    }

    @Test fun atMostThreeNames() {
        val a = Album("al", "X", artist = "A • B • C • D", artists = refs("A", "B", "C", "D"))
        assertEquals(listOf("A", "B", "C"), LiveCoverRules.forAlbum(a)!!.artists)
        assertEquals(3, LiveCoverRules.MAX_ARTISTS)
    }

    // ------------------------------------------------------------------------------ requests

    @Test fun oneArtistAlbumSendsExactlyTheDesktopRequest() {
        // The desktop: new URL('/api/v1/artwork/search', base); url.search = new URLSearchParams({ artist, album }).
        assertEquals(
            "https://artwork.m8tec.top/api/v1/artwork/search?artist=Kanye+West&album=Graduation",
            LiveCoverRules.searchUrl(LiveCoverRules.DEFAULT_SERVICE, "Kanye West", "Graduation"),
        )
        assertEquals(
            "https://artwork.m8tec.top/api/v1/artwork/search?artist=Beyonc%C3%A9&album=Lemonade+%28Deluxe%29+%26+More%3F",
            LiveCoverRules.searchUrl(LiveCoverRules.DEFAULT_SERVICE, "Beyoncé", "Lemonade (Deluxe) & More?"),
        )
        assertEquals("a*-._~+%2F", LiveCoverRules.formEncode("a*-._~ /").replace("%7E", "~"))
    }

    @Test fun answersOnlyCountWithAnM3u8Url() {
        assertEquals("https://x/a.m3u8", LiveCoverRules.streamOf("""{"url":"https://x/a.m3u8"}"""))
        assertNull(LiveCoverRules.streamOf("""{"url":"https://x/a.mp4"}"""))
        assertNull(LiveCoverRules.streamOf("""{"url":5}"""))
        assertNull(LiveCoverRules.streamOf("""["https://x/a.m3u8"]"""))
        assertNull(LiveCoverRules.streamOf("not json"))
    }

    @Test fun diskKeyIsTheDesktopsKebabKey() {
        assertEquals("animated-artwork:kanye-west:graduation", LiveCoverRules.diskKey("Kanye West", "Graduation"))
        assertEquals("animated-artwork:beyonce:lemonade-deluxe", LiveCoverRules.diskKey("Beyoncé", "Lemonade (Deluxe)"))
        assertEquals("animated-artwork:don-toliver:life-of-a-don", LiveCoverRules.diskKey("Don Toliver", "Life of a DON"))
    }

    // ------------------------------------------------------------------------------ lookups

    private fun engine(answers: Map<String, Pair<Int, String>?>, asked: MutableList<String>) = LiveCovers(
        RuntimeEnvironment.getApplication(), service = "http://fake",
        fetch = { url -> asked += url; answers[url] },
        playerFactory = { _, _ -> error("no player in this test") },
        watch = false, isMetered = { false },
    )

    private fun url(artist: String, album: String) = LiveCoverRules.searchUrl("http://fake", artist, album)

    @Test fun stopsAtTheFirstArtistWithAStreamAndCachesPerAlbum() = runBlocking {
        LiveCovers.clearDisk(RuntimeEnvironment.getApplication())
        val asked = ArrayList<String>()
        val e = engine(
            mapOf(
                url("Don Toliver", "Life of a DON") to (404 to "{}"),
                url("Travis Scott", "Life of a DON") to (200 to """{"url":"http://fake/lod.m3u8"}"""),
            ),
            asked,
        )
        val q = LiveCoverRules.Query("Life of a DON", listOf("Don Toliver", "Travis Scott", "Don Toliver • Travis Scott"))
        assertEquals("http://fake/lod.m3u8", e.find(q))
        assertEquals(listOf(url("Don Toliver", "Life of a DON"), url("Travis Scott", "Life of a DON")), asked)
        // The same album from another place (a song's names): nothing asked again.
        val fromSong = LiveCoverRules.Query("Life of a DON", listOf("Travis Scott"))
        assertEquals("http://fake/lod.m3u8", e.find(fromSong))
        assertEquals(2, asked.size)
        // "Not found" only in memory: a new session asks again; found streams come from disk.
        val asked2 = ArrayList<String>()
        val e2 = engine(emptyMap(), asked2)
        e2.loaded()
        assertEquals("http://fake/lod.m3u8", e2.known(fromSong))
        assertEquals("http://fake/lod.m3u8", e2.find(q))
        assertEquals(listOf(url("Don Toliver", "Life of a DON")), asked2)
        // Clear cache forgets found streams.
        val before = e2.cleared.value
        e2.clear()
        assertNull(e2.known(fromSong))
        // Every place showing a live cover looks its album up again (LiveCover keys on it).
        assertEquals(before + 1, e2.cleared.value)
    }

    @Test fun clearDeletesCachedVideoEvenWhenNoLiveCoverPlayedThisSession() {
        val app = RuntimeEnvironment.getApplication()
        // Segments left on disk by an earlier session (the video cache is not open in this one).
        val dir = java.io.File(app.cacheDir, "live-cover-media")
        androidx.media3.datasource.cache.SimpleCache(dir, androidx.media3.datasource.cache.NoOpCacheEvictor(),
            androidx.media3.database.StandaloneDatabaseProvider(app)).release()
        java.io.File(dir, "segment.v3.exo").writeText("cached video")
        engine(emptyMap(), ArrayList()).clear()
        val end = System.currentTimeMillis() + 5_000
        while (dir.exists() && System.currentTimeMillis() < end) Thread.sleep(20)
        assertFalse("cached video still on disk after Clear", dir.exists())
    }

    @Test fun serviceDownMeansStillCoversAndNoCrash() = runBlocking {
        LiveCovers.clearDisk(RuntimeEnvironment.getApplication())
        val asked = ArrayList<String>()
        val e = engine(emptyMap(), asked) // every request: a network error
        val q = LiveCoverRules.Query("Graduation", listOf("Kanye West"))
        assertNull(e.find(q))
        assertTrue(e.knownMissing(q))
        // Not asked again this session.
        assertNull(e.find(q))
        assertEquals(1, asked.size)
        val e500 = engine(mapOf(url("A", "B") to (500 to "oops")), ArrayList())
        assertNull(e500.find(LiveCoverRules.Query("B", listOf("A"))))
    }

    @Test fun meteredWithoutMobileDataAllowsNothing() {
        val e = LiveCovers(RuntimeEnvironment.getApplication(), "http://fake", fetch = { error("no") }, playerFactory = { _, _ -> error("no") }, watch = false, isMetered = { true })
        assertTrue(!e.allowed.value)
        e.mobileData = true
        assertTrue(e.allowed.value)
        e.mobileData = false
        assertTrue(!e.allowed.value)
    }

    // ------------------------------------------------------------------------------ the grid

    /** A phone-like grid: 2 columns, rows 180 px apart; the bar and tab bar cover from y = 650. */
    private val tiles = (0 until 12).map { i -> Tile("a$i", -150 + (i / 2) * 180, -150 + (i / 2) * 180 + 170, if (i % 2 == 0) 100 else 300) }

    @Test fun onlyVisibleTilesNotUnderTheBarNearestTheCentre() {
        val chosen = LiveCoverRules.gridChoice(tiles, 0, 650, centreX = 200, count = 4)
        // Rows at y 30..200, 210..380, 390..560 are inside; -150..20 is mostly above the top;
        // 570..740 is mostly under the bar; the rest are composed beyond the edge.
        assertEquals(setOf("a2", "a3", "a4", "a5", "a6", "a7"), LiveCoverRules.visibleTiles(tiles, 0, 650).map { it.id }.toSet())
        assertEquals(4, chosen.size)
        assertEquals(setOf("a4", "a5"), chosen.take(2).toSet())
        assertTrue("composed beyond the edge / under the bar never play", chosen.none { it in setOf("a0", "a1", "a8", "a9", "a10", "a11") })
    }

    @Test fun theCountIsRespectedAndOnlyAlbumsWithAStreamCount() {
        for (n in 1..8) assertTrue(LiveCoverRules.gridChoice(tiles, 0, 650, 200, n).size <= n)
        assertEquals(1, LiveCoverRules.gridChoice(tiles, 0, 650, 200, 1).size)
        val withStream = setOf("a2", "a7")
        assertEquals(withStream, LiveCoverRules.gridChoice(tiles, 0, 650, 200, 4, hasStream = { it in withStream }).toSet())
        assertTrue(LiveCoverRules.gridChoice(tiles, 0, 0, 200, 4).isEmpty())
    }

    // ------------------------------------------------------------------------------ settings

    @Test fun defaultsAndSummary() {
        val d = LiveCoverSettings()
        assertTrue(d.albumPage && d.nowPlayingBar && d.fullPlayer && !d.albumsGrid && !d.mobileData)
        assertEquals(4, d.gridCount)
        assertEquals("Album page, now playing bar, full player", d.summary())
        assertEquals("Off", LiveCoverSettings.Off.summary())
        assertEquals("Albums grid", LiveCoverSettings.Off.copy(albumsGrid = true).summary())
        assertEquals("Now playing bar, Albums grid", LiveCoverSettings.Off.copy(nowPlayingBar = true, albumsGrid = true).summary())
        assertTrue(!LiveCoverSettings.Off.anyOn)
    }

    @Test fun songsKeepTheOpenSubsonicFieldsFromTheServer() {
        val raw = """{"id":"s1","title":"Stronger","album":"Graduation","artist":"Kanye West","albumArtists":[{"id":"ar1","name":"Kanye West"}],"displayAlbumArtist":"Kanye West"}"""
        val s = SubsonicClient.json.decodeFromString(Song.serializer(), raw)
        assertEquals(listOf("Kanye West"), s.albumArtists.map { it.name })
        assertEquals("Kanye West", s.displayAlbumArtist)
        val a = SubsonicClient.json.decodeFromString(Album.serializer(), """{"id":"al","name":"X","artist":"A • B","artists":[{"id":"1","name":"A"},{"id":"2","name":"B"}]}""")
        assertEquals(listOf("A", "B"), a.artists.map { it.name })
    }

    /** A clip player: playing or not, released or not. */
    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    private class ClipPlayer : androidx.media3.common.SimpleBasePlayer(android.os.Looper.getMainLooper()) {
        var playing = false
        var released = false
        override fun handleRelease(): com.google.common.util.concurrent.ListenableFuture<*> { released = true; return com.google.common.util.concurrent.Futures.immediateVoidFuture() }
        override fun handleSetPlayWhenReady(playWhenReady: Boolean): com.google.common.util.concurrent.ListenableFuture<*> {
            playing = playWhenReady
            return com.google.common.util.concurrent.Futures.immediateVoidFuture()
        }
        override fun handleSetVideoOutput(videoOutput: Any): com.google.common.util.concurrent.ListenableFuture<*> = com.google.common.util.concurrent.Futures.immediateVoidFuture()
        override fun handleClearVideoOutput(videoOutput: Any?): com.google.common.util.concurrent.ListenableFuture<*> = com.google.common.util.concurrent.Futures.immediateVoidFuture()
        override fun getState(): State = State.Builder()
            .setAvailableCommands(androidx.media3.common.Player.Commands.Builder().addAllCommands().build())
            .setPlaylist(listOf(MediaItemData.Builder("clip").setDurationUs(2_000_000).build()))
            .setPlaybackState(androidx.media3.common.Player.STATE_READY)
            .setPlayWhenReady(playing, androidx.media3.common.Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .build()
    }

    private val made = ArrayList<ClipPlayer>()
    private fun engine() = LiveCovers(
        RuntimeEnvironment.getApplication(), service = "http://fake", fetch = { null },
        playerFactory = { _, _ -> ClipPlayer().also { made += it } }, watch = false, isMetered = { false },
    )
    private val u = "http://fake/clip.m3u8"

    @Test fun placesShowingTheSameStreamShareOnePlayer() {
        // Like the desktop: one player (one download, one decoder) per stream, so every place is on its frame.
        val e = engine()
        val page = e.acquire(LivePlace.AlbumPage, u)
        val bar = e.acquire(LivePlace.NowPlayingBar, u)
        assertEquals(1, made.size)
        assertEquals(1, e.players)
        assertTrue(page.player === bar.player)
        // It runs while any of its places plays.
        e.setPlaying(page, true)
        e.setPlaying(bar, true)
        assertTrue(made[0].playing)
        e.setPlaying(page, false)
        assertTrue("the bar still plays it", made[0].playing)
        e.setPlaying(bar, false)
        assertFalse(made[0].playing)
        // The last place to let go destroys it; another stream gets its own player.
        e.setPlaying(bar, true)
        e.release(page, park = false)
        assertFalse(made[0].released)
        assertTrue(made[0].playing)
        val other = e.acquire(LivePlace.AlbumsGrid, "http://fake/other.m3u8")
        assertEquals(2, made.size)
        e.release(bar, park = false)
        assertTrue(made[0].released)
        e.release(other, park = false)
        assertEquals(0, e.players)
    }

    @Test fun aPlaceThatLeftKeepsTheStreamTwoSecondsThenLetsGo() {
        val e = engine()
        val page = e.acquire(LivePlace.AlbumPage, u)
        e.setPlaying(page, true)
        e.release(page, park = true)
        assertFalse("kept, paused", made[0].released || made[0].playing)
        // Back within 2 s: the same player, not a new one (the clip doesn't restart).
        assertTrue(e.acquire(LivePlace.AlbumPage, u) === page)
        assertEquals(1, made.size)
        e.release(page, park = true)
        org.robolectric.shadows.ShadowLooper.idleMainLooper(LiveCovers.PARK_MS + 100, java.util.concurrent.TimeUnit.MILLISECONDS)
        assertTrue(made[0].released)
        assertEquals(0, e.players)
    }

    @Test fun theBiggestPlayingPlaceDrawsAndTheOthersCopyIt() {
        val e = engine()
        val ctx = RuntimeEnvironment.getApplication()
        val page = e.acquire(LivePlace.AlbumPage, u)
        val bar = e.acquire(LivePlace.NowPlayingBar, u)
        val pageView = com.tonihk00.clearplay.live.LiveCoverView(ctx).apply { layout(0, 0, 580, 580) }
        val barView = com.tonihk00.clearplay.live.LiveCoverView(ctx).apply { layout(0, 0, 120, 120) }
        e.attach(page, pageView)
        e.attach(bar, barView)
        e.setPlaying(page, true)
        e.setPlaying(bar, true)
        assertTrue("the album page's view gets the picture", page.stream.output === pageView)
        // Covered (holding): a playing place draws.
        e.setPlaying(page, false)
        assertTrue(page.stream.output === barView)
        e.setPlaying(page, true)
        assertTrue(page.stream.output === pageView)
        // The album page leaves the screen: the bar draws.
        e.detach(pageView)
        assertTrue(page.stream.output === barView)
        e.release(page, park = false)
        e.release(bar, park = false)
        assertNull(bar.stream.output)
        assertTrue(made.single().released)
    }

    private fun exactly(px: Int) = android.view.View.MeasureSpec.makeMeasureSpec(px, android.view.View.MeasureSpec.EXACTLY)

    /** The bar draws the album page's own texture (nothing read back per frame) and keeps its last frame when the page goes. */
    @Test fun theOthersShareThePictureAndKeepItsLastFrameWhenItGoes() {
        val e = engine()
        val act = org.robolectric.Robolectric.buildActivity(android.app.Activity::class.java).setup().visible().get()
        val window = android.widget.FrameLayout(act).also { act.setContentView(it) }
        fun view(px: Int) = com.tonihk00.clearplay.live.LiveCoverView(act).also { window.addView(it, px, px); it.measure(exactly(px), exactly(px)); it.layout(0, 0, px, px) }
        val pageView = view(580)
        val barView = view(120)
        fun copyOf(v: com.tonihk00.clearplay.live.LiveCoverView) = v.getChildAt(1)
        fun sharedBy(v: com.tonihk00.clearplay.live.LiveCoverView) =
            copyOf(v).javaClass.getDeclaredField("source").apply { isAccessible = true }.get(copyOf(v))
        fun stillOf(v: com.tonihk00.clearplay.live.LiveCoverView) =
            copyOf(v).javaClass.getDeclaredField("bitmap").apply { isAccessible = true }.get(copyOf(v))
        val texture = pageView.getChildAt(0) as android.view.TextureView
        val page = e.acquire(LivePlace.AlbumPage, u)
        val bar = e.acquire(LivePlace.NowPlayingBar, u)
        e.attach(page, pageView)
        e.attach(bar, barView)
        e.setPlaying(page, true)
        e.setPlaying(bar, true)
        val st = android.graphics.SurfaceTexture(0)
        texture.setSurfaceTexture(st)
        assertNull("no picture yet: the still cover shows", sharedBy(barView))
        assertEquals(android.view.View.INVISIBLE, copyOf(barView).visibility)

        pageView.onSurfaceTextureUpdated(st)
        assertTrue("the page's own texture", sharedBy(barView) === texture)
        assertEquals(android.view.View.VISIBLE, copyOf(barView).visibility)
        assertEquals(1f, barView.alpha)
        repeat(3) { pageView.onSurfaceTextureUpdated(st) }

        // The page leaves: the texture goes with it, the bar holds the last frame until its own first one.
        window.removeView(pageView)
        e.detach(pageView)
        assertTrue(page.stream.output === barView)
        assertNull("no longer the page's texture", sharedBy(barView))
        assertEquals("still there while the bar has no frame of its own", android.view.View.VISIBLE, copyOf(barView).visibility)
        barView.onSurfaceTextureUpdated(st)
        assertEquals(android.view.View.INVISIBLE, copyOf(barView).visibility)
        assertNull("nothing was read back at any time", stillOf(barView))
        e.release(page, park = false)
        e.release(bar, park = false)
    }

    /** The page only holds its frame now, so the bar draws: until its own first frame lands it keeps the page's last one. */
    @Test fun aNewOutputLeavesNoPlaceWithoutAPicture() {
        val e = engine()
        val act = org.robolectric.Robolectric.buildActivity(android.app.Activity::class.java).setup().visible().get()
        val window = android.widget.FrameLayout(act).also { act.setContentView(it) }
        val views = listOf(580, 120).map { px -> com.tonihk00.clearplay.live.LiveCoverView(act).also { window.addView(it, px, px); it.measure(exactly(px), exactly(px)); it.layout(0, 0, px, px) } }
        val holds = listOf(LivePlace.AlbumPage, LivePlace.NowPlayingBar).map { e.acquire(it, u) }
        holds.zip(views).forEach { (h, v) -> e.attach(h, v); e.setPlaying(h, true) }
        val st = android.graphics.SurfaceTexture(0)
        views.forEach { (it.getChildAt(0) as android.view.TextureView).setSurfaceTexture(st) }
        views[0].onSurfaceTextureUpdated(st)
        e.setPlaying(holds[0], false)
        assertTrue(holds[0].stream.output === views[1])
        assertEquals("the bar still shows the page's last frame", android.view.View.VISIBLE, views[1].getChildAt(1).visibility)
        views[1].onSurfaceTextureUpdated(st)
        assertEquals("now its own", android.view.View.INVISIBLE, views[1].getChildAt(1).visibility)
        assertEquals("and the page shows the bar's", android.view.View.VISIBLE, views[0].getChildAt(1).visibility)
        holds.forEach { e.release(it, park = false) }
    }

    /** A picture handed over early waits for its own time, unless the main thread is about to wait for the player. */
    @Test @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    fun aPictureIsHandedOverAtItsOwnTime() {
        val given = ArrayList<Pair<Int, Long>>()
        val codec = java.lang.reflect.Proxy.newProxyInstance(javaClass.classLoader, arrayOf(androidx.media3.exoplayer.mediacodec.MediaCodecAdapter::class.java)) { _, m, a ->
            if (m.name == "releaseOutputBuffer") given += (a!![0] as Int) to System.nanoTime()
            null
        } as androidx.media3.exoplayer.mediacodec.MediaCodecAdapter
        val onTime = com.tonihk00.clearplay.live.OnTime(codec)
        Thread.sleep(150) // another test's hurry() is over
        val due = System.nanoTime() + 8_000_000
        onTime.releaseOutputBuffer(1, due)
        assertTrue("not before its time", given[0].second >= due)
        val late = System.nanoTime()
        onTime.releaseOutputBuffer(2, late - 5_000_000)
        assertTrue("a late one at once", given[1].second - late < 5_000_000)
        val far = System.nanoTime()
        onTime.releaseOutputBuffer(3, far + 10_000_000_000)
        assertTrue("never longer than the player may be early", given[2].second - far < 200_000_000)
        com.tonihk00.clearplay.live.OnTime.hurry()
        val asked = System.nanoTime()
        onTime.releaseOutputBuffer(4, asked + 14_000_000)
        assertTrue("the main thread is about to wait for the player: no picture waits", given[3].second - asked < 14_000_000)
        // A busy machine may wake the other thread too late: once in five is enough.
        val left = (1..5).minOf { n ->
            Thread.sleep(120)
            val waits = System.nanoTime()
            val other = kotlin.concurrent.thread { Thread.sleep(2); com.tonihk00.clearplay.live.OnTime.hurry() }
            onTime.releaseOutputBuffer(4 + n, waits + 14_000_000)
            other.join()
            given.last().second - waits
        }
        assertTrue("one that waits already goes, too: ${left / 1_000_000} ms", left < 12_000_000)
        assertEquals((1..9).toList(), given.map { it.first })
    }
}
