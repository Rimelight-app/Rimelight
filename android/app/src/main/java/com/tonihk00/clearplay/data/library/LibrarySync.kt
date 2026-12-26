package com.tonihk00.clearplay.data.library

import android.database.SQLException
import android.util.Log
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.Genre
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.ScanStatus
import com.tonihk00.clearplay.data.api.SubsonicException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/** The last accepted full read. No such state: nothing was read yet, and the store isn't used. */
data class LibraryState(
    val serverVersion: String?,
    val serverType: String?,
    val lastScan: String?,
    /** As getScanStatus counted them (what a later count is compared with). */
    val songs: Int,
    val fullReadAt: Long,
    /** Likes and playlists. */
    val lightReadAt: Long,
    /** The server's artist pages also list albums on which the artist only performs (its ArtistParticipations setting). */
    val participations: Boolean,
    /** The server lists a genre's songs by their ids, not in the order of the library ([LibrarySync]'s genresById). */
    val genresById: Boolean = false,
) {
    fun rows() = listOf(
        StateRow("serverVersion", serverVersion.orEmpty()), StateRow("serverType", serverType.orEmpty()), StateRow("lastScan", lastScan.orEmpty()),
        StateRow("songs", "$songs"), StateRow("fullReadAt", "$fullReadAt"), StateRow("lightReadAt", "$lightReadAt"),
        StateRow("participations", "$participations"), StateRow("genresById", "$genresById"),
    )

    companion object {
        fun of(rows: List<StateRow>): LibraryState? {
            val m = rows.associate { it.key to it.value }
            fun text(key: String) = m[key]?.ifEmpty { null }
            return LibraryState(
                serverVersion = text("serverVersion"), serverType = text("serverType"), lastScan = text("lastScan"),
                songs = m["songs"]?.toIntOrNull() ?: return null, fullReadAt = m["fullReadAt"]?.toLongOrNull() ?: return null,
                lightReadAt = m["lightReadAt"]?.toLongOrNull() ?: 0L, participations = m["participations"] == "true",
                genresById = m["genresById"] == "true",
            )
        }
    }
}

/**
 * Keeps one account's stored library like the server's: decides with [SyncRules] when to look and how
 * much to read, reads into separate tables and swaps them in only when the counts prove the read
 * complete. One job at a time; cancelling [scope] stops it anywhere without harm.
 *
 * A request that fails never deletes anything: the stored library stays until a complete one replaces it.
 */
