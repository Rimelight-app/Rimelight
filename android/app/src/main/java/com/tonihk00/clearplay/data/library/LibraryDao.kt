package com.tonihk00.clearplay.data.library

import androidx.room3.Dao
import androidx.room3.Embedded
import androidx.room3.Insert
import androidx.room3.OnConflictStrategy
import androidx.room3.Query
import androidx.room3.Transaction

/** Album pages of an artist and decades: by date, as the server sorts them (max_year in its album_repository.go). */
private const val BY_DATE = "ORDER BY CASE WHEN date <> '' THEN date ELSE CAST(maxYear AS TEXT) END, releaseDate, name, pos"

/** Every column of a song but its id: a row that differs in one of them is written again (V180StoreTest checks that none is missing). */
internal const val SONG_DIFFERS = "o.pos IS NOT n.pos OR o.title IS NOT n.title OR o.artist IS NOT n.artist OR o.artistId IS NOT n.artistId " +
    "OR o.album IS NOT n.album OR o.albumId IS NOT n.albumId OR o.coverArt IS NOT n.coverArt OR o.duration IS NOT n.duration " +
    "OR o.track IS NOT n.track OR o.discNumber IS NOT n.discNumber OR o.year IS NOT n.year OR o.genre IS NOT n.genre " +
    "OR o.starred IS NOT n.starred OR o.starredAt IS NOT n.starredAt OR o.userRating IS NOT n.userRating OR o.suffix IS NOT n.suffix " +
    "OR o.bitRate IS NOT n.bitRate OR o.samplingRate IS NOT n.samplingRate OR o.bitDepth IS NOT n.bitDepth OR o.playCount IS NOT n.playCount " +
    "OR o.size IS NOT n.size OR o.contentType IS NOT n.contentType OR o.albumArtists IS NOT n.albumArtists " +
    "OR o.displayAlbumArtist IS NOT n.displayAlbumArtist OR o.genres IS NOT n.genres OR o.played IS NOT n.played OR o.norm IS NOT n.norm"

internal const val ALBUM_DIFFERS = "o.pos IS NOT n.pos OR o.name IS NOT n.name OR o.artist IS NOT n.artist OR o.artistId IS NOT n.artistId " +
    "OR o.coverArt IS NOT n.coverArt OR o.songCount IS NOT n.songCount OR o.duration IS NOT n.duration OR o.year IS NOT n.year " +
    "OR o.genre IS NOT n.genre OR o.starred IS NOT n.starred OR o.starredAt IS NOT n.starredAt OR o.artists IS NOT n.artists " +
    "OR o.genres IS NOT n.genres OR o.created IS NOT n.created OR o.createdAt IS NOT n.createdAt OR o.played IS NOT n.played " +
    "OR o.playedAt IS NOT n.playedAt OR o.playCount IS NOT n.playCount OR o.date IS NOT n.date OR o.releaseDate IS NOT n.releaseDate " +
    "OR o.minYear IS NOT n.minYear OR o.maxYear IS NOT n.maxYear OR o.norm IS NOT n.norm"

/** A search result with its place in the index. */
data class FoundSong(val at: Long, @Embedded val row: SongRow)

data class AlbumCounts(val artistId: String, val own: Int, val all: Int)

data class Liked(val id: String, val starred: String?, val userRating: Int)

/**
 * SQLite 3.18 (Android 8) must run all of this: no upsert, no window functions, no UPDATE … FROM, at
 * most 999 parameters. Lists of ids that can be longer go through [inParts].
 */
@Dao
interface LibraryDao {
    // ---- what was read ----
    @Query("SELECT * FROM state") suspend fun states(): List<StateRow>
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun put(rows: List<StateRow>)

