package com.tonihk00.clearplay

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.ArtistRef
import com.tonihk00.clearplay.data.api.GenreRef
import com.tonihk00.clearplay.data.api.ItemDate
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.library.ALBUM_DIFFERS
import com.tonihk00.clearplay.data.library.AlbumArtistNew
import com.tonihk00.clearplay.data.library.AlbumArtistRow
import com.tonihk00.clearplay.data.library.AlbumNew
import com.tonihk00.clearplay.data.library.AlbumRow
import com.tonihk00.clearplay.data.library.ArtistRow
import com.tonihk00.clearplay.data.library.EditedSong
import com.tonihk00.clearplay.data.library.GenreRow
import com.tonihk00.clearplay.data.library.LibraryDao
import com.tonihk00.clearplay.data.library.LibraryDb
import com.tonihk00.clearplay.data.library.LibraryStore
import com.tonihk00.clearplay.data.library.Liked
import com.tonihk00.clearplay.data.library.PlaylistRow
import com.tonihk00.clearplay.data.library.ReadPlaylists
import com.tonihk00.clearplay.data.library.SONG_DIFFERS
import com.tonihk00.clearplay.data.library.SearchText
import com.tonihk00.clearplay.data.library.SongGenreNew
import com.tonihk00.clearplay.data.library.SongGenreRow
import com.tonihk00.clearplay.data.library.SongNew
import com.tonihk00.clearplay.data.library.SongRow
import com.tonihk00.clearplay.data.library.StateRow
import com.tonihk00.clearplay.data.library.inParts
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File

/**
 * 1.8.0 C1: every query of the library store on a real SQLite. Runs twice: on the JVM (V180StoreTest) and
 * on an emulator with Android 8 (V180StoreDeviceTest), whose SQLite 3.18 lacks what newer ones have.
 */
abstract class LibraryStoreChecks {
    abstract val context: Context
    private lateinit var file: File
    private lateinit var store: LibraryStore

    @Before fun open() {
        file = context.filesDir.resolve("library/checks.db")
        SQLiteDatabase.deleteDatabase(file)
        store = LibraryStore(context, file)
    }

    @After fun close() = runBlocking { store.close(delete = true) }

    private fun song(id: String, title: String, album: String = "a1", artist: String = "Mira", track: Int? = 1, year: Int? = 2020, plays: Int = 0, starred: String? = null, genres: List<String> = listOf("Pop"), disc: Int? = null) =
        Song(
            id = id, title = title, artist = artist, artistId = "ar-$artist", album = "Album $album", albumId = album, duration = 100, track = track, discNumber = disc, year = year,
            genre = genres.firstOrNull(), starred = starred, playCount = plays, genres = genres.map(::GenreRef), albumArtists = listOf(ArtistRef("ar-$artist", artist)), displayAlbumArtist = artist,
        )

    private suspend fun LibraryDao.read(songs: List<Song>, albums: List<Album>, onTop: List<EditedSong> = emptyList(), lists: ReadPlaylists = ReadPlaylists(emptyList(), emptyMap())): Int {
        dropRead()
        addAlbumPage(albums.mapIndexed { i, a -> AlbumNew(AlbumRow.of(a, i)) }, albums.flatMap { a -> a.artists.map { AlbumArtistNew(AlbumArtistRow(it.id!!, 0, a.id)) } })
        addSongPage(songs.mapIndexed { i, s -> SongNew(SongRow.of(s, i)) }, songs.flatMap { s -> s.genres.map { SongGenreNew(SongGenreRow(it.name, s.id)) } }, emptyList())
        return swapRead(
            albums.flatMap { it.artists }.distinct().mapIndexed { i, a -> ArtistRow.of(Artist(a.id!!, a.name!!, albums.count { x -> a in x.artists }), i) },
            songs.flatMap { it.genres }.groupingBy { it.name }.eachCount().entries.mapIndexed { i, (n, c) -> GenreRow(n, i, c, 1) },
            lists, listOf(StateRow("songs", "${songs.size}")), onTop,
        )
    }