class LibrarySync(
    private val scope: CoroutineScope,
    private val store: LibraryStore,
    /** The server, or null while it doesn't answer. */
    private val source: () -> LibrarySource?,
    private val unmetered: () -> Boolean,
    /** Likes and ratings that a read begun at the given time can't know yet. */
    private val editedSince: (Long) -> List<EditedSong> = { emptyList() },
    /** A read is stored: it began at this time. */
    private val stored: suspend (Long) -> Unit = {},
    /** A request got no answer. */
    private val lost: () -> Unit = {},
    private val now: () -> Long = System::currentTimeMillis,
    /** Every wait goes through here (tests don't wait for minutes). */
    private val wait: (Long) -> Long = { it },
) {
    sealed interface Progress {
        data object Idle : Progress
        /** Asking what is new, or reading likes and playlists. */
        data object Checking : Progress
        /** [songs] of about [of] are read. */
        data class Reading(val songs: Int, val of: Int) : Progress
        /** The server is scanning its files: its lists are changing. */
        data object ServerScans : Progress
        /** A big library's first read waits for a network that isn't metered. */
        data object WaitsForWifi : Progress
        data object Failed : Progress
    }

    /** What is stored; null: nothing yet. [load] fills it from the file. */
    val state: StateFlow<LibraryState?> get() = _state
    private val _state = MutableStateFlow<LibraryState?>(null)
    val progress: StateFlow<Progress> get() = _progress
    private val _progress = MutableStateFlow<Progress>(Progress.Idle)

    private val lock = Any()
    private var job: Job? = null
    private var running = false
    private var lastCheckAt: Long? = null
    private var again = false
    private var reload = false
    private val wake = Channel<Unit>(Channel.CONFLATED)

    /** Done once the file was looked at: before that, nothing is known about what is stored. */
    val loaded = CompletableDeferred<Unit>()

    /** What the file says; called once, before anything else. */
    suspend fun load() {
        try {
            _state.value = LibraryState.of(store.use { states() })
        } catch (e: LibraryStore.Replaced) {
            // Damaged: an empty one takes its place.
        } catch (e: SQLException) {
            Log.w(TAG, "nothing can be stored on this phone now: $e") // no space left: the app works as without a store
        } finally {
            loaded.complete(Unit)
        }
    }

    /** The stored library is gone: read again as soon as possible. */
    fun forget() {
        _state.value = null
        synchronized(lock) { lastCheckAt = null }
        event(SyncRules.Event.appOpened)
    }

    fun event(event: SyncRules.Event) = synchronized(lock) {
        val since = lastCheckAt?.let { now() - it }
        when (SyncRules.start(event, since, serverAnswers = source() != null, running = running)) {
            SyncRules.Start.skip -> {}
            SyncRules.Start.checkAfter -> {
                again = true
                if (event == SyncRules.Event.reload) reload = true
                wake.trySend(Unit)
            }
            SyncRules.Start.check -> {
                reload = event == SyncRules.Event.reload
                again = false
                running = true
                val j = scope.launch(start = CoroutineStart.LAZY) { run() }
                job = j
                // Cancelled, or the scope is closed. A job that ended by itself has said so already.
                j.invokeOnCompletion { synchronized(lock) { if (job === j) running = false } }
                j.start()
            }
        }
        Unit
    }

    /** The network isn't metered any more: a big library that waited for that can be read now. */
    fun networkIsFree() {
        if (_progress.value == Progress.WaitsForWifi) event(SyncRules.Event.serverBack)
    }

    /** Until nothing is being read and nothing waits (tests). */
    internal suspend fun join() { synchronized(lock) { job }?.join() }

    private enum class Outcome { done, waitForScan, waitForWifi, notComplete, scannedMeanwhile, failed }

    private suspend fun run() {
        // The server may be faster than the file. Without this it looked as if nothing were stored, and everything was read again.
        loaded.await()
        var waits = 0
        var failures = 0
        while (true) {
            val all = synchronized(lock) { again = false; reload.also { lastCheckAt = now() } }
            val src = source()
            if (src == null) { // the next "server answers again" starts over
                _progress.value = Progress.Idle
                return
            }
            _progress.value = Progress.Checking
            val outcome = try {
                check(src, all)
            } catch (e: CancellationException) {
                throw e
            } catch (e: LibraryStore.Replaced) {
                _state.value = null
                Outcome.failed
            } catch (e: Exception) {
                Log.w(TAG, "reading the library stopped: $e")
                if (e !is SubsonicException && e !is SQLException) lost()
                Outcome.failed
            }
            if (outcome == Outcome.done) synchronized(lock) { if (!again) reload = false }
            _progress.value = when (outcome) {
                Outcome.waitForScan, Outcome.scannedMeanwhile -> Progress.ServerScans
                Outcome.waitForWifi -> Progress.WaitsForWifi
                Outcome.failed, Outcome.notComplete -> Progress.Failed
                Outcome.done -> Progress.Idle
            }
            val ms = when (outcome) {
                Outcome.waitForScan, Outcome.scannedMeanwhile -> SCAN_WAITS.getOrElse(waits++) { SCAN_WAITS.last() }
                Outcome.failed -> FAILED_WAITS.getOrNull(failures++)
                else -> null
            }
            val asked = synchronized(lock) { again.also { if (!it && ms == null) running = false } }
            if (asked) continue
            if (ms == null) return
            // Something asked for a look meanwhile (a finished scan, Reload): not a moment longer.
            withTimeoutOrNull(wait(ms)) { wake.receive() }
        }
    }

    private suspend fun check(src: LibrarySource, all: Boolean): Outcome {
        val before = src.scanStatus()
        val s = _state.value
        val stored = s?.let { SyncRules.Stored(it.serverVersion, it.lastScan, it.songs, now() - it.fullReadAt) }
        val server = SyncRules.Server(src.serverVersion, before.lastScan, before.count, before.scanning)
        return when (SyncRules.plan(stored, server, unmetered(), all)) {
            SyncRules.Plan.wait -> Outcome.waitForScan
            SyncRules.Plan.waitForUnmetered -> Outcome.waitForWifi
            SyncRules.Plan.light -> light(src, s!!)
            SyncRules.Plan.full -> full(src, before)
        }
    }

    // ---- likes and playlists ----

    /** One at a time reads and stores the playlists, or changes one: an older read must not cover what was changed here ([PlaylistEdits]). */
    private val lists = Mutex()

    internal suspend fun <T> withLists(block: suspend () -> T): T = lists.withLock { block() }

    /**
     * The playlists as [src] has them now, stored (inside [withLists]); and [id]'s: its row, whose number of songs
     * also counts those whose file is missing, and the songs it shows. Null: it is gone.
     */
    internal suspend fun readLists(src: LibrarySource, id: String?): Pair<Playlist, List<String>>? {
        if (_state.value == null) {
            val row = src.playlists().firstOrNull { it.id == id } ?: return null
            val p = src.playlist(row.id)
            return row.copy(changed = p.changed ?: row.changed) to p.entry.map { it.id }
        }
        val read = playlists(src, all = false, unknown = setOfNotNull(id))
        store.use { storeLists(read) }
        val row = read.rows.firstOrNull { it.id == id } ?: return null
        return row.toPlaylist() to read.songs.getValue(row.id)
    }

    private suspend fun light(src: LibrarySource, s: LibraryState): Outcome {
        val began = now()
        val liked = src.starred()
        lists.withLock {
            val lists = playlists(src, all = false)
            store.use {
                storeLight(
                    songs = liked.songs.map { Liked(it.id, it.starred, it.userRating) },
                    albums = liked.albums.map { Liked(it.id, it.starred, 0) },
                    artists = liked.artists.map { ArtistRow.of(it, null) },
                    lists = lists,
                    state = listOf(StateRow("lightReadAt", "${now()}")),
                    onTop = editedSince(began).filter { it.liked != null }.mapTo(HashSet()) { it.id },
                )
            }
        }
        _state.value = s.copy(lightReadAt = now())
        stored(began)
        return Outcome.done
    }

    /**
     * The server's playlists; only the songs of those that differ from the stored ones are read ([all]:
     * every one). [unknown]: lists that name songs the library doesn't have (any more).
     */
    private suspend fun playlists(src: LibrarySource, all: Boolean, unknown: Set<String> = emptySet()): ReadPlaylists {
        val server = src.playlists()
        val before = store.use { playlists() }.associateBy { it.id }
        val rows = arrayOfNulls<PlaylistRow>(server.size)
        val songs = HashMap<String, List<String>>()
        val read = ArrayList<IndexedValue<Playlist>>()
        for (p in server.withIndex()) {
            val had = before[p.value.id]?.let { SyncRules.ListState(it.changed, it.songCount) }
            val until = timeKey(p.value.validUntil)
            val expired = until != null && until < now() * 1_000_000
            if (all || p.value.id in unknown || SyncRules.playlist(had, SyncRules.ListState(p.value.changed, p.value.songCount), expired) == SyncRules.ListPlan.read) read += p
            rows[p.index] = PlaylistRow.of(p.value, p.index)
        }
        for (part in read.chunked(PARALLEL)) {
            val answers = coroutineScope {
                part.map { p ->
                    async {
                        try { retried { src.playlist(p.value.id) } } catch (e: SubsonicException) { null } // deleted meanwhile
                    }
                }.awaitAll()
            }
            for ((p, a) in part.zip(answers)) {
                if (a == null) { rows[p.index] = null; continue }
                songs[a.id] = a.entry.map { it.id }
                // A smart playlist chooses its songs when it is read, and gets new times by that.
                rows[p.index] = PlaylistRow.of(
                    p.value.copy(changed = a.changed ?: p.value.changed, validUntil = a.validUntil ?: p.value.validUntil,
                        songCount = if (a.validUntil != null) a.songCount else p.value.songCount),
                    p.index,
                )
            }
        }
        return ReadPlaylists(rows.filterNotNull(), songs)
    }

    // ---- everything ----

    private suspend fun full(src: LibrarySource, before: ScanStatus): Outcome {
        val began = now()
        val version = src.serverVersion
        _progress.value = Progress.Reading(0, before.count)
        store.use { dropRead() }

        var total: Int? = null
        var asked = 0
        while (true) {
            val page = retried { src.albumPage(PAGE, asked) }
            // Nothing could prove such a list complete: don't read thousands of songs for nothing.
            total = page.total ?: return Outcome.notComplete.also { Log.w(TAG, "this server doesn't say how many albums it has") }
            store.use {
                addAlbumPage(
                    page.albums.mapIndexed { i, a -> AlbumNew(AlbumRow.of(a, asked + i)) },
                    page.albums.flatMap { a -> albumArtists(a.id, a.artists.mapNotNull { it.id }.ifEmpty { listOfNotNull(a.artistId) }, AlbumArtistRow.ALBUM_ARTIST) },
                )
            }
            asked += page.albums.size
            if (page.albums.isEmpty() || asked >= total) break
        }
        val albums = store.use { readAlbums() }
        val expected = store.use { songsOfReadAlbums() }

        val artists = try { retried { src.artists() } } catch (e: SubsonicException) {
            // Navidrome answers "not found" when there is no artist at all.
            if (albums == 0 && e.code == 70) emptyList() else throw e
        }
        val genres = retried { src.genres() }
        val liked = retried { src.starred() }

        val guests = HashMap<String, String>()
        var attempt = 1
        var readBefore: Int? = null
        while (true) {
            val read = songs(src, expected, guests)
            val end = src.scanStatus()
            val same = end.lastScan == before.lastScan && src.serverVersion == version
            when (val d = SyncRules.accept(albums, total, read, expected, attempt, readBefore, same, end.scanning)) {
                SyncRules.Accept.accept -> break
                SyncRules.Accept.acceptAndLog -> {
                    Log.w(TAG, "the server lists $read songs twice, its albums hold $expected: accepted")
                    break
                }
                SyncRules.Accept.readSongsAgain -> {
                    Log.w(TAG, "the server listed $read songs, its albums hold $expected: reading them once more")
                    attempt = 2
                    readBefore = read
                    store.use { dropRead(songsOnly = true) }
                }
                SyncRules.Accept.discard -> {
                    Log.w(TAG, "read thrown away ($d): albums $albums of $total, songs $read of $expected, same scan $same, scanning ${end.scanning}")
                    store.use { dropRead() }
                    return if (!same || end.scanning) Outcome.scannedMeanwhile else Outcome.notComplete
                }
            }
        }
        closeGaps()

        val byId = genresById(src, genres)

        val listed = artists.mapIndexed { i, a -> ArtistRow.of(a, i) }
        val known = listed.mapTo(HashSet()) { it.id }
        val starredGuests = liked.artists.filter { it.id !in known }.associateBy { it.id }
        val others = (guests.keys + starredGuests.keys).filter { it !in known }
            .map { id -> starredGuests[id]?.let { ArtistRow.of(it, null) } ?: ArtistRow.of(Artist(id, guests[id].orEmpty()), null) }
        val belongs = participations(listed)
        val newIds = _state.value?.serverVersion != version
        lists.withLock {
            val lists = playlists(src, all = newIds, unknown = if (newIds) emptySet() else store.use { listsWithUnknownSongs() }.toSet())
            val state = LibraryState(version, src.serverType, before.lastScan, before.count, now(), now(), belongs, byId)
            val changed = store.use {
                swapRead(listed + others, genres.mapIndexed { i, g -> GenreRow(g.value, i, g.songCount, g.albumCount) }.distinctBy { it.value }, lists, state.rows(), editedSince(began))
            }
            Log.i(TAG, "library read: $albums albums, $expected songs, $changed rows changed or gone, ${now() - began} ms")
            _state.value = state
        }
        stored(began)
        return Outcome.done
    }

    /** All songs, [PARALLEL] pages at a time, until as many as [expected] are there (or the server has no more). Returns how many different ones. */
    private suspend fun songs(src: LibrarySource, expected: Int, guests: MutableMap<String, String>): Int {
        var offset = 0
        var read = 0
        var empty = 0
        while (SyncRules.readOn(expected, read, empty)) {
            // Past the expected end one page at a time: only to see whether there is more.
            val pages = ((expected - offset + PAGE - 1) / PAGE).coerceIn(1, PARALLEL)
            val from = offset
            val batch = coroutineScope { (0 until pages).map { i -> async { retried { src.songs(PAGE, from + i * PAGE) } } }.awaitAll() }
            for ((i, page) in batch.withIndex()) {
                empty = if (page.isEmpty()) empty + 1 else 0
                for (s in page) for (a in s.artists) if (a.id != null) guests.putIfAbsent(a.id, a.name.orEmpty())
                store.use {
                    addSongPage(
                        page.mapIndexed { n, s -> SongNew(SongRow.of(s, from + i * PAGE + n)) },
                        page.flatMap { s -> s.genres.map { it.name }.ifEmpty { listOfNotNull(s.genre) }.filter { it.isNotEmpty() }.map { SongGenreNew(SongGenreRow(it, s.id)) } },
                        page.filter { it.albumId != null }
                            .flatMap { s -> albumArtists(s.albumId!!, s.artists.mapNotNull { it.id }.ifEmpty { listOfNotNull(s.artistId) }, AlbumArtistRow.ON_A_SONG) }
                            .distinct(),
                    )
                }
            }
            offset += pages * PAGE
            read = store.use { readSongs() }
            _progress.value = Progress.Reading(read, expected)
        }
        return read
    }

    private fun albumArtists(albumId: String, ids: List<String>, role: Int) = ids.distinct().map { AlbumArtistNew(AlbumArtistRow(it, role, albumId)) }

    /** The list of all songs is read in blocks by [SongRow.pos], so that must count 0, 1, 2 …, also when the server listed a song twice. */
    private suspend fun closeGaps() {
        if (store.use { readSongsEnd() == readSongs() }) return
        store.use { closeSongGaps() }
    }

    /** Whether the server's artist pages list more than an artist's own albums: its own counts tell. */
    private suspend fun participations(artists: List<ArtistRow>): Boolean {
        val counts = store.use { readAlbumCounts() }.associateBy { it.artistId }
        var own = 0
        var all = 0
        for (a in artists) {
            val c = counts[a.id] ?: continue
            if (c.own == c.all) continue
            if (a.albumCount == c.own) own++ else if (a.albumCount == c.all) all++
        }
        return all > own
    }

    /**
     * In which order the server lists the songs of a genre. Navidrome names none, so it is whatever its
     * database finds first: the order of the library in a small one, the songs' ids in a big one (both
     * seen with 0.64.2). Its biggest genre tells.
     */
    private suspend fun genresById(src: LibrarySource, genres: List<Genre>): Boolean {
        val biggest = genres.maxByOrNull { it.songCount } ?: return false
        val ids = try { retried { src.songsByGenre(biggest.value, PAGE, 0) } } catch (e: SubsonicException) { return false }.map { it.id }
        return ids.size > 1 && ids == ids.sorted()
    }

    /** One lost request must not cost a read of a hundred: tried again twice. An answer that says no is an answer. */
    private suspend fun <T> retried(ask: suspend () -> T): T {
        for (ms in RETRIES) {
            try {
                return ask()
            } catch (e: CancellationException) {
                throw e
            } catch (e: SubsonicException) {
                throw e
            } catch (e: Exception) {
                delay(wait(ms))
                if (source() == null) throw e // offline by now
            }
        }
        return ask()
    }

    companion object {
        private const val TAG = "RimelightLibrary"
        const val PAGE = 500
        const val PARALLEL = 4
        private val RETRIES = longArrayOf(500, 2_000)
        private val SCAN_WAITS = longArrayOf(10_000, 20_000, 30_000, 60_000)
        private val FAILED_WAITS = longArrayOf(30_000, 120_000, 600_000)
    }
}