    // ---- pages ----
    @Query("SELECT * FROM album ORDER BY pos LIMIT :size OFFSET :offset") suspend fun albums(size: Int, offset: Int): List<AlbumRow>
    @Query("SELECT * FROM album ORDER BY createdAt DESC, id DESC LIMIT :size OFFSET :offset") suspend fun albumsNewest(size: Int, offset: Int): List<AlbumRow>
    @Query("SELECT * FROM album WHERE playedAt IS NOT NULL ORDER BY playedAt DESC, id LIMIT :size OFFSET :offset") suspend fun albumsPlayed(size: Int, offset: Int): List<AlbumRow>
    @Query("SELECT * FROM album WHERE playCount > 0 ORDER BY playCount DESC, id LIMIT :size OFFSET :offset") suspend fun albumsMostPlayed(size: Int, offset: Int): List<AlbumRow>
    // The Albums tab in another order: every album, those without a listen or a year last and by name.
    @Query("SELECT * FROM album ORDER BY playedAt DESC, pos LIMIT :size OFFSET :offset") suspend fun albumsByPlayed(size: Int, offset: Int): List<AlbumRow>
    @Query("SELECT * FROM album ORDER BY playCount DESC, pos LIMIT :size OFFSET :offset") suspend fun albumsByPlays(size: Int, offset: Int): List<AlbumRow>
    @Query("SELECT * FROM album ORDER BY coalesce(year, 0) DESC, pos LIMIT :size OFFSET :offset") suspend fun albumsByYear(size: Int, offset: Int): List<AlbumRow>
    /** Played [plays] times or more, and not since [before] ([Rediscover]). A last listen that isn't known doesn't count. */
    @Query("SELECT id, artistId, artist FROM album WHERE playCount >= :plays AND playedAt <= :before ORDER BY playedAt, id")
    suspend fun albumsLeftAlone(plays: Int, before: Long): List<Unplayed>
    @Query("SELECT * FROM album ORDER BY RANDOM() LIMIT :size") suspend fun albumsRandom(size: Int): List<AlbumRow>
    @Query("SELECT * FROM album WHERE starredAt IS NOT NULL ORDER BY starredAt DESC, id") suspend fun albumsLiked(): List<AlbumRow>
    @Query("SELECT * FROM album WHERE (minYear BETWEEN :from AND :to) OR (maxYear BETWEEN :from AND :to) $BY_DATE") suspend fun albumsOfYears(from: Int, to: Int): List<AlbumRow>
    @Query("SELECT * FROM album WHERE id IN (SELECT albumId FROM album_artist WHERE artistId = :artistId AND role <= :role) $BY_DATE")
    suspend fun albumsOfArtist(artistId: String, role: Int): List<AlbumRow>
    @Query("SELECT * FROM album WHERE id = :id") suspend fun album(id: String): AlbumRow?
    @Query("SELECT * FROM album WHERE id IN (:ids)") suspend fun albumsIn(ids: List<String>): List<AlbumRow>
    @Query("SELECT count(*) FROM album") suspend fun albumCount(): Int

    /** In the server's order (its "album" sort). */
    @Query("SELECT * FROM song WHERE albumId = :albumId ORDER BY coalesce(discNumber, 0), coalesce(track, 0), artist COLLATE NOCASE, title, id")
    suspend fun songsOfAlbum(albumId: String): List<SongRow>
    @Query("SELECT * FROM song ORDER BY pos LIMIT :size OFFSET :offset") suspend fun songs(size: Int, offset: Int): List<SongRow>
    /** A block of the whole list: [SongRow.pos] has no gaps, so this doesn't get slower further down. */
    @Query("SELECT * FROM song WHERE pos >= :from AND pos < :to ORDER BY pos") suspend fun songsAt(from: Int, to: Int): List<SongRow>
    @Query("SELECT count(*) FROM song") suspend fun songCount(): Int
    @Query("SELECT * FROM song WHERE id = :id") suspend fun song(id: String): SongRow?
    @Query("SELECT * FROM song WHERE id IN (:ids)") suspend fun songsIn(ids: List<String>): List<SongRow>
    @Query("SELECT * FROM song WHERE starredAt IS NOT NULL ORDER BY starredAt DESC, id") suspend fun songsLiked(): List<SongRow>
    @Query("SELECT count(*) FROM song_genre WHERE genre = :genre") suspend fun songCountOfGenre(genre: String): Int
    @Query("SELECT * FROM song WHERE rowid IN (SELECT rowid FROM song ORDER BY RANDOM() LIMIT :size)") suspend fun songsRandom(size: Int): List<SongRow>
    @Query("SELECT * FROM song WHERE id IN (SELECT songId FROM song_genre WHERE genre = :genre ORDER BY RANDOM() LIMIT :size)")
    suspend fun songsRandomOfGenre(genre: String, size: Int): List<SongRow>

