package com.tonihk00.clearplay.data.api

import kotlinx.serialization.Serializable

@Serializable
data class Song(
    override val id: String,
    val title: String = "",
    val artist: String? = null,
    val artistId: String? = null,
    val album: String? = null,
    val albumId: String? = null,
    val coverArt: String? = null,
    val duration: Int = 0,
    val track: Int? = null,
    val discNumber: Int? = null,
    val year: Int? = null,
    val genre: String? = null,
    val starred: String? = null,
    val userRating: Int = 0,
    val suffix: String? = null,
    val bitRate: Int? = null,
    val samplingRate: Int? = null,
    val bitDepth: Int? = null,
    val playCount: Int = 0,
    val size: Long = 0,
    val contentType: String? = null,
    /** Server the song came from; kept with downloads so covers resolve offline. */
    val server: String? = null,
    /** OpenSubsonic: the album artists of the song's album, and their display string. Live covers. */
    val albumArtists: List<ArtistRef> = emptyList(),
    val displayAlbumArtist: String? = null,
    /** OpenSubsonic: every genre of the song ([genre] is only the first). */
    val genres: List<GenreRef> = emptyList(),
    /** When it was last played, as the server says it. */
    val played: String? = null,
    /** OpenSubsonic: everybody who performs on it. The library store keeps this per album, not per song. */
    val artists: List<ArtistRef> = emptyList(),
) : com.tonihk00.clearplay.player.QueueHandoff.HasId {
    val isStarred get() = starred != null

    /** On this phone (MediaStore), not from a server. */
    val isLocal get() = id.startsWith(LOCAL_PREFIX)

    companion object {
        const val LOCAL_PREFIX = "local:"
    }
}

@Serializable
data class Album(
    val id: String,
    val name: String = "",
    val artist: String? = null,
    val artistId: String? = null,
    val coverArt: String? = null,
    val songCount: Int = 0,
    val duration: Int = 0,
    val year: Int? = null,
    val genre: String? = null,
    val starred: String? = null,
    val song: List<Song> = emptyList(),
    /** OpenSubsonic: each album artist (Navidrome joins them as "A • B" in [artist]). Live covers. */
    val artists: List<ArtistRef> = emptyList(),
    val genres: List<GenreRef> = emptyList(),
    /** When it was added; the server's "newest" goes by it. */
    val created: String? = null,
    val played: String? = null,
    val playCount: Int = 0,
    val originalReleaseDate: ItemDate? = null,
    val releaseDate: ItemDate? = null,
)

/** OpenSubsonic: a genre on an album or song. */
@Serializable
data class GenreRef(val name: String = "")

/** OpenSubsonic: a date of which the month and day may be missing. */
@Serializable
data class ItemDate(val year: Int = 0, val month: Int = 0, val day: Int = 0) {
    /** "1999-03-07", "1999-03", "1999", or "" without a year: sorts as the server's own dates do. */
    override fun toString(): String = when {
        year <= 0 -> ""
        month <= 0 -> "%04d".format(java.util.Locale.ROOT, year)
        day <= 0 -> "%04d-%02d".format(java.util.Locale.ROOT, year, month)
        else -> "%04d-%02d-%02d".format(java.util.Locale.ROOT, year, month, day)
    }
}

/** One page of getAlbumList2; [total] is the server's x-total-count, null when it sends none. */
data class AlbumPage(val albums: List<Album>, val total: Int?)

/** OpenSubsonic's artist reference on albums and songs (id and name). */
@Serializable
data class ArtistRef(val id: String? = null, val name: String? = null)

@Serializable
data class Artist(
    val id: String,
    val name: String = "",
    val albumCount: Int = 0,
    val coverArt: String? = null,
    val starred: String? = null,
    val album: List<Album> = emptyList(),
)

@Serializable
data class Playlist(
    val id: String,
    val name: String = "",
    val songCount: Int = 0,
    val duration: Int = 0,
    val coverArt: String? = null,
    val owner: String? = null,
    val entry: List<Song> = emptyList(),
    /** When it was last changed, as the server says it. */
    val changed: String? = null,
    /** OpenSubsonic: a smart playlist, or somebody else's: it can't be edited. */
    val readonly: Boolean = false,
    val comment: String? = null,
    val public: Boolean = false,
    /** OpenSubsonic: a smart playlist's songs are chosen again after this time. */
    val validUntil: String? = null,
)

@Serializable
data class Genre(
    val value: String = "",
    val songCount: Int = 0,
    val albumCount: Int = 0,
)

@Serializable
data class SearchResult(
    val artists: List<Artist> = emptyList(),
    val albums: List<Album> = emptyList(),
    val songs: List<Song> = emptyList(),
)

@Serializable
data class Starred(
    val artists: List<Artist> = emptyList(),
    val albums: List<Album> = emptyList(),
    val songs: List<Song> = emptyList(),
)

/**
 * A piece of a line that is sung at a time of its own (a word or a syllable): the letters of the shown text from [from]
 * up to, not including, [to]. [voice] tells singers apart whose times overlap; null is the first.
 */
@Serializable
data class LyricSpan(val startMs: Long, val endMs: Long? = null, val from: Int, val to: Int, val voice: String? = null)

/**
 * One lyrics line; [timeMs] is null for unsynced lyrics. [spans]: its words with their times, in the order of the
 * text (1.8.2); empty when only the line's time is known. Files saved before 1.8.2 have neither these nor [endMs].
 */
@Serializable
data class LyricLine(val timeMs: Long?, val text: String, val endMs: Long? = null, val spans: List<LyricSpan> = emptyList())

@Serializable
data class Lyrics(val lines: List<LyricLine>) {
    val synced get() = lines.isNotEmpty() && lines.all { it.timeMs != null }
    /** Some of its lines say when each word is sung. */
    val wordSynced get() = lines.any { it.spans.isNotEmpty() }
}

/** Library scan state from getScanStatus. */
data class ScanStatus(val scanning: Boolean, val count: Int, val lastScan: String?)

class SubsonicException(val code: Int, override val message: String) : Exception(message)

/** The queue saved on the server (getPlayQueueByIndex / getPlayQueue), current song as an index. */
data class SavedPlayQueue(
    val entries: List<Song> = emptyList(),
    val currentIndex: Int = 0,
    val positionMs: Long = 0,
    /** Server time, as the server sent it. */
    val changed: String = "",
    /** The `c` of the client that saved it (Navidrome's changedBy). */
    val changedBy: String = "",
)

/** One getNowPlaying entry. */
data class NowPlayingEntry(
    val username: String,
    val playerName: String,
    val state: String,
    val positionMs: Long,
    val song: Song,
)
