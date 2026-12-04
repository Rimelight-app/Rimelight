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
import org.junit.Assert.assertNotNull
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
        assertEquals("http://fake/lod.m3u8", e2.known(fromSong))
        assertEquals("http://fake/lod.m3u8", e2.find(q))
        assertEquals(listOf(url("Don Toliver", "Life of a DON")), asked2)
        // Clear cache forgets found streams.
        e2.clear()
        assertNull(e2.known(fromSong))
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

    /** A clip player standing at [pos] (2 s loop), playing or not. */
    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    private class ClipPlayer(var pos: Long, var playing: Boolean = true) : androidx.media3.common.SimpleBasePlayer(android.os.Looper.getMainLooper()) {
        fun invalidateStateForTest() = invalidateState()
        override fun handleRelease(): com.google.common.util.concurrent.ListenableFuture<*> = com.google.common.util.concurrent.Futures.immediateVoidFuture()
        override fun handleSetPlayWhenReady(playWhenReady: Boolean): com.google.common.util.concurrent.ListenableFuture<*> {
            playing = playWhenReady
            return com.google.common.util.concurrent.Futures.immediateVoidFuture()
        }
        override fun getState(): State = State.Builder()
            .setAvailableCommands(androidx.media3.common.Player.Commands.Builder().addAllCommands().build())
            .setPlaylist(listOf(MediaItemData.Builder("clip").setDurationUs(2_000_000).build()))
            .setPlaybackState(if (playing) androidx.media3.common.Player.STATE_READY else androidx.media3.common.Player.STATE_IDLE)
            .setPlayWhenReady(playing, androidx.media3.common.Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .setContentPositionMs(pos)
            .build()
    }

    @Test fun aPlaceJoiningAStreamFollowsThePlaceAlreadyInStep() {
        val made = ArrayDeque(listOf(ClipPlayer(1_500), ClipPlayer(300)))
        val e = LiveCovers(
            RuntimeEnvironment.getApplication(), service = "http://fake", fetch = { null },
            playerFactory = { _, _ -> made.removeFirst() }, watch = false, isMetered = { false },
        )
        val u = "http://fake/clip.m3u8"
        val page = e.acquire(LivePlace.AlbumPage, u)
        val bar = e.acquire(LivePlace.NowPlayingBar, u)
        // The album page isn't in step yet: nobody to follow (both follow the stream's clock).
        assertNull(e.leaderPosition(bar, 2_000))
        // Once it is, the bar follows the album page's frame (their stalls at segment and loop
        // boundaries are the same, so they stay on the same frame).
        page.steady = true
        assertEquals(1_500L, e.leaderPosition(bar, 2_000))
        // The album page itself never follows itself: it leads (the clock).
        assertNull(e.leaderPosition(page, 2_000))
        // Paused or released, it is no longer followed.
        (page.player as ClipPlayer).playing = false
        (page.player as ClipPlayer).invalidateStateForTest()
        assertNull(e.leaderPosition(bar, 2_000))
        (page.player as ClipPlayer).playing = true
        (page.player as ClipPlayer).invalidateStateForTest()
        e.release(page, park = false)
        assertNull(e.leaderPosition(bar, 2_000))
    }

    @Test fun aPlaceThatStartsMoreThanAFrameOffSeeks() {
        // Joining a place already playing (album page next to the now playing bar): 3 frames off is a seek,
        // not a catch-up by speed that would show the two out of step for ~0.4 s.
        assertTrue(LiveCovers.seekOnStart(100))
        assertTrue(LiveCovers.seekOnStart(-100))
        assertTrue(LiveCovers.seekOnStart(35))
        assertFalse(LiveCovers.seekOnStart(34))
        assertFalse(LiveCovers.seekOnStart(0))
        // Once moving, the same drift is steered by speed.
        assertNotNull(LiveCovers.speedFor(100))
    }

    @Test fun driftIsPulledBackWithinAFewSteps() {
        // On a 2 s loop, 1 990 ms vs 10 ms expected is 20 ms behind across the wrap, not 1 980 ahead.
        assertEquals(-20L, LiveCovers.drift(1_990, 10, 2_000))
        assertEquals(20L, LiveCovers.drift(10, 1_990, 2_000))
        assertEquals(1f, LiveCovers.speedFor(10))
        assertNull(LiveCovers.speedFor(500))
        // A place 100 ms ahead, steered every STEER_MS at speedFor: under one frame (33 ms) within 0.6 s, no overshoot.
        var d = 100.0
        var t = 0L
        while (t < 600) {
            val speed = LiveCovers.speedFor(d.toLong()) ?: error("no seek expected")
            d += (speed - 1f) * LiveCovers.STEER_MS
            assertTrue("overshoot to $d", d >= -1.0)
            t += LiveCovers.STEER_MS
        }
        assertTrue("still $d ms off after 0.6 s", d < 33.0)
    }
}