    @Query("SELECT * FROM artist WHERE pos IS NOT NULL ORDER BY pos") suspend fun artists(): List<ArtistRow>
    @Query("SELECT * FROM artist") suspend fun artistsAll(): List<ArtistRow>
    @Query("SELECT * FROM artist WHERE id = :id") suspend fun artist(id: String): ArtistRow?
    @Query("SELECT * FROM artist WHERE starredAt IS NOT NULL ORDER BY starredAt DESC, id") suspend fun artistsLiked(): List<ArtistRow>
    @Query("SELECT * FROM genre ORDER BY pos") suspend fun genres(): List<GenreRow>
    @Query("SELECT * FROM genre WHERE value = :value COLLATE NOCASE") suspend fun genre(value: String): GenreRow?

    @Query("SELECT * FROM playlist ORDER BY pos") suspend fun playlists(): List<PlaylistRow>
    @Query("SELECT * FROM playlist WHERE id = :id") suspend fun playlist(id: String): PlaylistRow?
    @Query("SELECT count(*) FROM playlist_song WHERE playlistId = :id") suspend fun playlistSize(id: String): Int

    // The rows of a long list by their ids; the songs are read when they come on screen.
    @Query("SELECT s.id FROM playlist_song p JOIN song s ON s.id = p.songId WHERE p.playlistId = :id ORDER BY p.position") suspend fun songIdsOfPlaylist(id: String): List<String>
    /** By song id, or in the order of the library: which of them is the server's, [LibraryState.genresById] knows. */
    @Query("SELECT songId FROM song_genre WHERE genre = :genre ORDER BY songId") suspend fun songIdsOfGenreById(genre: String): List<String>
    @Query("SELECT s.id FROM song_genre g JOIN song s ON s.id = g.songId WHERE g.genre = :genre ORDER BY s.pos") suspend fun songIdsOfGenre(genre: String): List<String>
    /** Each album's songs in the server's order, as [songsOfAlbum]. */
    @Query("SELECT id, albumId FROM song WHERE albumId IN (:albums) ORDER BY coalesce(discNumber, 0), coalesce(track, 0), artist COLLATE NOCASE, title, id")
    suspend fun songIdsOfAlbums(albums: List<String>): List<IdInAlbum>
    @Query("SELECT id, pos FROM song WHERE id IN (:ids)") suspend fun placesOf(ids: List<String>): List<IdAt>

    // ---- the server's own answer, where the tables can't know it ----
    @Query("SELECT ids FROM kept WHERE `key` = :key") suspend fun kept(key: String): String?
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun keep(row: KeptRow)
    @Query("SELECT count(*) FROM kept WHERE `key` LIKE :pattern") suspend fun keptLike(pattern: String): Int

