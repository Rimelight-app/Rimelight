package com.tonihk00.clearplay

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.tonihk00.clearplay.data.Playable
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicException
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.data.library.EditQueue
import com.tonihk00.clearplay.data.library.LibraryStore
import com.tonihk00.clearplay.data.library.LibrarySync
import com.tonihk00.clearplay.data.library.SyncRules
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.util.Collections

/** 1.8.0 C3 and C4: the account's library reads the server completely or not at all, and answers from the phone. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class V180LibraryTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val server = V180Server()
    private val online = MutableStateFlow(true)
    private val onPhone = MutableStateFlow(OfflineLibrary(emptyList()))
    private var unmetered = true
    @Volatile private var playable = Playable()
    @Volatile private var clock = 1_800_000_000_000L
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val editsFile = File(context.cacheDir, "edits.json").also { it.delete() }
    private var edits = EditQueue(editsFile)
    private val folder = context.filesDir.resolve("library")
    private val open = ArrayList<AppLibrary>()
    private val lost = Collections.synchronizedList(ArrayList<Unit>())

    @Before fun clean() { folder.deleteRecursively() }
    @After fun close() = runBlocking { open.forEach { it.close() }; scope.cancel() }

    private fun library(s: V180Server = server, file: String = "lib.db", url: String = "http://nd.test"): AppLibrary {
        val c = s.client(url)
        edits.use(c.server)
        return AppLibrary(c, LibraryStore(context, folder.resolve(file)), scope, online, onPhone, { unmetered }, edits, { playable }, { lost += Unit }, { clock }, { it / 1_000 }).also { open += it }
    }

    private suspend fun AppLibrary.check(e: SyncRules.Event = SyncRules.Event.signIn) = withTimeout(30_000) {
        sync.event(e)
        sync.join()
    }

    private fun ids(l: List<Song>) = l.map { it.id }

    /** [load] now and again after every change to [tables], and when answers begin to come from somewhere else: what a page does (Held). */
    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    private fun <T> AppLibrary.watch(vararg tables: String, load: suspend AppLibrary.() -> T): Flow<T> = from.flatMapLatest { f ->
        when (f) {
            AppLibrary.From.Opening -> emptyFlow()
            AppLibrary.From.Store -> stamps(*tables).conflate().map { load() }
            AppLibrary.From.Server -> flow { emit(load()) }
            AppLibrary.From.Phone -> onPhone.map { load() }
        }
    }.distinctUntilChanged()

    // ---- before the first read ----

    @Test fun untilTheFirstReadIsAcceptedTheServerAnswersOrTheDownloads() = runBlocking {
        val lib = library()
        assertEquals(server.songs.size, lib.songs(100, 0).size)
        assertEquals(listOf("search3"), server.log.map { it.substringBefore(' ') })
        assertFalse(lib.isStored)
        online.value = false
        onPhone.value = OfflineLibrary(listOf(server.songs[0]))
        assertEquals(listOf("s1"), ids(lib.songs(100, 0)))
        assertEquals(1, server.log.size)
        assertEquals("Neon Tides", lib.album("al-neon tides").name)
        assertEquals(1, server.log.size)
        assertTrue(lib.hasServer)
        assertFalse(lib.serverAnswers)
    }

    @Test fun aHalfReadIsNeverShown() = runBlocking {
        val lib = library()
        val gate = CompletableDeferred<Unit>()
        server.before = { e, _ -> if (e == "getPlaylists") gate.await(); null } // songs are all read, playlists aren't
        lib.sync.event(SyncRules.Event.signIn)
        withTimeout(10_000) { while (server.asked("getPlaylists") == 0) delay(5) }
        assertFalse(lib.isStored)
        val before = server.asked("getAlbum")
        lib.album("al-field notes")
        assertEquals("still the server's answer", before + 1, server.asked("getAlbum"))
        gate.complete(Unit)
        withTimeout(10_000) { lib.sync.join() }
        assertTrue(lib.isStored)
        lib.album("al-field notes")
        assertEquals(before + 1, server.asked("getAlbum"))
    }

    /** Signed out, or another account chosen, while a page of the old one still reads. */
    @Test fun aClosedLibraryNeverThrowsAtAPageStillOnScreen() = runBlocking {
        val lib = library()
        lib.check()
        val errors = Collections.synchronizedList(ArrayList<Throwable>())
        val page = CoroutineScope(SupervisorJob() + Dispatchers.Default + kotlinx.coroutines.CoroutineExceptionHandler { _, e -> errors += e })
        lib.watch("album") { albumList(size = 60) }.launchIn(page)
        repeat(4) { page.launch { while (true) { lib.albumList(size = 60); lib.album("al-field notes") } } }
        delay(100)
        onPhone.value = OfflineLibrary(server.songs)
        online.value = false
        lib.close(delete = true)
        lib.watch("album") { albumList(size = 60) }.launchIn(page)
        page.launch {
            assertNull(lib.song("s1"))
            lib.edited("s1", EditQueue.Shown(null, 3, 0))
            lib.listened("s1", clock)
        }.join()
        delay(200)
        assertEquals(emptyList<Throwable>(), errors)
        page.cancel()
    }

    /** The server often answers before the file is open: that isn't "nothing is stored", or every start would read everything. */
    @Test fun aServerFasterThanTheFileDoesntMeanReadingEverythingAgain() = runBlocking {
        library().run { check(); close() }
        val read = server.asked("getAlbumList2")
        val opened = java.util.concurrent.CountDownLatch(1)
        val slow = object : kotlinx.coroutines.CoroutineDispatcher() {
            override fun dispatch(context: kotlin.coroutines.CoroutineContext, block: Runnable) = Dispatchers.IO.dispatch(context) { opened.await(); block.run() }
        }
        val c = server.client()
        val lib = AppLibrary(c, LibraryStore(context, folder.resolve("lib.db"), slow), scope, online, onPhone, { unmetered }, edits, { playable }, { lost += Unit }, { clock }, { it / 1_000 }).also { open += it }
        val asked = server.log.size
        lib.sync.event(SyncRules.Event.appOpened)
        delay(300) // long enough for the server's answer, if it was asked
        opened.countDown()
        withTimeout(10_000) { lib.sync.join() }
        assertTrue("it did look", server.log.size > asked)
        assertEquals("nothing new: nothing read again", read, server.asked("getAlbumList2"))
        assertTrue(lib.isStored)
    }

    // ---- everything from the phone ----

    @Test fun everyPageOpensWithoutARequest() = runBlocking {
        server.playlists = listOf(Playlist("p1", "Mine", 3, 300, null, "tester", listOf(server.songs[2], server.songs[0], server.songs[2]), "2026-12-01T00:00:00Z"))
        server.starredAlbums["al-field notes"] = "2026-12-02T00:00:00Z"
        val lib = library()
        lib.check()
        val asked = server.log.size
        for (on in listOf(true, false)) {
            online.value = on
            assertEquals(server.songs, lib.songs(100, 0).map { s -> s.copy(artists = server.songs.first { it.id == s.id }.artists) })
            assertEquals(listOf("Field Notes", "Neon Tides", "Paper Moons"), lib.albumList(size = 60).map { it.name })
            assertEquals(listOf("s3", "s4", "s5"), ids(lib.album("al-paper moons").song))
            assertEquals(server.artists.map { it.name to it.albumCount }, lib.artists().map { it.name to it.albumCount })
            assertEquals(listOf("Neon Tides"), lib.artist("ar-mira").album.map { it.name })
            assertEquals(listOf("Paper Moons"), lib.albumsByYear(2000, 2009).map { it.name })
            assertEquals(listOf("Paper Moons"), lib.albumsByYear(2010, 2019).map { it.name })
            assertEquals(server.songs.count { s -> s.genres.any { it.name == "Pop" } }, lib.songsByGenre("Pop").size)
            assertEquals(listOf("Indie", "Folk", "Synthpop", "Pop"), lib.genres().map { it.value })
            assertEquals(listOf("s3", "s1", "s3"), ids(lib.playlist("p1").entry))
            assertEquals("Mine", lib.playlists().single().name)
            assertEquals(listOf("s5"), ids(lib.starred().songs))
            assertEquals(listOf("Field Notes"), lib.starred().albums.map { it.name })
            assertEquals(7, lib.allSongs().size)
            assertEquals(5, lib.randomSongs(5).distinct().size)
            assertEquals(listOf("s2"), ids(lib.search("after").songs))
        }
        assertEquals("requests for all of it", asked, server.log.size)
    }

    /** Part D: what the pages, Shuffle library and Statistics take from it, without a request. */
    @Test fun listsOfIdsAndWhatPlays() = runBlocking {
        server.playlists = listOf(Playlist("p1", "Mine", 3, 300, null, "tester", listOf(server.songs[2], server.songs[0], server.songs[2]), "2026-12-01T00:00:00Z"))
        val lib = library()
        assertEquals("nothing is stored yet", listOf(null, null, null, null), listOf(lib.songIdsOfGenre("Pop"), lib.songIdsOfAlbums(server.albums), lib.playlistIds("p1"), lib.songCount()))
        lib.check()
        val asked = server.log.size
        assertEquals(server.songs.filter { s -> s.genres.any { it.name == "Indie" } }.map { it.id }.sorted(), lib.songIdsOfGenre("Indie"))
        assertEquals(listOf("s6", "s7", "s1", "s2", "s3", "s4", "s5"), lib.songIdsOfAlbums(server.albums))
        assertEquals("Mine" to listOf("s3", "s1", "s3"), lib.playlistIds("p1")!!.let { (p, ids) -> p.name to ids })
        assertEquals(listOf("s7", "s1"), ids(lib.songsWithIds(listOf("s7", "not here", "s1"))))
        assertEquals(null, lib.songIdsThatPlay())
        playable = Playable(false, setOf("s7", "s2", "gone"), setOf("al-field notes", "al-neon tides"))
        assertEquals("in the library's order", listOf("s2", "s7"), lib.songIdsThatPlay())
        repeat(5) { assertEquals("shuffle takes only what plays", setOf("s2", "s7"), ids(lib.randomSongs(50)).toSet()) }
        assertEquals(listOf("s7"), ids(lib.randomSongs(50, "Folk")))
        playable = Playable(false)
        assertEquals(emptyList<Song>(), lib.randomSongs(50))
        assertEquals(asked, server.log.size)
    }

    /** A page is read again when something it shows changed, and only then. */
    @Test fun aChangeIsSaidForItsTablesOnly() = runBlocking {
        val lib = library()
        lib.check()
        withTimeout(10_000) { while (lib.stamp("song", "album").any { it == 0L }) kotlinx.coroutines.delay(5) } // the first read is told a moment later
        val first = lib.stamp("song") to lib.stamp("album", "kept")
        lib.check(SyncRules.Event.scanFinished)
        kotlinx.coroutines.delay(300)
        assertEquals("the same library again", first, lib.stamp("song") to lib.stamp("album", "kept"))
        lib.edited("s1", EditQueue.Shown("2026-12-23T00:00:00Z", 4, 1))
        withTimeout(10_000) { while (lib.stamp("song") == first.first) kotlinx.coroutines.delay(5) }
        assertEquals("albums didn't change", first.second, lib.stamp("album", "kept"))
    }

    @Test fun playCountsOfACompleteListAreKept() = runBlocking {
        val lib = library()
        lib.check()
        val listed = server.songs.map { if (it.id == "s6") it.copy(playCount = 40, played = "2026-12-22T10:00:00Z") else it }
        assertEquals("a part of it is no list", null, lib.counted(listed.drop(1)))
        assertEquals(0, lib.song("s6")!!.playCount)
        assertEquals(listed.map { it.id to it.playCount }, lib.counted(listed)!!.map { it.id to it.playCount })
        assertEquals("2026-12-22T10:00:00Z", lib.song("s6")!!.played)
    }

    /** Navidrome names no order for a genre's songs: a small library's come as they lie, a big one's by id. */
    @Test fun aGenresSongsComeInTheServersOrderWhicheverItIs() = runBlocking {
        for (byId in listOf(true, false)) {
            val s = V180Server(V180Server.big(400)).apply { genresById = byId }
            val lib = library(s, "genres$byId.db", "http://$byId.test")
            lib.check()
            assertEquals(byId, lib.sync.state.value!!.genresById)
            val asked = s.log.size
            for (g in lib.genres()) {
                val own = s.songs.filter { x -> x.genres.any { it.name == g.value } }.map { it.id }
                assertTrue("the two orders differ here", own != own.sorted())
                assertEquals(g.value, if (byId) own.sorted() else own, ids(lib.songsByGenre(g.value, 500)))
                assertEquals(g.value, (if (byId) own.sorted() else own).drop(3).take(5), ids(lib.songsByGenre(g.value, 5, 3)))
            }
            assertEquals("no request", asked, s.log.size)
        }
    }

    @Test fun recentlyAndMostPlayedAskTheServerWhileItAnswers() = runBlocking {
        val lib = library()
        lib.check()
        lib.albumList("recent", 10)
        assertEquals(1, server.log.count { "type=recent" in it })
        online.value = false
        assertEquals(listOf("Neon Tides", "Paper Moons"), lib.albumList("frequent", 10).map { it.name })
        lib.listened("s6", clock)
        assertEquals(listOf("Field Notes"), lib.albumList("recent", 10).map { it.name })
        assertEquals(1, lib.song("s6")!!.playCount)
        assertEquals(java.time.Instant.ofEpochMilli(clock).toString(), lib.song("s6")!!.played)
    }

    @Test fun anArtistOnlyHeardAsAGuestOpensToo() = runBlocking {
        val lib = library()
        lib.check()
        assertFalse(lib.artists().any { it.name == "Kairo" })
        assertEquals("Kairo", lib.artist("ar-kairo").name)
    }

    /** The server's own setting decides what is on an artist's page; its counts give it away. */
    @Test fun artistPagesFollowTheServersParticipationSetting() = runBlocking {
        val songs = V180Server.library() + V180Server.song("s8", "Duet", "Together", "Mira", 1, 2022, guests = listOf("Oda"))
        for (on in listOf(false, true)) {
            val s = V180Server(songs).also { it.participations = on }
            val lib = library(s, "p$on.db")
            lib.check()
            val asked = s.log.size
            assertEquals(if (on) listOf("Field Notes", "Together") else listOf("Field Notes"), lib.artist("ar-oda").album.map { it.name })
            assertEquals(asked, s.log.size)
        }
    }

    @Test fun whereTheTablesCantKnowTheServerIsAskedBehindAndItsAnswerKept() = runBlocking {
        // Two songs with the same number: only the server knows which comes first.
        val twice = listOf(V180Server.song("b", "Zebra", "Same", "Mira", 1), V180Server.song("a", "Apple", "Same", "Mira", 1))
        val s = V180Server(twice)
        val lib = library(s)
        lib.check()
        s.before = { e, _ ->
            if (e != "getAlbum") null else """{"subsonic-response":{"status":"ok","version":"1.16.1","type":"navidrome","serverVersion":"${s.version}","album":{"id":"al-same","name":"Same","songCount":2,"song":[{"id":"b","title":"Zebra"},{"id":"a","title":"Apple"}]}}}"""
        }
        val seen = Collections.synchronizedList(ArrayList<List<String>>())
        val job = lib.watch("album", "song", "kept") { album("al-same") }.onEach { seen += ids(it.song) }.launchIn(scope)
        withTimeout(10_000) { while (seen.size < 2) delay(5) }
        assertEquals(listOf(listOf("a", "b"), listOf("b", "a")), seen)
        repeat(3) { assertEquals(listOf("b", "a"), ids(lib.album("al-same").song)) }
        assertEquals(1, s.asked("getAlbum"))
        job.cancel()
        // The next full read starts afresh.
        s.lastScan = "2026-12-22T00:00:00Z"
        lib.check()
        lib.album("al-same")
        withTimeout(10_000) { while (s.asked("getAlbum") < 2) delay(5) }
    }

    @Test fun anotherKindOfServerIsAskedAboutDecades() = runBlocking {
        server.type = "gonic"
        val lib = library()
        lib.check()
        assertTrue(lib.isStored)
        assertEquals(1, lib.albumsByYear(1990, 1999).size)
        withTimeout(10_000) { while (server.log.none { "type=byYear" in it }) delay(5) }
    }

    // ---- reading ----

    @Test fun nothingNewMeansNothingRead() = runBlocking {
        val lib = library()
        lib.check()
        server.log.clear()
        lib.check(SyncRules.Event.serverBack)
        assertEquals(listOf("getPlaylists", "getScanStatus", "getStarred2"), server.log.map { it.substringBefore(' ') }.sorted())
        server.log.clear()
        lib.check(SyncRules.Event.appOpened) // within 5 minutes
        assertEquals(0, server.log.size)
        clock += 5 * 60_000
        lib.check(SyncRules.Event.appOpened)
        assertEquals(3, server.log.size)
    }

    @Test fun anEmptyPageInTheMiddleIsNotTheEnd() = runBlocking {
        val s = V180Server(V180Server.big(2_600))
        var failed = 0
        s.before = { e, p -> if (e == "search3" && p["songOffset"] == "1000" && failed++ == 0) V180Server.EMPTY_SEARCH else null }
        val lib = library(s)
        lib.check()
        assertTrue(lib.isStored)
        assertEquals("the hole was read again", 2, s.log.count { it.startsWith("search3") && "songOffset=1000" in it })
        assertEquals(s.songs.map { it.id }, ids(lib.allSongs()))
    }

    @Test fun aSearchThatStaysBrokenChangesNothing() = runBlocking {
        val lib = library()
        lib.check()
        server.lastScan = "2026-12-22T00:00:00Z"
        server.songs = server.songs.drop(1)
        server.before = { e, _ -> if (e == "search3") V180Server.EMPTY_SEARCH else null }
        lib.check(SyncRules.Event.serverBack)
        assertEquals(LibrarySync.Progress.Failed, lib.sync.progress.value)
        assertEquals(7, lib.songs(100, 0).size)
        server.before = { _, _ -> null }
        lib.check(SyncRules.Event.serverBack)
        assertEquals(6, lib.songs(100, 0).size)
    }

    @Test fun theSameNumberTwiceIsAccepted() = runBlocking {
        // Its albums claim a song more than it lists, both times the same: a file it can't show.
        val all = server.albums.mapIndexed { i, a -> a.copy(songCount = a.songCount + if (i == 0) 1 else 0, song = emptyList()) }
        val json = com.tonihk00.clearplay.data.api.SubsonicClient.json.encodeToString(kotlinx.serialization.builtins.ListSerializer(com.tonihk00.clearplay.data.api.Album.serializer()), all)
        server.albumList = json
        val lib = library()
        lib.check()
        assertTrue(lib.isStored)
        assertEquals("each time until two empty pages in a row", 2 * 3, server.asked("search3"))
        assertEquals(7, lib.songCount())
    }

    @Test fun theServerGoneAtAnyStepLeavesTheOldLibrary() = runBlocking {
        server.playlists = listOf(Playlist("p1", "Mine", 1, 1, null, "tester", listOf(server.songs[0]), "2026-12-01T00:00:00Z"))
        val lib = library()
        lib.check()
        val old = lib.songs(100, 0)
        // A server with other songs that breaks off after n answers, for every n a full read has.
        var n = 0
        while (true) {
            server.songs = V180Server.library().map { it.copy(title = "New ${it.title}") }
            server.playlists = listOf(Playlist("p1", "Mine", 1, 1, null, "tester", listOf(server.songs[0]), "2026-12-02T00:00:0${n % 10}Z"))
            server.lastScan = "2026-12-22T00:00:%02dZ".format(n)
            server.down = false
            var left = n
            server.before = { _, _ -> if (left-- <= 0) server.down = true; null }
            online.value = true
            val asked = server.log.size
            val job = scope.launch { withTimeout(30_000) { while (!server.down && lib.sync.progress.value !is LibrarySync.Progress.Idle || server.log.size == asked) delay(1); if (server.down) online.value = false } }
            lib.check(SyncRules.Event.serverBack)
            job.join()
            if (!server.down) break // it got through
            assertEquals("gone after $n answers", old, lib.songs(100, 0))
            assertEquals(listOf("s1"), ids(lib.playlist("p1").entry))
            n++
            assertTrue("$n", n < 40)
        }
        assertTrue("steps $n", n >= 8)
        assertTrue(lib.songs(100, 0).all { it.title.startsWith("New ") })
        assertTrue("told that the server may be gone", lost.isNotEmpty())
    }

    @Test fun aScanDuringTheReadThrowsItAwayAndReadsAfterIt() = runBlocking {
        val lib = library()
        lib.check()
        server.lastScan = "2026-12-22T00:00:00Z"
        var once = false
        server.before = { e, _ ->
            if (e == "search3" && !once) {
                once = true
                server.scanning = true
                server.lastScan = "2026-12-22T01:00:00Z"
                server.songs = server.songs.map { it.copy(title = "Scanned ${it.title}") }
                scope.launch { while (server.log.count { it.startsWith("getScanStatus") } < 5) delay(1); server.scanning = false }
            }
            null
        }
        lib.check(SyncRules.Event.serverBack)
        assertEquals("Scanned Opening", lib.song("s1")!!.title)
        assertEquals("2026-12-22T01:00:00Z", lib.sync.state.value!!.lastScan)
    }

    @Test fun deletedRenamedAndNewMusic() = runBlocking {
        val lib = library()
        lib.check()
        server.lastScan = "2026-12-22T00:00:00Z"
        server.songs = server.songs.filter { it.albumId != "al-field notes" }.map { if (it.id == "s3") it.copy(title = "Paper Suns") else it } +
            V180Server.song("n1", "Fresh", "Brand New", "Nova", 1, 2026)
        lib.check(SyncRules.Event.scanFinished)
        assertEquals(listOf("Brand New", "Neon Tides", "Paper Moons"), lib.albumList(size = 60).map { it.name })
        assertEquals("Paper Suns", lib.album("al-paper moons").song[0].title)
        assertEquals(listOf("Mira", "Nova", "Quiet Hours"), lib.artists().map { it.name })
        assertEquals(listOf("n1"), ids(lib.search("fresh").songs))
        assertEquals(emptyList<String>(), ids(lib.search("oak").songs))
        assertEquals(1, runCatching { lib.album("al-field notes") }.exceptionOrNull().let { if (it is SubsonicException && it.code == 70) 1 else 0 })
    }

    /** Navidrome 0.64 gave every song and album a new id. */
    @Test fun aNewServerVersionReadsEverythingAgain() = runBlocking {
        server.playlists = listOf(Playlist("p1", "Mine", 1, 1, null, "tester", listOf(server.songs[0]), "2026-12-01T00:00:00Z"))
        val lib = library()
        lib.check()
        server.version = "0.65.0 (ffffffff)"
        server.songs = server.songs.map { it.copy(id = "new-${it.id}") }
        server.playlists = listOf(server.playlists[0].copy(entry = listOf(server.songs[0]))) // the same `changed`
        lib.check(SyncRules.Event.serverBack)
        assertEquals("new-s1", lib.songs(1, 0).single().id)
        assertEquals(listOf("new-s1"), ids(lib.playlist("p1").entry))
        assertNull(lib.song("s1"))
    }

    @Test fun aBigLibraryWaitsForWifiAndReloadDoesnt() = runBlocking {
        val s = V180Server(V180Server.big(5_010))
        unmetered = false
        val lib = library(s)
        lib.check()
        assertEquals(LibrarySync.Progress.WaitsForWifi, lib.sync.progress.value)
        assertFalse(lib.isStored)
        assertEquals("the server answers meanwhile", 60, lib.albumList(size = 60).size)
        unmetered = true
        lib.sync.networkIsFree()
        withTimeout(60_000) { lib.sync.join() }
        assertTrue(lib.isStored)
        assertEquals(5_010, lib.songCount())
        unmetered = false
        s.log.clear()
        lib.check(SyncRules.Event.reload)
        assertTrue(s.asked("search3") >= 11)
    }

    @Test fun aReadIsTheSameLibraryAgain() = runBlocking {
        val lib = library()
        lib.check()
        val seen = Collections.synchronizedList(ArrayList<Int>())
        val job = lib.watch("album", "song", "kept") { albumList(size = 60) }.onEach { seen += it.size }.launchIn(scope)
        withTimeout(10_000) { while (seen.isEmpty()) delay(5) }
        lib.check(SyncRules.Event.reload)
        delay(200)
        assertEquals("an open page isn't touched by a read that found nothing new", listOf(3), seen)
        job.cancel()
    }

    @Test fun aDamagedFileIsReadAgain() = runBlocking {
        val first = library()
        first.check()
        first.close()
        open.remove(first)
        folder.resolve("lib.db").let { f -> f.writeBytes(ByteArray(f.length().toInt()) { 7 }) }
        val lib = library()
        assertEquals("the server answers", 7, lib.songs(100, 0).size)
        assertFalse(lib.isStored)
        lib.check(SyncRules.Event.appOpened)
        assertTrue(lib.isStored)
        assertEquals(7, lib.songs(100, 0).size)
    }

    // ---- accounts ----

    @Test fun switchingAccountsDuringARead() = runBlocking {
        val a = library()
        val gate = CompletableDeferred<Unit>()
        server.before = { e, _ -> if (e == "search3") gate.await(); null }
        a.sync.event(SyncRules.Event.signIn)
        withTimeout(10_000) { while (server.asked("search3") == 0) delay(5) }
        val other = V180Server(listOf(V180Server.song("o1", "Other", "Elsewhere", "Else")))
        a.close()
        open.remove(a)
        val b = library(other, "b.db", "http://other.test")
        b.check()
        gate.complete(Unit)
        delay(100)
        assertEquals(listOf("o1"), ids(b.songs(10, 0)))
        // Back: nothing of the broken-off read is there, and it is read in full.
        server.before = { _, _ -> null }
        val again = library()
        assertFalse(again.isStored)
        again.check()
        assertEquals(7, again.songs(100, 0).size)
    }

    @Test fun aNewLoginKeepsTheSameLibrary() = runBlocking {
        val lib = library()
        lib.check()
        val c2 = server.client()
        lib.use(c2)
        assertSame(c2, lib.client)
        assertEquals(7, lib.songs(100, 0).size)
    }

    @Test fun signingOutDeletesTheFile() = runBlocking {
        val lib = library()
        lib.check()
        assertTrue(folder.resolve("lib.db").exists())
        lib.close(delete = true)
        open.remove(lib)
        assertEquals(emptyList<String>(), folder.list().orEmpty().toList())
    }

    // ---- playlists ----

    @Test fun onlyChangedPlaylistsAreRead() = runBlocking {
        fun list(id: String, changed: String, vararg i: Int) = Playlist(id, "List $id", i.size, 1, null, "tester", i.map { server.songs[it] }, changed)
        server.playlists = listOf(list("a", "1", 0), list("b", "1", 1, 2), list("c", "1", 3))
        val lib = library()
        lib.check()
        assertEquals(3, server.asked("getPlaylist"))
        server.playlists = listOf(list("a", "1", 0), list("b", "2", 2, 1), list("d", "1", 4))
        server.log.clear()
        lib.check(SyncRules.Event.serverBack)
        assertEquals(setOf("getPlaylist id=b", "getPlaylist id=d"), server.log.filter { it.startsWith("getPlaylist ") }.toSet())
        assertEquals(listOf("a", "b", "d"), lib.playlists().map { it.id })
        assertEquals(listOf("s3", "s2"), ids(lib.playlist("b").entry))
    }

    @Test fun aSmartPlaylistIsReadAgainWhenItsTimeIsUp() = runBlocking {
        fun smart(until: Long, vararg i: Int) = Playlist("s", "Smart", i.size, 1, null, "tester", i.map { server.songs[it] }, "1", readonly = true, validUntil = java.time.Instant.ofEpochMilli(until).toString())
        server.playlists = listOf(smart(clock + 60_000, 0, 1))
        val lib = library()
        lib.check()
        server.playlists = listOf(smart(clock + 60_000, 2, 3))
        assertEquals(listOf("s1", "s2"), ids(lib.playlist("s").entry)) // still valid: from the phone
        assertEquals(1, server.asked("getPlaylist"))
        clock += 61_000
        lib.playlist("s")
        withTimeout(10_000) { while (ids(lib.playlist("s").entry) != listOf("s3", "s4")) delay(5) }
    }

    @Test fun aPlaylistWithASongTheLibraryLacksComesFromTheServer() = runBlocking {
        val extra = V180Server.song("x9", "Not read yet", "Later", "Mira")
        server.playlists = listOf(Playlist("p", "P", 2, 1, null, "tester", listOf(server.songs[0], extra), "1"))
        val lib = library()
        lib.check()
        assertEquals(listOf("s1", "x9"), ids(lib.playlist("p").entry))
        online.value = false
        assertEquals(listOf("s1"), ids(lib.playlist("p").entry))
    }

    // ---- likes on top ----

    @Test fun aLikeMadeDuringAReadStays() = runBlocking {
        val lib = library()
        lib.check()
        server.lastScan = "2026-12-22T00:00:00Z"
        server.before = { e, _ ->
            if (e == "getPlaylists") { // its songs are read already, without the like
                val shown = edits.toggleLike(lib.song("s1")!!)!!
                lib.edited("s1", shown)
            }
            null
        }
        lib.check(SyncRules.Event.serverBack)
        assertTrue(lib.song("s1")!!.isStarred)
        assertEquals(setOf("s1", "s5"), ids(lib.starred().songs).toSet())
    }

    @Test fun aLikeTakenBackElsewhereDoesntStickHere() = runBlocking {
        val lib = library()
        lib.check()
        val song = lib.song("s1")!!
        lib.edited("s1", edits.toggleLike(song)!!)
        val c = lib.client
        edits.flush(c.server, sender(c))
        assertTrue(edits.apply(song).isStarred)
        server.songs = server.songs.map { if (it.id == "s1") it.copy(starred = null) else it }
        clock = System.currentTimeMillis() + 60_000
        lib.check(SyncRules.Event.serverBack)
        assertFalse(lib.song("s1")!!.isStarred)
        assertFalse("also a song loaded earlier, e.g. in the queue", edits.apply(song.copy(starred = "2026")).isStarred)
    }

    private fun sender(c: com.tonihk00.clearplay.data.api.SubsonicClient) = object : EditQueue.Sender {
        override suspend fun like(id: String, on: Boolean) = if (on) c.star(id) else c.unstar(id)
        override suspend fun rate(id: String, rating: Int) = c.setRating(id, rating)
    }

    // ---- size ----

    /** 50,538 songs, as on the big test rig: read, stored, searched. Times are only printed (the phone's count). */
    @Test fun aBigLibrary() = runBlocking {
        val s = V180Server(V180Server.big(50_538))
        val lib = library(s)
        val t0 = System.nanoTime()
        withTimeout(180_000) { lib.sync.event(SyncRules.Event.signIn); lib.sync.join() }
        val t1 = System.nanoTime()
        assertEquals(50_538, lib.songCount())
        assertEquals(5_054, lib.albumList(size = Int.MAX_VALUE).size)
        val queries = listOf("g", "go", "gol", "golden", "golden s", "silver 9", "artist 01", "zzz", "9")
        val times = queries.map { q -> val a = System.nanoTime(); lib.search(q).songs.size to (System.nanoTime() - a) / 1_000_000 }
        println("50,538 songs: read in ${(t1 - t0) / 1_000_000} ms, file ${folder.resolve("lib.db").length() / 1_000_000} MB, searches (found to ms) ${queries.zip(times)}")
        val r = lib.search("golden")
        assertEquals(60, r.songs.size)
        assertTrue(r.songs.all { it.title.startsWith("Golden") })
        assertEquals(r.songs.sortedByDescending { it.playCount }.map { it.playCount }, r.songs.map { it.playCount })
        val requests = s.log.size
        assertTrue("$requests requests", requests < 130)
    }
}
