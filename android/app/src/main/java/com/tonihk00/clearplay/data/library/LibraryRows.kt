package com.tonihk00.clearplay.data.library

import androidx.room3.ColumnInfo
import androidx.room3.Embedded
import androidx.room3.Entity
import androidx.room3.Fts4
import androidx.room3.Index
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.ArtistRef
import com.tonihk00.clearplay.data.api.Genre
import com.tonihk00.clearplay.data.api.GenreRef
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.Song
import java.time.Instant
import java.time.OffsetDateTime

/*
 * The tables of the library on the phone, one row per thing the server lists. A full read goes into
 * the tables ending in _new first (same columns); only an accepted one reaches the others
 * ([LibraryDao.swapRead]). `pos` is the server's order.
 */

/** [norm] is the song as search sees it ([SearchText.index]); [starredAt] is [starred] as a number, to sort by. */
@Entity(
    tableName = "song", primaryKeys = ["id"],
    indices = [
        Index("pos"), Index("albumId"), Index("artistId"), Index("starredAt"),
        // Search answers "begins with" and "most played first" from these two alone.
        Index("norm", "playCount", "pos", name = "song_begins"), Index("playCount", "pos", "norm", name = "song_plays"),
    ],
)
data class SongRow(
    val id: String,
    val pos: Int,
    val title: String,
    val artist: String?,
    val artistId: String?,
    val album: String?,
    val albumId: String?,
    val coverArt: String?,
    val duration: Int,
    val track: Int?,
    val discNumber: Int?,
    val year: Int?,
    val genre: String?,
    val starred: String?,
    val starredAt: Long?,
    val userRating: Int,
    val suffix: String?,
    val bitRate: Int?,
    val samplingRate: Int?,
    val bitDepth: Int?,
    val playCount: Int,
    val size: Long,
    val contentType: String?,
    val albumArtists: String,
    val displayAlbumArtist: String?,
    val genres: String,
    val played: String?,
    val norm: String,
) {
    fun toSong() = Song(
        id = id, title = title, artist = artist, artistId = artistId, album = album, albumId = albumId, coverArt = coverArt,
        duration = duration, track = track, discNumber = discNumber, year = year, genre = genre, starred = starred,
        userRating = userRating, suffix = suffix, bitRate = bitRate, samplingRate = samplingRate, bitDepth = bitDepth,
        playCount = playCount, size = size, contentType = contentType, albumArtists = Refs.artists(albumArtists),
        displayAlbumArtist = displayAlbumArtist, genres = Refs.genres(genres), played = played,
    )

    companion object {
        fun of(s: Song, pos: Int) = SongRow(
            id = s.id, pos = pos, title = s.title, artist = s.artist, artistId = s.artistId, album = s.album, albumId = s.albumId,
            coverArt = s.coverArt, duration = s.duration, track = s.track, discNumber = s.discNumber, year = s.year, genre = s.genre,
            starred = s.starred, starredAt = likedKey(s.starred), userRating = s.userRating, suffix = s.suffix, bitRate = s.bitRate,
            samplingRate = s.samplingRate, bitDepth = s.bitDepth, playCount = s.playCount, size = s.size, contentType = s.contentType,
            albumArtists = Refs.of(s.albumArtists), displayAlbumArtist = s.displayAlbumArtist, genres = Refs.ofGenres(s.genres),
            played = s.played, norm = SearchText.index(s.title, s.artist, s.album, s.displayAlbumArtist),
        )
    }
}

/**
 * [date] is the original release date when the server knows one ("" otherwise), [minYear] and [maxYear]
 * are its songs' years: a decade lists an album by either, and artist pages sort by them, as the server does.
 */
