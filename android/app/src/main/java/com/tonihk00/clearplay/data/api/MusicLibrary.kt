package com.tonihk00.clearplay.data.api

/**
 * What the library screens read. The server client implements it directly; offline
 * (downloads) and phone music use [OfflineLibrary], so every screen looks the same.
 */
interface MusicLibrary {
    /** There is a server behind it, whether it answers now or not: likes, ratings, downloads, listens. False for "Use music on this phone". */
    val hasServer: Boolean

    /** The server answers now: what isn't on the phone can be asked for and played. */
    val serverAnswers: Boolean

    suspend fun albumList(type: String = "alphabeticalByName", size: Int = 60, offset: Int = 0, genre: String? = null): List<Album>
    suspend fun album(id: String): Album
    suspend fun artists(): List<Artist>
    suspend fun artist(id: String): Artist
    suspend fun search(query: String, songs: Int = 60, albums: Int = 18, artists: Int = 12): SearchResult
    suspend fun songs(size: Int = 200, offset: Int = 0): List<Song>
    suspend fun playlists(): List<Playlist>
    suspend fun playlist(id: String): Playlist
    suspend fun starred(): Starred
    suspend fun genres(): List<Genre>
    suspend fun songsByGenre(genre: String, count: Int = 200, offset: Int = 0): List<Song>
    suspend fun randomSongs(size: Int = 100, genre: String? = null): List<Song>
    /** Never throws (but cancellation): see [LyricsResult]. */
    suspend fun lyrics(song: Song): LyricsResult

    /** Albums released between [from] and [to] (inclusive), oldest first. */
    suspend fun albumsByYear(from: Int, to: Int): List<Album>

    /** Every song with its play count, for Statistics. */
    suspend fun allSongs(onProgress: (Int) -> Unit = {}): List<Song>
}

/**
 * A song's lyrics as the library answered (1.6.6 §1.6). [None] only when the server answered that it
 * has none (Navidrome 0.64.2: getLyricsBySongId "lyricsList":{} and getLyrics "lyrics":{"value":""});
 * [Failed] when there was no such answer (network, timeout, HTTP error, a body that isn't the
 * server's JSON, an error status). A saved copy is deleted on [None] only, never on [Failed].
 */
sealed interface LyricsResult {
    data class Found(val lyrics: Lyrics) : LyricsResult
    data object None : LyricsResult
    data class Failed(val cause: Throwable?) : LyricsResult
}