    // ---- search ----
    /** Titles that begin with [q]: the exact one first, then the most played. All from the index song_begins. */
    @Query(
        "SELECT rowid FROM song INDEXED BY song_begins WHERE norm >= :q AND norm < :end " +
            "ORDER BY substr(norm, 1, length(:q) + 1) <> :q || char(10), playCount DESC, pos LIMIT :limit",
    )
    suspend fun songsBeginning(q: String, end: String, limit: Int): List<Long>
    @Query("SELECT count(*) FROM (SELECT docid FROM song_fts WHERE song_fts MATCH :match LIMIT :limit)") suspend fun songsMatching(match: String, limit: Int): Int
    @Query(
        "SELECT rowid FROM song WHERE rowid IN (SELECT docid FROM song_fts WHERE song_fts MATCH :match) AND NOT (norm >= :q AND norm < :end) " +
            "ORDER BY playCount DESC, pos LIMIT :limit",
    )
    suspend fun songsContaining(match: String, q: String, end: String, limit: Int): List<Long>
    /** The same for a query that many songs match: from the most played down until there are enough. */
    @Query(
        "SELECT rowid FROM song INDEXED BY song_plays WHERE +rowid IN (SELECT docid FROM song_fts WHERE song_fts MATCH :match) " +
            "AND NOT (norm >= :q AND norm < :end) ORDER BY playCount DESC, pos DESC LIMIT :limit",
    )
    suspend fun songsContainingOfMany(match: String, q: String, end: String, limit: Int): List<Long>
    @Query("SELECT rowid AS at, * FROM song WHERE rowid IN (:rowids)") suspend fun songsAtRows(rowids: List<Long>): List<FoundSong>
    @Query(
        "SELECT * FROM album WHERE rowid IN (SELECT docid FROM album_fts WHERE album_fts MATCH :match) " +
            "ORDER BY substr(norm, 1, length(:q) + 1) <> :q || char(10), NOT (norm >= :q AND norm < :end), playCount DESC, pos LIMIT :limit",
    )
    suspend fun albumsMatching(match: String, q: String, end: String, limit: Int): List<AlbumRow>
    @Query("SELECT * FROM artist WHERE pos IS NOT NULL AND instr(norm, :q) > 0 ORDER BY pos") suspend fun artistsWith(q: String): List<ArtistRow>
    /** Only signs were typed ("÷", "???"): they aren't in the index, so the names themselves are looked through. */
    @Query("SELECT rowid FROM song WHERE instr(title, :sign) > 0 ORDER BY playCount DESC, pos LIMIT :limit") suspend fun songsWithSign(sign: String, limit: Int): List<Long>
    @Query("SELECT * FROM album WHERE instr(name, :sign) > 0 ORDER BY playCount DESC, pos LIMIT :limit") suspend fun albumsWithSign(sign: String, limit: Int): List<AlbumRow>
    @Query("SELECT * FROM artist WHERE pos IS NOT NULL AND instr(name, :sign) > 0 ORDER BY pos") suspend fun artistsWithSign(sign: String): List<ArtistRow>

    // ---- likes, ratings, listens (a read that is under way gets them too, in case it was past that song) ----
    @Query("UPDATE song SET starred = :starred, starredAt = :at WHERE id = :id") suspend fun likeSong(id: String, starred: String?, at: Long?): Int
    @Query("UPDATE song_new SET starred = :starred, starredAt = :at WHERE id = :id") suspend fun likeSongRead(id: String, starred: String?, at: Long?)
    @Query("UPDATE song SET userRating = :rating WHERE id = :id") suspend fun rateSong(id: String, rating: Int): Int
    @Query("UPDATE song_new SET userRating = :rating WHERE id = :id") suspend fun rateSongRead(id: String, rating: Int)
    @Query("UPDATE song SET playCount = playCount + 1, played = :played WHERE id = :id") suspend fun songPlayed(id: String, played: String): Int
    @Query("UPDATE song_new SET playCount = playCount + 1, played = :played WHERE id = :id") suspend fun songPlayedRead(id: String, played: String)
    @Query("UPDATE album SET playCount = playCount + 1, played = :played, playedAt = :at WHERE id = (SELECT albumId FROM song WHERE id = :songId)")
    suspend fun albumPlayed(songId: String, played: String, at: Long?)
    @Query("UPDATE album_new SET playCount = playCount + 1, played = :played, playedAt = :at WHERE id = (SELECT albumId FROM song WHERE id = :songId)")
    suspend fun albumPlayedRead(songId: String, played: String, at: Long?)
    @Query("UPDATE album SET starred = :starred, starredAt = :at WHERE id = :id") suspend fun likeAlbum(id: String, starred: String?, at: Long?): Int
    @Query("UPDATE artist SET starred = :starred, starredAt = :at WHERE id = :id") suspend fun likeArtist(id: String, starred: String?, at: Long?): Int
    @Query("SELECT id, starred, userRating FROM song WHERE starredAt IS NOT NULL") suspend fun likedSongs(): List<Liked>
    @Query("SELECT id, starred, userRating FROM song WHERE id IN (:ids)") suspend fun likesOf(ids: List<String>): List<Liked>

