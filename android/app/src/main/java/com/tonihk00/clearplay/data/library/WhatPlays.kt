package com.tonihk00.clearplay.data.library

import com.tonihk00.clearplay.data.Playable
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.SearchResult
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicException

/**
 * What the car lists while the server doesn't answer: only what plays. Nothing is grey there, and a driver
 * shouldn't find out by tapping. Albums and artists are those of the downloads that play and of phone music
 * ([here]); play counts, playlists and search come from the stored [library].
 */
class WhatPlays(
    private val library: MusicLibrary,
    private val plays: Playable,
    /** Downloads that play, and phone music. */
    songs: List<Song>,
    private val here: OfflineLibrary = OfflineLibrary(songs),
) : MusicLibrary by here {
    private val downloads = songs.filterNot { it.isLocal }

    override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?): List<Album> =
        if (type !in FROM_THE_STORE) here.albumList(type, size, offset, genre)
        else library.albumList(type, Int.MAX_VALUE, 0, genre).filter { plays.album(it.id) }.drop(offset).take(size)

    /** The library's downloads; phone music only when none of them plays. */
    override suspend fun randomSongs(size: Int, genre: String?): List<Song> =
        if (downloads.isEmpty()) here.randomSongs(size, genre)
        else downloads.filter { genre == null || it.genre == genre }.shuffled().take(size)

    override suspend fun playlists(): List<Playlist> = library.playlists()

    override suspend fun playlist(id: String): Playlist {
        val p = library.playlist(id)
        val songs = p.entry.filter(plays::song)
        if (songs.isEmpty()) throw SubsonicException(70, "Not available offline")
        return p.copy(entry = songs)
    }

    /** The library finds more than it is asked for, as most of it may not play; phone music follows. */
    override suspend fun search(query: String, songs: Int, albums: Int, artists: Int): SearchResult {
        val mine = here.search(query, songs, albums, artists)
        val found = library.search(query, if (songs == 0) 0 else MANY, if (albums == 0) 0 else MANY, if (artists == 0) 0 else MANY)
        val people: Set<String> = if (artists == 0) emptySet() else here.artists().mapTo(HashSet()) { it.id }
        return SearchResult(
            artists = (found.artists.filter { it.id in people } + mine.artists).distinctBy(Artist::id).take(artists),
            albums = (found.albums.filter { plays.album(it.id) } + mine.albums).distinctBy(Album::id).take(albums),
            songs = (found.songs.filter(plays::song) + mine.songs).distinctBy(Song::id).take(songs),
        )
    }

    private companion object {
        val FROM_THE_STORE = setOf("newest", "recent", "frequent")
        const val MANY = 1_000
    }
}