    private fun record(id: String, name: String = "Album $id", artist: String = "Mira", date: ItemDate? = null, release: ItemDate? = null, songs: Int = 1, plays: Int = 0, created: String? = null) =
        Album(id = id, name = name, artist = artist, artistId = "ar-$artist", songCount = songs, artists = listOf(ArtistRef("ar-$artist", artist)), originalReleaseDate = date, releaseDate = release, playCount = plays, created = created)

    @Test fun aSongComesBackAsItWas() = runBlocking {
        val s = Song(
            id = "x", title = "Ågot’s Tune", artist = "A • B", artistId = "a", album = "Al", albumId = "al", coverArt = "mf-1", duration = 61, track = 3, discNumber = 2, year = 1999, genre = "Folk",
            starred = "2026-11-01T10:00:00.5Z", userRating = 4, suffix = "flac", bitRate = 900, samplingRate = 96_000, bitDepth = 24, playCount = 7, size = 5_000_000_000, contentType = "audio/flac",
            albumArtists = listOf(ArtistRef("a", "A"), ArtistRef("b", "B")), displayAlbumArtist = "A & B", genres = listOf(GenreRef("Folk"), GenreRef("Nordic")), played = "2026-12-01T00:00:00Z",
        )
        val a = Album("al", "Al", "A • B", "a", "al-1", 1, 61, 1999, "Folk", "2026-10-01T00:00:00Z", emptyList(), listOf(ArtistRef("a", "A")), listOf(GenreRef("Folk")), "2026-01-01T00:00:00Z", "2026-12-01T00:00:00Z", 7)
        store.use { read(listOf(s), listOf(a)) }
        assertEquals(s, store.use { song("x") }!!.toSong())
        assertEquals(a, store.use { album("al") }!!.toAlbum())
    }