    @Query("SELECT id, playCount, played FROM song") suspend fun playsOfAll(): List<Plays>
    @Query("UPDATE song SET playCount = :playCount, played = :played WHERE id = :id") suspend fun setPlays(id: String, playCount: Int, played: String?)

    /** Play counts as the server just listed them; only what differs is written. */
    @Transaction
    suspend fun storePlays(songs: List<Plays>) {
        val had = playsOfAll().associateBy { it.id }
        for (s in songs) had[s.id]?.let { if (it != s) setPlays(s.id, s.playCount, s.played) }
    }

    @Transaction
    suspend fun setLike(id: String, starred: String?) {
        likeSong(id, starred, likedKey(starred))
        likeSongRead(id, starred, likedKey(starred))
    }

    @Transaction
    suspend fun setRating(id: String, rating: Int) {
        rateSong(id, rating)
        rateSongRead(id, rating)
    }

    /** The server has counted a listen. */
    @Transaction
    suspend fun addListen(id: String, played: String) {
        songPlayed(id, played)
        songPlayedRead(id, played)
        albumPlayed(id, played, timeKey(played))
        albumPlayedRead(id, played, timeKey(played))
    }

    // ---- a full read, first into tables of its own ----
    @Query("DELETE FROM song_new") suspend fun dropReadSongs()
    @Query("DELETE FROM album_new") suspend fun dropReadAlbums()
    @Query("DELETE FROM album_artist_new") suspend fun dropReadAlbumArtists()
    @Query("DELETE FROM song_genre_new") suspend fun dropReadSongGenres()
    @Insert(onConflict = OnConflictStrategy.IGNORE) suspend fun addSongs(rows: List<SongNew>)
    @Insert(onConflict = OnConflictStrategy.IGNORE) suspend fun addAlbums(rows: List<AlbumNew>)
    @Insert(onConflict = OnConflictStrategy.IGNORE) suspend fun addAlbumArtists(rows: List<AlbumArtistNew>)
    @Insert(onConflict = OnConflictStrategy.IGNORE) suspend fun addSongGenres(rows: List<SongGenreNew>)
    @Query("SELECT count(*) FROM song_new") suspend fun readSongs(): Int
    @Query("SELECT count(*) FROM album_new") suspend fun readAlbums(): Int
    @Query("SELECT coalesce(sum(songCount), 0) FROM album_new") suspend fun songsOfReadAlbums(): Int
    /** How many albums an artist has as album artist ([AlbumCounts.own]), and counting those they only perform on. */
    @Query("SELECT artistId, sum(role = 0) AS own, count(DISTINCT albumId) AS `all` FROM album_artist_new GROUP BY artistId") suspend fun readAlbumCounts(): List<AlbumCounts>
    @Query("SELECT DISTINCT playlistId FROM playlist_song WHERE songId NOT IN (SELECT id FROM song_new)") suspend fun listsWithUnknownSongs(): List<String>
    @Query("SELECT coalesce(max(pos), -1) + 1 FROM song_new") suspend fun readSongsEnd(): Int
    @Query("SELECT id FROM song_new ORDER BY pos") suspend fun readSongIds(): List<String>
    @Query("UPDATE song_new SET pos = :pos WHERE id = :id") suspend fun movePos(id: String, pos: Int)

    @Transaction
    suspend fun closeSongGaps() {
        readSongIds().forEachIndexed { i, id -> movePos(id, i) }
    }

    @Transaction
    suspend fun dropRead(songsOnly: Boolean = false) {
        dropReadSongs()
        dropReadSongGenres()
        if (songsOnly) { dropReadSongArtists(); return }
        dropReadAlbums()
        dropReadAlbumArtists()
    }
    @Query("DELETE FROM album_artist_new WHERE role = 1") suspend fun dropReadSongArtists()

    /** One page of songs with their genres and who performs on them. */
    @Transaction
    suspend fun addSongPage(songs: List<SongNew>, genres: List<SongGenreNew>, artists: List<AlbumArtistNew>) {
        addSongs(songs)
        addSongGenres(genres)
        addAlbumArtists(artists)
    }

