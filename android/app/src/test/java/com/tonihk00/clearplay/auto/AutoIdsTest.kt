package com.tonihk00.clearplay.auto

import com.tonihk00.clearplay.player.AutoId
import com.tonihk00.clearplay.player.AutoIds
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

/** 1.6.2 section 4: Android Auto media ids (plain JVM). */
class AutoIdsTest {
    private val every = listOf(
        AutoId.Root, AutoId.Recent, AutoId.Message,
        AutoId.Tab(AutoId.TabKind.Home), AutoId.Tab(AutoId.TabKind.Library), AutoId.Tab(AutoId.TabKind.Playlists), AutoId.Tab(AutoId.TabKind.Downloads),
        AutoId.LibAlbums, AutoId.LibArtists, AutoId.Favourites, AutoId.Resume, AutoId.Shuffle,
        AutoId.AlbumList("newest"), AutoId.AlbumList("recent"), AutoId.AlbumList("frequent"),
        AutoId.Artist("ar-1"), AutoId.Album("al-5Ab3_67a1b2c3"), AutoId.ShuffleAlbum("al-1"), AutoId.Playlist("pl 1"), AutoId.DownloadedAlbum("al-9"),
        AutoId.Song("album", "al-1", "mf-1"), AutoId.Song("playlist", "p1", "mf-2"), AutoId.Song("fav", "", "mf-3"),
        AutoId.Song("dl-album", "song:mf-4", "mf-4"), AutoId.Song("search-album", "", "mf-5"),
        AutoId.Letter(AutoId.LetterList.Albums, "A"), AutoId.Letter(AutoId.LetterList.Artists, "Я"),
        AutoId.Letter(AutoId.LetterList.Albums, "#"), AutoId.Letter(AutoId.LetterList.Artists, "other"),
        AutoId.Letter(AutoId.LetterList.Albums, "T", "ta", "th"), AutoId.Letter(AutoId.LetterList.Albums, "T", "the best of", "the best of", 3),
        AutoId.Letter(AutoId.LetterList.Albums, "#", "😀 /:%", "😀~"), AutoId.Letter(AutoId.LetterList.Albums, "#", "", "", 1),
    )

    @Test fun everyKindRoundTrips() {
        for (id in every) assertEquals(AutoIds.encode(id), id, AutoIds.parse(AutoIds.encode(id)))
    }

    @Test fun theNamesInTheBrief() {
        assertEquals("tab/home", AutoIds.encode(AutoId.Tab(AutoId.TabKind.Home)))
        assertEquals("tab/downloads", AutoIds.encode(AutoId.Tab(AutoId.TabKind.Downloads)))
        assertEquals("lib/albums", AutoIds.encode(AutoId.LibAlbums))
        assertEquals("artist/ar-1", AutoIds.encode(AutoId.Artist("ar-1")))
        assertEquals("shuffle-album/al-1", AutoIds.encode(AutoId.ShuffleAlbum("al-1")))
        assertEquals("dl-album/al-1", AutoIds.encode(AutoId.DownloadedAlbum("al-1")))
        assertEquals("fav", AutoIds.encode(AutoId.Favourites))
        assertEquals("song/album/al-1/mf-1", AutoIds.encode(AutoId.Song("album", "al-1", "mf-1")))
        assertEquals("song/search-album/al-1/mf-1", AutoIds.encode(AutoId.Song("search-album", "al-1", "mf-1")))
    }

    @Test fun colonsAndSlashesStayInsideTheirPart() {
        val odd = listOf(
            "local:12345", "srv:http://host:4533|id", "song:mf-1", "a/b/c", "100%", "%41", "space and+plus", "ünïcödé", "日本語", "😀", "?#&=", "..", "",
        )
        for (s in odd) {
            val ids = listOfNotNull(
                AutoId.Song("album", s, "x"), AutoId.Song("dl-album", "x", s).takeIf { s.isNotEmpty() },
                AutoId.Album(s).takeIf { s.isNotEmpty() }, AutoId.Artist(s).takeIf { s.isNotEmpty() },
            )
            for (id in ids) {
                val enc = AutoIds.encode(id)
                assertFalse("no ':' in $enc", enc.contains(':'))
                assertEquals(enc, id, AutoIds.parse(enc))
            }
        }
        assertEquals(AutoId.Song("dl-album", "song:mf-1", "mf-1"), AutoIds.parse("song/dl-album/song%3Amf-1/mf-1"))
        assertEquals(AutoId.Album("local:5"), AutoIds.parse(AutoIds.encode(AutoId.Album("local:5"))))
    }

    @Test fun letterFolderIds() {
        assertEquals("lib/albums/letter/A", AutoIds.encode(AutoId.Letter(AutoId.LetterList.Albums, "A")))
        assertEquals("lib/artists/letter/%23", AutoIds.encode(AutoId.Letter(AutoId.LetterList.Artists, "#")))
        assertEquals("lib/albums/letter/%D0%AF", AutoIds.encode(AutoId.Letter(AutoId.LetterList.Albums, "Я")))
        assertEquals("lib/albums/letter/T/ta/th", AutoIds.encode(AutoId.Letter(AutoId.LetterList.Albums, "T", "ta", "th")))
        assertEquals("lib/albums/letter/T/the%20best%20of/the%20best%20of/2", AutoIds.encode(AutoId.Letter(AutoId.LetterList.Albums, "T", "the best of", "the best of", 2)))
        val bad = listOf(
            "lib/albums/letter", "lib/albums/letter/", "lib/albums/letter/AB", "lib/albums/letter/a", "lib/albums/letter/Ё",
            "lib/albums/letter/%C3%89", "lib/songs/letter/A", "lib/albums/letters/A", "lib/albums/x/A", "lib/albums/letter/T/ta",
            "lib/albums/letter/T/ta/th/0", "lib/albums/letter/T/ta/th/01", "lib/albums/letter/T/ta/th/x", "lib/albums/letter/T/ta/th/-1",
            "lib/albums/letter/T/ta/th/2/x", "lib/albums/letter/T/%/th", "lib/albums/letter/T/" + "a".repeat(201) + "/b", "lib/albums/A",
        )
        for (s in bad) assertNull(s, AutoIds.parse(s))
    }

    @Test fun malformedIsNullNeverAThrow() {
        val bad = listOf(
            null, "", "/", "tab", "tab/", "tab/cars", "tab/home/x", "lib/songs", "album", "album/", "album/a/b",
            "song", "song/album/al-1", "song/album/al-1/", "song/other/al-1/mf", "song/album/al-1/mf/x",
            "artist/%", "artist/%4", "artist/%zz", "artist/%C3%28", "artist/a b", "artist/a:b", "list/random",
            "resume/x", "shuffle/1", "fav/1", "root/x", "unknown/1", "ALBUM/al-1", "%", "\u0000",
        )
        for (s in bad) assertNull("$s", AutoIds.parse(s))
    }
}