@Entity(
    tableName = "album", primaryKeys = ["id"],
    indices = [Index("pos"), Index("createdAt"), Index("starredAt"), Index("minYear"), Index("maxYear")],
)
data class AlbumRow(
    val id: String,
    val pos: Int,
    val name: String,
    val artist: String?,
    val artistId: String?,
    val coverArt: String?,
    val songCount: Int,
    val duration: Int,
    val year: Int?,
    val genre: String?,
    val starred: String?,
    val starredAt: Long?,
    val artists: String,
    val genres: String,
    val created: String?,
    val createdAt: Long?,
    val played: String?,
    val playedAt: Long?,
    val playCount: Int,
    val date: String,
    val releaseDate: String,
    val minYear: Int,
    val maxYear: Int,
    val norm: String,
) {
    fun toAlbum(songs: List<Song> = emptyList()) = Album(
        id = id, name = name, artist = artist, artistId = artistId, coverArt = coverArt, songCount = songCount, duration = duration,
        year = year, genre = genre, starred = starred, song = songs, artists = Refs.artists(artists), genres = Refs.genres(genres),
        created = created, played = played, playCount = playCount,
    )

    companion object {
        fun of(a: Album, pos: Int) = AlbumRow(
            id = a.id, pos = pos, name = a.name, artist = a.artist, artistId = a.artistId, coverArt = a.coverArt, songCount = a.songCount,
            duration = a.duration, year = a.year, genre = a.genre, starred = a.starred, starredAt = likedKey(a.starred),
            artists = Refs.of(a.artists), genres = Refs.ofGenres(a.genres), created = a.created, createdAt = timeKey(a.created),
            played = a.played, playedAt = timeKey(a.played), playCount = a.playCount, date = a.originalReleaseDate?.toString().orEmpty(),
            releaseDate = a.releaseDate?.toString().orEmpty(), minYear = 0, maxYear = 0, norm = SearchText.index(a.name, a.artist),
        )
    }
}

/** [pos] is null for artists the server's list leaves out (guests on a song); their page still opens. */
@Entity(tableName = "artist", primaryKeys = ["id"], indices = [Index("pos")])
data class ArtistRow(
    val id: String,
    val pos: Int?,
    val name: String,
    val albumCount: Int,
    val coverArt: String?,
    val starred: String?,
    val starredAt: Long?,
    val norm: String,
) {
    fun toArtist(albums: List<Album> = emptyList()) = Artist(id = id, name = name, albumCount = albumCount, coverArt = coverArt, starred = starred, album = albums)

    companion object {
        fun of(a: Artist, pos: Int?) = ArtistRow(a.id, pos, a.name, a.albumCount, a.coverArt, a.starred, likedKey(a.starred), SearchText.index(a.name))
    }
}

/** Who is on which album: [role] [ALBUM_ARTIST], or [ON_A_SONG] for anybody who performs on one of its songs. */
@Entity(tableName = "album_artist", primaryKeys = ["artistId", "role", "albumId"])
data class AlbumArtistRow(val artistId: String, val role: Int, val albumId: String) {
    companion object {
        const val ALBUM_ARTIST = 0
        const val ON_A_SONG = 1
    }
}

/** The server finds a genre in any case; the key also gives its order (by song id). */
@Entity(tableName = "song_genre", primaryKeys = ["genre", "songId"], indices = [Index("songId")])
data class SongGenreRow(@ColumnInfo(collate = ColumnInfo.NOCASE) val genre: String, val songId: String)

@Entity(tableName = "genre", primaryKeys = ["value"])
data class GenreRow(val value: String, val pos: Int, val songCount: Int, val albumCount: Int) {
    fun toGenre() = Genre(value, songCount, albumCount)
}

/** [songCount] is the list's own number, which also counts songs whose file is missing on the server. */
@Entity(tableName = "playlist", primaryKeys = ["id"])
data class PlaylistRow(
    val id: String,
    val pos: Int,
    val name: String,
    val songCount: Int,
    val duration: Int,
    val coverArt: String?,
    val owner: String?,
    val changed: String?,
    val readonly: Boolean,
    val comment: String?,
    val public: Boolean,
    val validUntil: String?,
) {
    fun toPlaylist(songs: List<Song> = emptyList()) = Playlist(
        id = id, name = name, songCount = songCount, duration = duration, coverArt = coverArt, owner = owner, entry = songs,
        changed = changed, readonly = readonly, comment = comment, public = public, validUntil = validUntil,
    )

    companion object {
        fun of(p: Playlist, pos: Int) = PlaylistRow(
            p.id, pos, p.name, p.songCount, p.duration, p.coverArt, p.owner, p.changed, p.readonly, p.comment, p.public, p.validUntil,
        )
    }
}