    @Transaction
    suspend fun addAlbumPage(albums: List<AlbumNew>, artists: List<AlbumArtistNew>) {
        addAlbums(albums)
        addAlbumArtists(artists)
    }

    // ---- the swap ----
    /** An album's first and last year are its songs' (years nobody tagged don't count), as the server has them. */
    @Query(
        "UPDATE album_new SET minYear = coalesce((SELECT min(year) FROM song_new WHERE albumId = album_new.id AND year > 0), 0), " +
            "maxYear = coalesce((SELECT max(year) FROM song_new WHERE albumId = album_new.id AND year > 0), 0)",
    )
    suspend fun setYears()
    @Query("DELETE FROM song WHERE id NOT IN (SELECT id FROM song_new)") suspend fun songsGone(): Int
    @Query("DELETE FROM song WHERE id IN (SELECT n.id FROM song_new n JOIN song o ON o.id = n.id WHERE $SONG_DIFFERS)") suspend fun songsChanged(): Int
    @Query("INSERT INTO song SELECT * FROM song_new WHERE id NOT IN (SELECT id FROM song)") suspend fun songsNew()
    @Query("DELETE FROM album WHERE id NOT IN (SELECT id FROM album_new)") suspend fun albumsGone(): Int
    @Query("DELETE FROM album WHERE id IN (SELECT n.id FROM album_new n JOIN album o ON o.id = n.id WHERE $ALBUM_DIFFERS)") suspend fun albumsChanged(): Int
    @Query("INSERT INTO album SELECT * FROM album_new WHERE id NOT IN (SELECT id FROM album)") suspend fun albumsNew()
    @Query("DELETE FROM album_artist WHERE NOT EXISTS (SELECT 1 FROM album_artist_new n WHERE n.artistId = album_artist.artistId AND n.role = album_artist.role AND n.albumId = album_artist.albumId)")
    suspend fun albumArtistsGone()
    @Query("INSERT OR IGNORE INTO album_artist SELECT * FROM album_artist_new") suspend fun albumArtistsNew()
    @Query("DELETE FROM song_genre WHERE NOT EXISTS (SELECT 1 FROM song_genre_new n WHERE n.genre = song_genre.genre AND n.songId = song_genre.songId)")
    suspend fun songGenresGone()
    @Query("INSERT OR IGNORE INTO song_genre SELECT * FROM song_genre_new") suspend fun songGenresNew()
    @Query("DELETE FROM kept") suspend fun dropKept()

    @Query("DELETE FROM artist WHERE id = :id") suspend fun dropArtist(id: String)
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun putArtists(rows: List<ArtistRow>)
    @Query("DELETE FROM genre") suspend fun dropGenres()
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun putGenres(rows: List<GenreRow>)
    @Query("DELETE FROM playlist WHERE id = :id") suspend fun dropPlaylist(id: String)
    @Query("DELETE FROM playlist_song WHERE playlistId = :id") suspend fun dropPlaylistSongs(id: String)
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun putPlaylists(rows: List<PlaylistRow>)
    @Insert(onConflict = OnConflictStrategy.REPLACE) suspend fun putPlaylistSongs(rows: List<PlaylistSongRow>)
    @Query("SELECT songId FROM playlist_song WHERE playlistId = :id ORDER BY position") suspend fun playlistSongIds(id: String): List<String>

    /**
     * An accepted read becomes the library, all of it or nothing. Only rows that differ are written, so
     * an open page that shows none of them doesn't move, and a read that found nothing new changes nothing.
     */
    @Transaction
    suspend fun swapRead(artists: List<ArtistRow>, genres: List<GenreRow>, lists: ReadPlaylists, state: List<StateRow>, onTop: List<EditedSong>): Int {
        for (e in onTop) {
            e.liked?.let { likeSongRead(e.id, if (it) e.starred else null, if (it) likedKey(e.starred) else null) }
            e.rating?.let { rateSongRead(e.id, it) }
        }
        setYears()
        val songs = songsGone() + songsChanged()
        songsNew()
        val albums = albumsGone() + albumsChanged()
        albumsNew()
        albumArtistsGone()
        albumArtistsNew()
        songGenresGone()
        songGenresNew()
        storeArtists(artists)
        if (genres() != genres) { dropGenres(); putGenres(genres) }
        dropKept()
        storePlaylists(lists)
        put(state)
        dropRead()
        return songs + albums
    }