    /** SONG_DIFFERS and ALBUM_DIFFERS name every column: one left out would never be updated. */
    @Test fun noColumnIsForgottenWhenRowsAreCompared() = runBlocking {
        store.use { states() }
        SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READONLY).use { db ->
            fun columns(table: String) = db.rawQuery("PRAGMA table_info($table)", null).use { c -> generateSequence { if (c.moveToNext()) c.getString(1) else null }.toList() }
            for ((table, differs) in listOf("song" to SONG_DIFFERS, "album" to ALBUM_DIFFERS)) {
                assertEquals(columns(table), columns("${table}_new"))
                val named = differs.split(" OR ").map { it.substringAfter("o.").substringBefore(" ") }
                assertEquals(columns(table) - "id", named)
                for (n in named) assertTrue(n, "o.$n IS NOT n.$n" in differs)
            }
        }
    }

    @Test fun aReadThatFoundNothingNewWritesNothing() = runBlocking {
        val songs = List(40) { song("s$it", "Song $it", "a${it / 10}") }
        val albums = List(4) { record("a$it", songs = 10) }
        assertEquals(0, store.use { read(songs, albums) }) // all new: nothing was changed or gone
        fun rowids() = SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READONLY).use { db ->
            db.rawQuery("SELECT rowid, id FROM song ORDER BY id", null).use { c -> generateSequence { if (c.moveToNext()) c.getLong(0) to c.getString(1) else null }.toList() }
        }
        val before = rowids()
        assertEquals(0, store.use { read(songs, albums) })
        assertEquals(before, rowids())
        // One title changed, one song gone, one new.
        val next = songs.map { if (it.id == "s3") it.copy(title = "Renamed") else it }.dropLast(1) + song("s99", "New", "a3")
        assertEquals(2, store.use { read(next, albums) })
        assertEquals(next, store.use { songs(100, 0) }.map { it.toSong() })
        assertEquals(before.filter { it.second !in setOf("s3", "s39") }, rowids().filter { it.second !in setOf("s3", "s99") })
        assertEquals(listOf("s3"), find("renamed"))
        assertEquals(emptyList<String>(), find("song 3 nothing"))
    }

    @Test fun albumSongsInDiscAndTrackOrder() = runBlocking {
        val s = listOf(song("d2t1", "x", disc = 2, track = 1), song("d1t2", "x", disc = 1, track = 2), song("d1t1", "x", disc = 1, track = 1), song("none", "x", disc = null, track = null), song("other", "x", "a2"))
        store.use { read(s, listOf(record("a1"), record("a2"))) }
        assertEquals(listOf("none", "d1t1", "d1t2", "d2t1"), store.use { songsOfAlbum("a1") }.map { it.id })
    }

    @Test fun decadesGoByTheSongsYearsAndSortByDate() = runBlocking {
        val s = listOf(
            song("1", "x", "both", year = 1998), song("2", "x", "both", year = 2003), song("3", "x", "old", year = 1991), song("4", "x", "untagged", year = null),
            song("5", "x", "half", year = 0), song("6", "x", "half", year = 1995), song("7", "x", "dated", year = 1999), song("8", "x", "B", year = 1999), song("9", "x", "a", year = 1999),
        )
        val albums = listOf(record("both"), record("old"), record("untagged"), record("half"), record("dated", date = ItemDate(1994, 5)), record("B", name = "B"), record("a", name = "a"))
        store.use { read(s, albums) }
        // By original date, else by the last year; then by name, capitals first, as the server's plain sort has it.
        assertEquals(listOf("old", "dated", "half", "B", "a", "both"), store.use { albumsOfYears(1990, 1999) }.map { it.id })
        assertEquals(listOf("both"), store.use { albumsOfYears(2000, 2009) }.map { it.id })
        assertEquals(emptyList<String>(), store.use { albumsOfYears(0, 0) }.filter { it.id != "untagged" }.map { it.id })
    }

    @Test fun genresInAnyCaseByIdAndSongsWithSeveral() = runBlocking {
        val s = listOf(song("c", "x", genres = listOf("Rock", "Pop")), song("a", "x", genres = listOf("Pop")), song("b", "x", genres = listOf("Rock")))
        store.use { read(s, listOf(record("a1"))) }
        assertEquals(listOf("b", "c"), store.use { songsOfGenreById("rock", 100, 0) }.map { it.id })
        assertEquals(listOf("c"), store.use { songsOfGenreById("Rock", 1, 1) }.map { it.id })
        assertEquals("as they lie in the library", listOf("c", "b"), store.use { songsOfGenre("Rock", 100, 0) }.map { it.id })
        assertEquals(2, store.use { songCountOfGenre("POP") })
        assertEquals(setOf("a", "c"), store.use { songsRandomOfGenre("pop", 10) }.mapTo(HashSet()) { it.id })
    }

    private suspend fun find(q: String, limit: Int = 60): List<String> = store.use {
        val words = SearchText.words(q)
        val first = songsBeginning(words, words + SearchText.END, limit)
        val match = SearchText.match(q)!!
        val more = songsContaining(match, words, words + SearchText.END, limit - first.size)
        assertEquals(more, songsContainingOfMany(match, words, words + SearchText.END, limit - first.size).let { many -> songsAtRows(many).sortedWith(compareBy({ -it.row.playCount }, { it.row.pos })).map { it.at } })
        val rows = songsAtRows(first + more).associateBy { it.at }
        (first + more).map { rows.getValue(it).row.id }
    }

    @Test fun searchOrder() = runBlocking {
        val s = listOf(
            song("contains", "All My Love", plays = 50), song("begins", "Lovely Day", plays = 3), song("exact", "Love", plays = 0), song("beginsMore", "Love Story", plays = 9),
            song("album", "Other", album = "a2", plays = 1), song("inside", "Glove", plays = 99),
        )
        store.use { read(s, listOf(record("a1"), record("a2"))) }
        assertEquals(listOf("exact", "beginsMore", "begins", "contains"), find("love"))
        assertEquals(listOf("exact", "beginsMore", "begins", "contains"), find("LÖVE"))
        assertEquals(listOf("beginsMore"), find("lo sto"))
        assertEquals("the whole of \"album a2\" is in the album's name", listOf("album"), find("a2 album"))
        assertEquals("one letter", setOf("exact", "beginsMore", "begins", "contains"), find("l").toSet())
        assertEquals(emptyList<String>(), find("glove love"))
    }

    @Test fun searchTakesAnyLetters() = runBlocking {
        val s = listOf(
            song("no", "Bjørnstjerne", artist = "Mø"), song("pl", "Miłość", artist = "Zażółć"), song("de", "Straße", artist = "Größe"), song("fr", "Cœur", artist = "Æon"),
            song("jp", "夜に駆ける", artist = "YOASOBI"), song("ko", "사랑해요", artist = "아이유"), song("ru", "Подмосковные вечера", artist = "Ёлка"), song("ac", "T.N.T.", artist = "AC/DC"), song("dont", "Don't Stop", artist = "Q"),
        )
        store.use { read(s, listOf(record("a1"))) }
        for ((q, id) in listOf(
            "bjornstj" to "no", "bjørn" to "no", "mo" to "no", "milosc" to "pl", "zazolc" to "pl", "strasse" to "de", "straße" to "de", "grosse" to "de", "coeur" to "fr", "aeon" to "fr",
            "駆ける" to "jp", "夜" to "jp", "に駆" to "jp", "랑해" to "ko", "아이유" to "ko", "вечера" to "ru", "елка" to "ru", "acdc" to "ac", "ac/dc" to "ac", "ac dc" to "ac", "tnt" to "ac", "dont" to "dont", "don't" to "dont",
        )) assertEquals(q, listOf(id), find(q))
    }

    @Test fun nothingTypedIsAnOperator() = runBlocking {
        store.use { read(listOf(song("1", "Cats or Dogs"), song("2", "Near Not And")), listOf(record("a1"))) }
        for (q in listOf("cats OR zebra", "cats NOT dogs", "\"cats", "cats*", "title:cats", "-cats", "(cats", "cats NEAR/2 dogs", "'; DROP TABLE song; --")) {
            val words = SearchText.match(q)
            if (words != null) find(q) // must not throw
        }
        assertEquals(listOf("1"), find("cats or"))
        assertEquals(emptyList<String>(), find("cats OR zebra"))
        assertEquals(listOf("2"), find("near NOT and"))
        assertNull(SearchText.match("  ... !? "))
    }

    @Test fun albumsAndArtistsInSearch() = runBlocking {
        val albums = listOf(record("1", "Love", plays = 0), record("2", "Lovers Rock", plays = 5), record("3", "Lovely", plays = 9), record("4", "Big Love", plays = 100), record("5", "Other", artist = "Love Unlimited"))
        store.use { read(albums.map { song("s${it.id}", "x", it.id, it.artist!!) }, albums) }
        val end = "love" + SearchText.END
        assertEquals(listOf("1", "3", "2", "4", "5"), store.use { albumsMatching("\"love*\"", "love", end, 18) }.map { it.id })
        assertEquals(listOf("Love Unlimited"), store.use { artistsWith("unlim") }.map { it.name })
        assertEquals(listOf("3"), store.use { albumsWithSign("vel", 5) }.map { it.id })
    }

    @Test fun likesRatingsAndListensAlsoReachAReadThatIsUnderWay() = runBlocking {
        store.use { read(listOf(song("1", "x"), song("2", "y")), listOf(record("a1", songs = 2))) }
        store.use {
            // The next read is past song 1 …
            dropRead()
            addAlbumPage(listOf(AlbumNew(AlbumRow.of(record("a1", songs = 2), 0))), emptyList())
            addSongPage(listOf(SongNew(SongRow.of(song("1", "x"), 0))), emptyList(), emptyList())
            // … when the user likes and rates it and a listen is counted.
            setLike("1", "2026-12-23T10:00:00Z")
            setRating("1", 4)
            addListen("1", "2026-12-23T10:05:00Z")
            assertEquals("2026-12-23T10:00:00Z", song("1")!!.starred)
            addSongPage(listOf(SongNew(SongRow.of(song("2", "y"), 1))), emptyList(), emptyList())
            swapRead(emptyList(), emptyList(), ReadPlaylists(emptyList(), emptyMap()), emptyList(), emptyList())
        }
        val s = store.use { song("1") }!!
        assertEquals(listOf("2026-12-23T10:00:00Z", 4, 1, "2026-12-23T10:05:00Z"), listOf(s.starred, s.userRating, s.playCount, s.played))
        assertEquals(listOf("1"), store.use { songsLiked() }.map { it.id })
        assertEquals(1, store.use { album("a1") }!!.playCount)
    }

    @Test fun whatWaitsStaysOnTopOfFreshRows() = runBlocking {
        val s = listOf(song("1", "x", starred = "2026-01-01T00:00:00Z"), song("2", "y"), song("3", "z"))
        store.use { read(s, listOf(record("a1", songs = 3)), onTop = listOf(EditedSong("1", false, null, null), EditedSong("2", true, "2026-12-23T10:00:00Z", 5))) }
        assertEquals(listOf(null to 0, "2026-12-23T10:00:00Z" to 5, null to 0), store.use { songs(10, 0) }.map { it.starred to it.userRating })
        // A light refresh says otherwise, but 1 and 2 still wait here; 3 was liked on another device.
        store.use { storeLight(listOf(Liked("1", "2026-01-01T00:00:00Z", 0), Liked("3", "2026-12-01T00:00:00Z", 0)), emptyList(), emptyList(), ReadPlaylists(emptyList(), emptyMap()), emptyList(), setOf("1", "2")) }
        assertEquals(listOf("2", "3"), store.use { songsLiked() }.map { it.id })
        store.use { storeLight(emptyList(), listOf(Liked("a1", "2026-12-02T00:00:00Z", 0)), listOf(ArtistRow.of(Artist("guest", "Guest", starred = "2026-12-02T00:00:00Z"), null)), ReadPlaylists(emptyList(), emptyMap()), emptyList(), emptySet()) }
        assertEquals(emptyList<String>(), store.use { songsLiked() }.map { it.id })
        assertEquals(listOf("a1"), store.use { albumsLiked() }.map { it.id })
        assertEquals(listOf("Guest"), store.use { artistsLiked() }.map { it.name })
        assertFalse(store.use { artists() }.any { it.id == "guest" })
    }

    private fun list(id: String, pos: Int, n: Int) = PlaylistRow(id, pos, "List $id", n, 0, null, "me", "2026", false, null, false, null)

    @Test fun playlistsKeepTheirOrderAndRepeats() = runBlocking {
        val s = List(5) { song("$it", "Song $it") }
        store.use { read(s, listOf(record("a1", songs = 5)), lists = ReadPlaylists(listOf(list("p", 0, 3), list("q", 1, 1)), mapOf("p" to listOf("3", "0", "3"), "q" to listOf("1")))) }
        assertEquals(listOf("3", "0", "3"), store.use { songsOfPlaylist("p") }.map { it.id })
        // Only q is read again; p is gone from a later list.
        store.use { storePlaylists(ReadPlaylists(listOf(list("q", 0, 2)), mapOf("q" to listOf("1", "gone")))) }
        assertEquals(listOf("q"), store.use { playlists() }.map { it.id })
        assertEquals(0, store.use { playlistSize("p") })
        assertEquals(2 to listOf("1"), store.use { playlistSize("q") to songsOfPlaylist("q").map { it.id } })
    }

    @Test fun moreIdsThanSqliteTakesParameters() = runBlocking {
        val s = List(2_500) { song("s$it", "Song $it", "a${it / 100}") }
        store.use { read(s, List(25) { record("a$it", songs = 100) }) }
        assertEquals(2_500, inParts(s.map { it.id }) { ids -> store.use { songsIn(ids) } }.size)
        assertEquals(listOf("s2490", "s2491"), store.use { songsAt(2_490, 2_492) }.map { it.id })
        assertEquals(50, store.use { songsRandom(50) }.distinct().size)
        assertEquals(2_500, store.use { songCount() })
    }

    @Test fun aSongListedTwiceLeavesNoGap() = runBlocking {
        store.use {
            dropRead()
            addSongPage(listOf("a", "b", "a", "c").mapIndexed { i, id -> SongNew(SongRow.of(song(id, id), i)) }, emptyList(), emptyList())
            assertEquals(3 to 4, readSongs() to readSongsEnd())
            closeSongGaps()
            assertEquals(3, readSongsEnd())
            swapRead(emptyList(), emptyList(), ReadPlaylists(emptyList(), emptyMap()), emptyList(), emptyList())
        }
        assertEquals(listOf("a", "b", "c"), store.use { songsAt(0, 3) }.map { it.id })
    }

    // ---- the file ----

    @Test fun whatWasStoredIsThereAfterReopening() = runBlocking {
        store.use { read(listOf(song("1", "x")), listOf(record("a1"))) }
        store.close()
        store = LibraryStore(context, file)
        assertEquals(listOf("1"), store.use { songs(10, 0) }.map { it.id })
    }

    @Test fun aFileThatIsNoDatabaseIsReplaced() = runBlocking {
        file.parentFile!!.mkdirs()
        file.writeText("this is not a database, ".repeat(400))
        assertEquals(emptyList<StateRow>(), store.use { states() })
        store.use { put(listOf(StateRow("k", "v"))) }
        assertEquals("v", store.use { states() }.single().value)
    }

    @Test fun anotherVersionIsReplaced() = runBlocking {
        store.use { read(listOf(song("1", "x")), listOf(record("a1"))) }
        store.close()
        for (v in listOf(LibraryDb.VERSION + 1, 99)) {
            SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE).use { it.version = v }
            store = LibraryStore(context, file)
            assertEquals("version $v", emptyList<SongRow>(), store.use { songs(10, 0) })
            store.close()
        }
        store = LibraryStore(context, file)
    }

    /** The same version number with other tables (a test build in between): Room refuses it, so it goes too. */
    @Test fun otherTablesUnderTheSameVersionAreReplaced() = runBlocking {
        store.use { read(listOf(song("1", "x")), listOf(record("a1"))) }
        store.close()
        SQLiteDatabase.openDatabase(file.path, null, SQLiteDatabase.OPEN_READWRITE).use { it.execSQL("UPDATE room_master_table SET identity_hash = 'x'") }
        store = LibraryStore(context, file)
        assertEquals(emptyList<SongRow>(), store.use { songs(10, 0) })
    }

    @Test fun damageFoundWhileReadingIsReplaced() = runBlocking {
        store.use { read(List(3_000) { song("s$it", "Song $it", "a1") }, listOf(record("a1", songs = 3_000))) }
        store.close() // all of it is in the main file now
        val bytes = file.readBytes()
        for (i in 4096 * 8 until bytes.size) bytes[i] = 0x5A
        file.writeBytes(bytes)
        store = LibraryStore(context, file)
        val was = store.replaced.value
        val r = runCatching { store.use { songs(5_000, 0) } }
        // Found when opening (then the store is simply empty) or when reading (then this call says so).
        assertTrue("$r", r.exceptionOrNull() is LibraryStore.Replaced || r.getOrNull()?.isEmpty() == true)
        if (r.isFailure) assertEquals(was + 1, store.replaced.value)
        assertEquals(emptyList<SongRow>(), store.use { songs(10, 0) })
    }

    @Test fun onlyTheLastThreeAccountsStay() = runBlocking {
        val folder = file.parentFile!!.also { it.mkdirs() }
        folder.listFiles()?.forEach { it.delete() }
        for (i in 1..5) folder.resolve("acc$i.db").apply { writeText("x"); setLastModified(1_000_000L * i) }
        folder.resolve("acc1.db-wal").writeText("x")
        LibraryStore.keepLast(context, folder.resolve("acc2.db"))
        assertEquals(setOf("acc2.db", "acc4.db", "acc5.db"), folder.list()!!.toSet())
        assertNotNull(folder.listFiles()?.forEach { it.delete() })
    }
}