@Entity(tableName = "playlist_song", primaryKeys = ["playlistId", "position"], indices = [Index("songId")])
data class PlaylistSongRow(val playlistId: String, val position: Int, val songId: String)

/** The server's own answer (ids, one per line) where the tables can't know it; dropped by the next full read. */
@Entity(tableName = "kept", primaryKeys = ["key"])
data class KeptRow(val key: String, val ids: String)

/** What was read and when: see [LibraryState]. */
@Entity(tableName = "state", primaryKeys = ["key"])
data class StateRow(val key: String, val value: String)

/** The search index over [SongRow.norm]; prefixes of up to three letters have their own lists, so one letter is fast. */
@Fts4(contentEntity = SongRow::class, prefix = [1, 2, 3])
@Entity(tableName = "song_fts")
data class SongFts(val norm: String)

@Fts4(contentEntity = AlbumRow::class, prefix = [1, 2, 3])
@Entity(tableName = "album_fts")
data class AlbumFts(val norm: String)

// The indices of the row inside are for reading; a read under way doesn't need them.
@Suppress(androidx.room3.RoomWarnings.INDEX_FROM_EMBEDDED_ENTITY_IS_DROPPED)
@Entity(tableName = "song_new", primaryKeys = ["id"], indices = [Index("albumId")])
data class SongNew(@Embedded val row: SongRow)

@Suppress(androidx.room3.RoomWarnings.INDEX_FROM_EMBEDDED_ENTITY_IS_DROPPED)
@Entity(tableName = "album_new", primaryKeys = ["id"])
data class AlbumNew(@Embedded val row: AlbumRow)

@Entity(tableName = "album_artist_new", primaryKeys = ["artistId", "role", "albumId"])
data class AlbumArtistNew(@Embedded val row: AlbumArtistRow)

@Suppress(androidx.room3.RoomWarnings.INDEX_FROM_EMBEDDED_ENTITY_IS_DROPPED)
@Entity(tableName = "song_genre_new", primaryKeys = ["genre", "songId"])
data class SongGenreNew(@Embedded val row: SongGenreRow)

/** A server time as nanoseconds, so times sort by when they were (their texts don't: trailing zeros are left out). */
fun timeKey(time: String?): Long? {
    if (time.isNullOrEmpty()) return null
    val at = runCatching { Instant.parse(time) }.recoverCatching { OffsetDateTime.parse(time).toInstant() }.getOrNull() ?: return null
    return at.epochSecond * 1_000_000_000L + at.nano
}

/** Liked with a time nobody can read is still liked. */
fun likedKey(starred: String?): Long? = starred?.let { timeKey(it) ?: 0L }

/** Short lists of names in one column: parts by U+001F, entries by U+001E. */
internal object Refs {
    private const val PART = '\u001F'
    private const val NEXT = '\u001E'

    /** Songs of one album come one after the other and share the same text: it is read once. */
    @Volatile private var lastArtists: Pair<String, List<ArtistRef>> = "" to emptyList()
    @Volatile private var lastGenres: Pair<String, List<GenreRef>> = "" to emptyList()

    fun of(refs: List<ArtistRef>): String = refs.joinToString("$NEXT") { it.id.orEmpty() + PART + it.name.orEmpty() }

    fun ofGenres(refs: List<GenreRef>): String = refs.joinToString("$NEXT") { it.name }

    fun artists(text: String): List<ArtistRef> {
        if (text.isEmpty()) return emptyList()
        lastArtists.let { (t, r) -> if (t == text) return r }
        val refs = text.split(NEXT).map { e -> ArtistRef(e.substringBefore(PART).ifEmpty { null }, e.substringAfter(PART, "").ifEmpty { null }) }
        lastArtists = text to refs
        return refs
    }

    fun genres(text: String): List<GenreRef> {
        if (text.isEmpty()) return emptyList()
        lastGenres.let { (t, r) -> if (t == text) return r }
        val refs = text.split(NEXT).map(::GenreRef)
        lastGenres = text to refs
        return refs
    }
}
