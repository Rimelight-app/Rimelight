package com.tonihk00.clearplay.data.library

import android.database.SQLException
import android.util.Log
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.Genre
import com.tonihk00.clearplay.data.api.LyricsResult
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.SearchRanking
import com.tonihk00.clearplay.data.api.SearchResult
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.Starred
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.api.SubsonicException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/**
 * The library of the signed-in account: one object for as long as it is signed in, whether the server
 * answers or not. It reads what is stored on the phone ([LibraryStore]), so pages open without asking
 * anybody, and [LibrarySync] keeps that like the server's.
 *
 * Until the first full read is accepted (a new account, the first start after an update, a damaged
 * file) nothing is stored: calls go to the server while it answers, else to the downloads.
 */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class AppLibrary(
    client: SubsonicClient,
    private val store: LibraryStore,
    parent: CoroutineScope,
    /** Whether the server answers. */
    private val online: StateFlow<Boolean>,
    /** Downloads and phone music, laid out as a library. */
    private val onPhone: StateFlow<OfflineLibrary>,
    private val unmetered: () -> Boolean,
    private val edits: EditQueue,
    /** A request got no answer: find out whether the server is gone. */
    private val lost: () -> Unit = {},
    private val now: () -> Long = System::currentTimeMillis,
    wait: (Long) -> Long = { it },
) : MusicLibrary {
    /** The server's client. A new login for the same account replaces it; the library stays. */
    @Volatile var client: SubsonicClient = client
        private set

    val account: String = accountOf(client)
    private val job = SupervisorJob(parent.coroutineContext[Job])
    private val scope = CoroutineScope(parent.coroutineContext + job)

    val sync = LibrarySync(
        scope, store,
        source = { this.client.takeIf { online.value } },
        unmetered = unmetered,
        editedSince = edits::editedSince,
        stored = { since -> edits.refreshed(since) { ids -> inParts(ids) { store.use { likesOf(it) } } } },
        lost = lost,
        now = now,
        wait = wait,
    )

    init { scope.launch { sync.load() } }

    /** Where answers come from now. A page is loaded again when this changes, and only then. */
    enum class From { Store, Server, Phone }

    val from: StateFlow<From> = combine(sync.state, online) { s, on -> from(s, on) }
        .stateIn(scope, SharingStarted.Eagerly, from(sync.state.value, online.value))

    private fun from(s: LibraryState?, on: Boolean) = if (s != null) From.Store else if (on) From.Server else From.Phone

    override val hasServer = true
    override val serverAnswers: Boolean get() = online.value

    /** The stored library is complete and in use. */
    val isStored: Boolean get() = sync.state.value != null

    fun use(client: SubsonicClient) { this.client = client }

    /** The account isn't in use any more ([delete]: signed out). */
    suspend fun close(delete: Boolean = false) {
        job.cancelAndJoin()
        store.close(delete)
    }

    /** Whether everything is read again; see [LibrarySync.progress]. */
    fun reload() = sync.event(SyncRules.Event.reload)

    // ---- reading ----

    private fun elsewhere(): MusicLibrary = if (online.value) client else onPhone.value

    /** The stored answer; [other] while nothing is stored, or when [read] finds nothing (null). */
    private suspend fun <T : Any> stored(other: suspend MusicLibrary.() -> T, read: suspend LibraryDao.(LibraryState) -> T?): T {
        here { read(it) }?.let { return it }
        return elsewhere().other()
    }

    /** What the store says; null while nothing is stored, or when it can't be used just now. */
    private suspend fun <T : Any> here(read: suspend LibraryDao.(LibraryState) -> T?): T? {
        sync.loaded.await()
        val s = sync.state.value ?: return null
        return try {
            store.use { read(s) }
        } catch (e: LibraryStore.Replaced) {
            sync.forget()
            null
        } catch (e: SQLException) {
            if (e !is LibraryStore.Closed) Log.w(TAG, "the stored library didn't answer: $e")
            null
        }
    }

    /** [load] now and again after every change to the library, and when answers begin to come from somewhere else. */
    fun <T> watch(vararg tables: String, load: suspend MusicLibrary.() -> T): Flow<T> = from.flatMapLatest { f ->
        when (f) {
            From.Store -> store.watch(*tables) { load() }
            From.Server -> flow { emit(load()) }
            From.Phone -> onPhone.flatMapLatest { flow { emit(load()) } }
        }
    }.distinctUntilChanged()

    private val asking = HashSet<String>()

    /**
     * The tables can't be sure to give the server's own answer for [key]: it is asked behind the answer
     * already shown, once, and its answer (ids) is kept until the next full read.
     */
    private fun askBehind(key: String, ask: suspend SubsonicClient.() -> List<String>) {
        if (!online.value) return
        synchronized(asking) { if (!asking.add(key)) return }
        val read = sync.state.value?.fullReadAt
        scope.launch {
            try {
                val ids = client.ask()
                // Another full read meanwhile: this answer may be older than the tables.
                if (sync.state.value?.fullReadAt == read) store.use { keep(KeptRow(key, ids.joinToString("\n"))) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "the server's own answer didn't come: $e")
                if (e !is SubsonicException && e !is SQLException) lost()
            } finally {
                synchronized(asking) { asking -= key }
            }
        }
    }

    private suspend fun LibraryDao.keptIds(key: String): List<String>? = kept(key)?.let { t -> if (t.isEmpty()) emptyList() else t.split('\n') }

    private suspend fun LibraryDao.albumsByIds(ids: List<String>): List<AlbumRow> {
        val rows = inParts(ids.distinct()) { albumsIn(it) }.associateBy { it.id }
        return ids.mapNotNull { rows[it] }
    }

    private suspend fun LibraryDao.songsByIds(ids: List<String>): List<SongRow> {
        val rows = inParts(ids.distinct()) { songsIn(it) }.associateBy { it.id }
        return ids.mapNotNull { rows[it] }
    }

    override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?): List<Album> {
        val ask: suspend MusicLibrary.() -> List<Album> = { albumList(type, size, offset, genre) }
        // What is played changes with every listen on any device: the server's word while it answers.
        if (online.value && (type == "recent" || type == "frequent")) {
            try {
                return client.albumList(type, size, offset, genre)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!isStored) throw e
                if (e !is SubsonicException && e !is SQLException) lost()
            }
        }
        return stored(ask) {
            when (type) {
                "newest" -> albumsNewest(size, offset)
                "recent" -> albumsPlayed(size, offset)
                "frequent" -> albumsMostPlayed(size, offset)
                "random" -> albumsRandom(size)
                "starred" -> albumsLiked().drop(offset).take(size)
                "byGenre" -> albums(Int.MAX_VALUE, 0).filter { a -> Refs.genres(a.genres).any { it.name.equals(genre, ignoreCase = true) } }.drop(offset).take(size)
                else -> albums(size, offset)
            }.map { it.toAlbum() }
        }
    }

    override suspend fun album(id: String): Album {
        if (isPhones(id)) return onPhone.value.album(id)
        return stored({ album(id) }) {
            val row = album(id) ?: return@stored null
            val songs = songsOfAlbum(id)
            val key = "album:$id"
            val kept = keptIds(key)
            if (kept == null && (songs.size != row.songCount || sameNumberTwice(songs))) {
                askBehind(key) { album(id).song.map { it.id } }
            }
            val inOrder = if (kept == null) songs else kept.mapNotNull { k -> songs.firstOrNull { it.id == k } }
            row.toAlbum(inOrder.map { it.toSong() })
        }
    }

    /** Two songs with the same disc and track: the server sorts them by a name it doesn't send. */
    private fun sameNumberTwice(songs: List<SongRow>): Boolean = songs.zipWithNext().any { (a, b) -> (a.discNumber ?: 0) == (b.discNumber ?: 0) && (a.track ?: 0) == (b.track ?: 0) }

    override suspend fun artists(): List<Artist> = stored({ artists() }) { artists().map { it.toArtist() } }

    override suspend fun artist(id: String): Artist {
        if (isPhones(id)) return onPhone.value.artist(id)
        return stored({ artist(id) }) { s ->
            val row = artist(id) ?: return@stored null
            val key = "artist:$id"
            val kept = keptIds(key)
            if (kept != null) return@stored row.toArtist(albumsByIds(kept).map { it.toAlbum() })
            val albums = albumsOfArtist(id, if (s.participations) AlbumArtistRow.ON_A_SONG else AlbumArtistRow.ALBUM_ARTIST)
            // The server's own count tells whether these are its albums. Guests aren't in its list, so it is asked.
            if (row.pos == null || albums.size != row.albumCount) {
                askBehind(key) {
                    val a = artist(id)
                    if (row.pos == null) store.use { if (artist(id)?.pos == null) putArtists(listOf(ArtistRow.of(a, null))) }
                    a.album.map { it.id }
                }
            }
            row.toArtist(albums.map { it.toAlbum() })
        }
    }

    override suspend fun albumsByYear(from: Int, to: Int): List<Album> = stored({ albumsByYear(from, to) }) { s ->
        val key = "years:$from-$to"
        val kept = keptIds(key)
        if (kept != null) return@stored albumsByIds(kept).map { it.toAlbum() }
        // How a year is chosen is Navidrome's rule; another server is asked.
        if (s.serverType != NAVIDROME) askBehind(key) { albumsByYear(from, to).map { it.id } }
        albumsOfYears(from, to).map { it.toAlbum() }
    }

    override suspend fun genres(): List<Genre> = stored({ genres() }) { genres().map { it.toGenre() } }

    override suspend fun songsByGenre(genre: String, count: Int, offset: Int): List<Song> = stored({ songsByGenre(genre, count, offset) }) { s ->
        val key = "genre:$genre"
        val kept = keptIds(key)
        if (kept != null) return@stored songsByIds(kept.drop(offset).take(count)).map { it.toSong() }
        val said = genre(genre)?.songCount
        if (s.serverType != NAVIDROME || said != songCountOfGenre(genre)) {
            askBehind(key) {
                val ids = ArrayList<String>()
                while (true) {
                    val page = songsByGenre(genre, LibrarySync.PAGE, ids.size)
                    ids += page.map { it.id }
                    if (page.size < LibrarySync.PAGE) break
                }
                ids.distinct()
            }
        }
        (if (s.genresById) songsOfGenreById(genre, count, offset) else songsOfGenre(genre, count, offset)).map { it.toSong() }
    }

    override suspend fun songs(size: Int, offset: Int): List<Song> =
        stored({ songs(size, offset) }) { songsAt(offset, offset + size).map { it.toSong() } }

    /** How many songs [songs] can give; null while nothing is stored. */
    suspend fun songCount(): Int? = here { songCount() }

    override suspend fun allSongs(onProgress: (Int) -> Unit): List<Song> = stored({ allSongs(onProgress) }) {
        val n = songCount()
        val all = ArrayList<Song>(n)
        var from = 0
        while (from < n) {
            songsAt(from, from + BLOCK).mapTo(all) { it.toSong() }
            from += BLOCK
            onProgress(all.size)
        }
        all
    }

    override suspend fun randomSongs(size: Int, genre: String?): List<Song> = stored({ randomSongs(size, genre) }) {
        (if (genre == null) songsRandom(size) else songsRandomOfGenre(genre, size)).shuffled().map { it.toSong() }
    }

    override suspend fun playlists(): List<Playlist> = stored({ playlists() }) { playlists().map { it.toPlaylist() } }

    override suspend fun playlist(id: String): Playlist = stored({ playlist(id) }) {
        val row = playlist(id) ?: return@stored null
        val songs = songsOfPlaylist(id)
        // Songs the library doesn't have (yet): only the server can show those.
        if (songs.size != playlistSize(id) && online.value) return@stored null
        // A smart playlist chooses its songs again after a while.
        val until = timeKey(row.validUntil)
        if (until != null && until < now() * 1_000_000) askList(row)
        row.toPlaylist(songs.map { it.toSong() })
    }

    private fun askList(row: PlaylistRow) {
        if (!online.value) return
        val key = "playlist:${row.id}"
        synchronized(asking) { if (!asking.add(key)) return }
        scope.launch {
            try {
                store(client.playlist(row.id))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (e !is SubsonicException && e !is SQLException) lost()
            } finally {
                synchronized(asking) { asking -= key }
            }
        }
    }

    /** A playlist as the server just answered it. */
    private suspend fun store(p: Playlist) = store.use {
        val had = playlist(p.id) ?: return@use
        putPlaylist(PlaylistRow.of(p.copy(songCount = if (p.validUntil != null) p.songCount else had.songCount), had.pos), p.entry.map { it.id })
    }

    override suspend fun starred(): Starred = stored({ starred() }) {
        Starred(artistsLiked().map { it.toArtist() }, albumsLiked().map { it.toAlbum() }, songsLiked().map { it.toSong() })
    }

    /** From the first letter, without the server: titles that are it, begin with it, then anything with words that begin with it. */
    override suspend fun search(query: String, songs: Int, albums: Int, artists: Int): SearchResult = stored({ search(query, songs, albums, artists) }) {
        val q = SearchText.words(query)
        val match = SearchText.match(query)
        if (match == null) {
            val sign = query.trim()
            if (sign.isEmpty()) return@stored SearchResult()
            return@stored SearchResult(
                artistsWithSign(sign).take(artists).map { it.toArtist() }, albumsWithSign(sign, albums).map { it.toAlbum() },
                foundSongs(songsWithSign(sign, songs)),
            )
        }
        val end = q + SearchText.END
        val found = if (songs == 0) emptyList() else {
            val first = songsBeginning(q, end, songs)
            val left = songs - first.size
            val more = when {
                left == 0 -> emptyList()
                songsMatching(match, MANY) < MANY -> songsContaining(match, q, end, left)
                else -> songsContainingOfMany(match, q, end, left)
            }
            foundSongs(first + more)
        }
        val people = if (artists == 0) emptyList() else artistsWith(q).map { it.toArtist() }
        SearchResult(
            artists = SearchRanking.artists(query, people, found).take(artists),
            albums = if (albums == 0) emptyList() else albumsMatching(match, q, end, albums).map { it.toAlbum() },
            songs = found,
        )
    }

    private suspend fun LibraryDao.foundSongs(at: List<Long>): List<Song> {
        if (at.isEmpty()) return emptyList()
        val rows = songsAtRows(at).associateBy { it.at }
        return at.mapNotNull { rows[it]?.row?.toSong() }
    }

    override suspend fun lyrics(song: Song): LyricsResult = if (online.value && !song.isLocal) client.lyrics(song) else onPhone.value.lyrics(song)

    /** The song as the library has it now, or null. */
    suspend fun song(id: String): Song? = here { song(id) }?.toSong()

    // ---- what the user does ----

    /** A like or rating made here: the store shows it too. */
    suspend fun edited(id: String, shown: EditQueue.Shown) {
        here {
            setLike(id, shown.starred)
            setRating(id, shown.rating)
        }
    }

    /** The server has counted a listen: so does the store, without asking. */
    suspend fun listened(id: String, timeMs: Long) {
        here { addListen(id, java.time.Instant.ofEpochMilli(timeMs).toString()) }
    }

    companion object {
        private const val TAG = "RimelightLibrary"
        private const val NAVIDROME = "navidrome"
        private const val BLOCK = 2_000
        /** From this many matches on, going down the most played songs finds enough of them sooner than sorting all. */
        private const val MANY = 2_000

        fun accountOf(c: SubsonicClient) = "${c.server.baseUrl}|${c.server.user}"

        /** Ids that [OfflineLibrary] and phone music make up: never a server's. */
        private fun isPhones(id: String) = id.startsWith("local-") || id.startsWith("local:") || id.startsWith("name:") || id.startsWith("song:")
    }
}