    suspend fun storeArtists(artists: List<ArtistRow>) {
        val before = artistsAll().associateBy { it.id }
        val now = artists.associateBy { it.id }
        for (id in before.keys) if (id !in now) dropArtist(id)
        putArtists(now.values.filter { before[it.id] != it })
    }

    suspend fun storePlaylists(lists: ReadPlaylists) {
        val before = playlists().associateBy { it.id }
        val now = lists.rows.associateBy { it.id }
        for (id in before.keys) if (id !in now) { dropPlaylist(id); dropPlaylistSongs(id) }
        putPlaylists(now.values.filter { before[it.id] != it })
        for ((id, songs) in lists.songs) {
            if (id !in now || playlistSongIds(id) == songs) continue
            dropPlaylistSongs(id)
            putPlaylistSongs(songs.mapIndexed { i, s -> PlaylistSongRow(id, i, s) })
        }
    }

    /** The playlists after one was changed here. */
    @Transaction
    suspend fun storeLists(lists: ReadPlaylists) = storePlaylists(lists)

    /** One playlist as the server just answered it. */
    @Transaction
    suspend fun putPlaylist(row: PlaylistRow, songs: List<String>) {
        if (playlist(row.id) != row) putPlaylists(listOf(row))
        if (playlistSongIds(row.id) == songs) return
        dropPlaylistSongs(row.id)
        putPlaylistSongs(songs.mapIndexed { i, s -> PlaylistSongRow(row.id, i, s) })
    }

    /** A light refresh: likes and playlists as the server has them now, what still waits here on top. */
    @Transaction
    suspend fun storeLight(songs: List<Liked>, albums: List<Liked>, artists: List<ArtistRow>, lists: ReadPlaylists, state: List<StateRow>, onTop: Set<String>) {
        val before = likedSongs().associateBy { it.id }
        val now = songs.associateBy { it.id }
        for (s in now.values) if (s.id !in onTop && before[s.id]?.starred != s.starred) likeSong(s.id, s.starred, likedKey(s.starred))
        for (id in before.keys) if (id !in now && id !in onTop) likeSong(id, null, null)
        val albumsBefore = albumsLiked().associate { it.id to it.starred }
        val albumsNow = albums.associate { it.id to it.starred }
        for ((id, at) in albumsNow) if (albumsBefore[id] != at) likeAlbum(id, at, likedKey(at))
        for (id in albumsBefore.keys) if (id !in albumsNow) likeAlbum(id, null, null)
        val artistsBefore = artistsLiked().associate { it.id to it.starred }
        val artistsNow = artists.associateBy { it.id }
        for (a in artistsNow.values) {
            if (artistsBefore[a.id] != a.starred && likeArtist(a.id, a.starred, a.starredAt) == 0) putArtists(listOf(a))
        }
        for (id in artistsBefore.keys) if (id !in artistsNow) likeArtist(id, null, null)
        storePlaylists(lists)
        put(state)
    }
}

data class Plays(val id: String, val playCount: Int, val played: String?)
data class IdInAlbum(val id: String, val albumId: String?)
data class IdAt(val id: String, val pos: Int)

/** The server's playlists, and the songs of those that were read (the others didn't change). */
class ReadPlaylists(val rows: List<PlaylistRow>, val songs: Map<String, List<String>>)

/** A like or rating made here that a read must not take away; [starred] is when it was liked. */
class EditedSong(val id: String, val liked: Boolean?, val starred: String?, val rating: Int?)

/** SQLite takes at most 999 parameters on Android 8. */
internal suspend fun <T> inParts(ids: List<String>, read: suspend (List<String>) -> List<T>): List<T> =
    if (ids.size <= 900) (if (ids.isEmpty()) emptyList() else read(ids)) else ids.chunked(900).flatMap { read(it) }
