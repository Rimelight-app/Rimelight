package com.tonihk00.clearplay.player

import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaSession
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient

/**
 * What a play request from outside the app (Android Auto's tree, an app starting a song by its
 * id) means: one resolver for onSetMediaItems and onAddMediaItems (PlaybackService).
 *
 * - `song/<parent>/<parentId>/<id>`: the whole album / playlist / favourites list from that song;
 *   a search result (`search-album`) plays its album from that song, or the song alone when the
 *   album can't be loaded;
 * - `album/…`, `playlist/…`, `dl-album/…`, `fav`: that list from its first song;
 *   `shuffle-album/…`: the album shuffled;
 * - `shuffle`: shuffle library (QueueFiller.startingSongs, as the app's button);
 * - `resume`: the saved queue (Resumption);
 * - `recent-queue` (the home-screen widget with nothing saved): the songs of the recently played
 *   albums (widget/RecentQueue); offline or nothing played yet, shuffle library;
 * - `radio-album/…`, `radio-artist/…` (1.6.5): Start radio (Radio.start, as the app does it):
 *   songs like the album / artist, titled "Radio: <name>", with Keep playing similar music on;
 *   nothing found, a failure or a timeout is NothingToPlay("No similar music found for …") and
 *   the queue stays as it was;
 * - anything else: a song id, played alone.
 * Items are built as the app builds them ([AutoSource.items]); items that already carry a stream
 * URL (the app's own controller) pass through. Playing anything but shuffle library ends it.
 */
