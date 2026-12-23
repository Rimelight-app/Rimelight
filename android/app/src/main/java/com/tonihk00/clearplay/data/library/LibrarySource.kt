package com.tonihk00.clearplay.data.library

import com.tonihk00.clearplay.data.api.AlbumPage
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.Genre
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.ScanStatus
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.Starred

/** What a full read asks the server for. */
interface LibrarySource {
    /** From the last answer. */
    val serverVersion: String?
    val serverType: String?
    suspend fun scanStatus(): ScanStatus
    suspend fun albumPage(size: Int, offset: Int): AlbumPage
    suspend fun artists(): List<Artist>
    suspend fun genres(): List<Genre>
    suspend fun songs(size: Int, offset: Int): List<Song>
    suspend fun songsByGenre(genre: String, count: Int, offset: Int): List<Song>
    suspend fun starred(): Starred
    suspend fun playlists(): List<Playlist>
    suspend fun playlist(id: String): Playlist
}