@UnstableApi
class AutoPlay(
    private val source: AutoSource,
    private val browser: AutoBrowser,
    /** Shuffle library on or off (QueueFiller.setEndless). */
    private val setEndless: (Boolean) -> Unit,
    /** Shuffle mode of the player. */
    private val setShuffle: (Boolean) -> Unit,
    /** Resumption.restore(forPlayback = true): the saved queue with its modes put back, or null. */
    private val resume: suspend () -> MediaSession.MediaItemsWithStartPosition?,
    /** Runs after the player took the new items (shuffle library's refill must see the new queue). */
    private val afterSet: (() -> Unit) -> Unit,
    private val random: (Int) -> Int = { n -> (0 until n).random() },
    /** Turns Keep playing similar music on (the app's setting). */
    private val similarOn: suspend () -> Unit = {},
) {
    /** A play request turned into a queue, and the modes that go with it. */
    data class Plan(
        val songs: List<Song>,
        val index: Int,
        val shuffle: Boolean = false,
        /** Shuffle library on afterwards. */
        val endless: Boolean = false,
        /** Already built (the saved queue): used as is. */
        val prebuilt: MediaSession.MediaItemsWithStartPosition? = null,
        /** The list's name for the queue title (a playlist, Favourite songs; [QueueTitle]). */
        val queue: String? = null,
        /** Start radio: Keep playing similar music was turned on for this queue (Radio.start). */
        val similarMusic: Boolean = false,
    )

    /** Couldn't make anything playable of the request. */
    class NothingToPlay(message: String) : Exception(message)

    /** The queue for [id] (a browse id or a song id), or null when it can't be loaded. */
    suspend fun plan(id: String): Plan? {
        val where = source.where()
        return when (val parsed = AutoIds.parse(id)) {
            is AutoId.Song -> songIn(parsed, where)
            is AutoId.Album, is AutoId.Playlist, is AutoId.DownloadedAlbum, AutoId.Favourites ->
                songList(parsed, where)?.takeIf { it.songs.isNotEmpty() }?.let { Plan(it.songs, 0, queue = it.queueName) }
            is AutoId.ShuffleAlbum -> songsOf(AutoId.Album(parsed.id), where)?.takeIf { it.isNotEmpty() }
                ?.let { Plan(it, random(it.size), shuffle = true) }
            AutoId.Shuffle -> libraryOf(where)?.let { QueueFiller.startingSongs(it) }?.takeIf { it.isNotEmpty() }
                ?.let { Plan(it, 0, shuffle = false, endless = true) }
            AutoId.Resume -> resume()?.let { Plan(emptyList(), it.startIndex, prebuilt = it) }
            AutoId.RecentQueue -> recentQueue(where) ?: plan(AutoIds.encode(AutoId.Shuffle))
            is AutoId.RadioAlbum -> radio(parsed, where)
            is AutoId.RadioArtist -> radio(parsed, where)
            null -> songById(id, where)?.let { Plan(listOf(it), 0) }
            else -> null
        }
    }

    /**
     * Start radio from the car: the seed's name from the list the row was in (cached) or one server
     * call, then Radio.start (similar music on, the songs as a "Radio: <name>" queue). Anything
     * short of songs throws NothingToPlay with the app's message, before anything changed.
     */
    private suspend fun radio(id: AutoId, where: AutoSource.Where): Plan {
        val online = where as? AutoSource.Where.Online
        val lib = online?.library
        suspend fun name(list: AutoId, load: suspend () -> String): String? = browser.cachedSubtitle(list, id) ?: lib?.let {
            try {
                kotlinx.coroutines.withTimeoutOrNull(AutoBrowser.CALL_TIMEOUT_MS) { load() }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                null
            }
        }
        val seed: Radio.Seed = when (id) {
            is AutoId.RadioAlbum -> Radio.Seed.OfAlbum(id.id, name(AutoId.Album(id.id)) { lib!!.album(id.id).name } ?: "this album")
            is AutoId.RadioArtist -> Radio.Seed.OfArtist(id.id, name(AutoId.Artist(id.id)) { lib!!.artist(id.id).name } ?: "this artist")
            else -> throw NothingToPlay("Couldn't play this")
        }
        val src = source.similar().takeIf { online != null } ?: throw NothingToPlay(Radio.nothingFound(seed))
        var plan: Plan? = null
        kotlinx.coroutines.withTimeoutOrNull(AutoBrowser.CALL_TIMEOUT_MS * 2) {
            Radio.start(src, seed, similarOn) { songs, title -> plan = Plan(songs, 0, queue = title, similarMusic = true) }
        }
        return plan ?: throw NothingToPlay(Radio.nothingFound(seed))
    }

    /** The recently played albums' songs from the server, or null (offline, nothing played yet). */
    private suspend fun recentQueue(where: AutoSource.Where): Plan? {
        val lib = (where as? AutoSource.Where.Online)?.library ?: return null
        val songs = kotlinx.coroutines.withTimeoutOrNull(AutoBrowser.CALL_TIMEOUT_MS * 2) {
            com.tonihk00.clearplay.widget.RecentQueue.songs({ n -> lib.albumList("recent", n) }, { id -> lib.album(id).song })
        }
        return songs?.takeIf { it.isNotEmpty() }?.let { Plan(it, 0) }
    }

    private suspend fun songIn(id: AutoId.Song, where: AutoSource.Where): Plan? {
        val listId: AutoId? = when (id.parent) {
            AutoId.PARENT_ALBUM, AutoId.PARENT_SEARCH -> id.parentId.takeIf { it.isNotEmpty() }?.let { AutoId.Album(it) }
            AutoId.PARENT_DOWNLOAD -> AutoId.DownloadedAlbum(id.parentId)
            AutoId.PARENT_PLAYLIST -> AutoId.Playlist(id.parentId)
            AutoId.PARENT_FAV -> AutoId.Favourites
            else -> null
        }
        val loaded = listId?.let { songList(it, where) }
        val list = loaded?.songs.orEmpty()
        // A playlist can hold a song twice: the first one is played.
        val at = list.indexOfFirst { it.id == id.songId }
        if (at >= 0) return Plan(list, at, queue = loaded?.queueName)
        // The list couldn't be loaded (no album, offline and not downloaded, an error): the song alone.
        return songById(id.songId, where)?.let { Plan(listOf(it), 0) }
    }

    /** The songs of a list, as the car shows it (cached for 5 minutes); null when it can't be loaded. */
    private suspend fun songsOf(id: AutoId, where: AutoSource.Where): List<Song>? = songList(id, where)?.songs

    /** A song list and its name, as the car shows it; null when it can't be loaded. */
    private class SongList(val songs: List<Song>, val queueName: String?)

    private suspend fun songList(id: AutoId, where: AutoSource.Where): SongList? =
        try { browser.loaded(id, where)?.let { l -> l.songs?.let { SongList(it, l.queueName) } } } catch (e: AutoBrowser.ServerProblem) { null }

    private fun libraryOf(where: AutoSource.Where): com.tonihk00.clearplay.data.api.MusicLibrary? = when (where) {
        is AutoSource.Where.Online -> where.library
        is AutoSource.Where.Offline -> where.offline
        is AutoSource.Where.Local -> where.library
        else -> null
    }

    /** A single song: from downloads or phone music (no network), else from the server. */
    suspend fun songById(id: String): Song? = songById(id, source.where())

    private suspend fun songById(id: String, where: AutoSource.Where): Song? {
        source.downloads().firstOrNull { it.id == id }?.let { return it }
        source.phoneMusic().firstOrNull { it.id == id }?.let { return it }
        if (id.startsWith(Song.LOCAL_PREFIX)) return null
        val client = (where as? AutoSource.Where.Online)?.library as? SubsonicClient ?: return null
        return try {
            kotlinx.coroutines.withTimeoutOrNull(AutoBrowser.CALL_TIMEOUT_MS) { client.song(id) }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
    }

    /**
     * onSetMediaItems for requests the app didn't build (no stream URL): one item is a browse id
     * or a song id and becomes its whole queue; several are played as the songs they name.
     */
    suspend fun set(items: List<MediaItem>, startIndex: Int, startPositionMs: Long): MediaSession.MediaItemsWithStartPosition {
        val one = items.singleOrNull()
        // Voice ("play … on Rimelight", playFromSearch): the query, and what the assistant understood.
        if (one != null && one.requestMetadata.mediaUri == null && (one.requestMetadata.searchQuery != null || one.mediaId.isEmpty())) {
            return apply(voice(one.requestMetadata.searchQuery.orEmpty(), one.requestMetadata.extras))
        }
        if (items.size == 1 && items[0].requestMetadata.mediaUri == null) {
            val plan = plan(items[0].mediaId) ?: throw NothingToPlay("Couldn't play this")
            return apply(plan)
        }
        val resolved = items.map { passThrough(it) ?: songById(it.mediaId)?.let { s -> source.items(listOf(s)).single() } }
        val keep = resolved.filterNotNull()
        if (keep.isEmpty()) throw NothingToPlay("Couldn't play this")
        setEndless(false)
        val index = if (startIndex == C.INDEX_UNSET) C.INDEX_UNSET else keep.indexOf(resolved.getOrNull(startIndex)).coerceAtLeast(0)
        return MediaSession.MediaItemsWithStartPosition(keep, index, startPositionMs)
    }

    /**
     * A voice request: an exact album (name, and artist if the assistant gave one), else a
     * playlist of that name, else the songs that match, else "Couldn't find <query>". Nothing
     * asked for ("play some music"): the saved queue, else shuffle library.
     * [extras] may carry MediaStore.EXTRA_MEDIA_ARTIST / ALBUM / TITLE / PLAYLIST / GENRE.
     */
    suspend fun voice(query: String, extras: android.os.Bundle?): Plan {
        val q = query.trim()
        if (q.isEmpty()) {
            return plan(AutoIds.encode(AutoId.Resume)) ?: plan(AutoIds.encode(AutoId.Shuffle)) ?: throw NothingToPlay("Couldn't find any music")
        }
        val where = source.where()
        val lib = libraryOf(where) ?: throw NothingToPlay("Open Rimelight on your phone to sign in")
        fun hint(key: String) = extras?.getString(key)?.trim()?.takeIf { it.isNotEmpty() }
        val album = hint(android.provider.MediaStore.EXTRA_MEDIA_ALBUM)
        val artist = hint(android.provider.MediaStore.EXTRA_MEDIA_ARTIST)
        val title = hint(android.provider.MediaStore.EXTRA_MEDIA_TITLE)
        val playlist = hint(PLAYLIST_EXTRA)
        fun same(a: String?, b: String?) = a != null && b != null && AutoTree.sortKey(a) == AutoTree.sortKey(b)
        suspend fun <T> quiet(block: suspend () -> T): T? = try {
            kotlinx.coroutines.withTimeoutOrNull(AutoBrowser.CALL_TIMEOUT_MS) { block() }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { null }

        // 1. An album of exactly that name (by that artist, if given).
        val albumName = album ?: q
        quiet { lib.search(albumName, 0, 20, 0) }?.albums
            ?.firstOrNull { same(it.name, albumName) && (artist == null || same(it.artist, artist)) }
            ?.let { a -> songsOf(AutoId.Album(a.id), where)?.takeIf { it.isNotEmpty() }?.let { return Plan(it, 0) } }
        // 2. A playlist of that name.
        quiet { lib.playlists() }?.firstOrNull { same(it.name, playlist ?: q) }
            ?.let { p -> songsOf(AutoId.Playlist(p.id), where)?.takeIf { it.isNotEmpty() }?.let { return Plan(it, 0, queue = p.name) } }
        // 3. The songs that match (by that artist first, if given).
        val songs = quiet { lib.search(title ?: q, VOICE_SONGS, 0, 0) }?.songs.orEmpty()
        val byArtist = if (artist != null) songs.filter { same(it.artist, artist) } else emptyList()
        (byArtist.ifEmpty { songs }).takeIf { it.isNotEmpty() }?.let { return Plan(it, 0) }
        throw NothingToPlay("Couldn't find $q")
    }

    /** The queue for a [Plan], with its modes set: shuffle library only for shuffle, the saved modes for resume. */
    fun apply(plan: Plan): MediaSession.MediaItemsWithStartPosition {
        plan.prebuilt?.let { return it }
        setEndless(false)
        setShuffle(plan.shuffle)
        if (plan.endless) afterSet { setEndless(true) }
        return MediaSession.MediaItemsWithStartPosition(source.items(plan.songs).named(plan.queue), plan.index, 0)
    }

    /**
     * onAddMediaItems: items with a stream URL pass through; a song (or song row) is added alone,
     * a list (album, playlist, favourites, download) with all its songs.
     */
    suspend fun add(items: List<MediaItem>): List<MediaItem> = items.flatMap { item ->
        passThrough(item)?.let { return@flatMap listOf(it) }
        val songs = when (val id = AutoIds.parse(item.mediaId)) {
            is AutoId.Song -> listOfNotNull(songById(id.songId))
            null -> listOfNotNull(songById(item.mediaId))
            // A radio is played, never added to a queue.
            is AutoId.RadioAlbum, is AutoId.RadioArtist -> emptyList()
            else -> plan(item.mediaId)?.takeIf { it.prebuilt == null && !it.endless }?.songs.orEmpty()
        }
        source.items(songs)
    }

    companion object {
        /** MediaStore.EXTRA_MEDIA_PLAYLIST ("android.intent.extra.playlist"; the constant is newer than minSdk). */
        const val PLAYLIST_EXTRA = "android.intent.extra.playlist"
        const val VOICE_SONGS = 50
    }

    /** The app's own items: Media3 strips the URL between controller and session, it travels in requestMetadata. */
    private fun passThrough(item: MediaItem): MediaItem? {
        val uri = item.requestMetadata.mediaUri ?: return null
        return item.buildUpon().setUri(uri).setCustomCacheKey(com.tonihk00.clearplay.data.Downloads.cacheKey(item.mediaId)).build()
    }
}
