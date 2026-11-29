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
    )

    /** Couldn't make anything playable of the request. */
    class NothingToPlay(message: String) : Exception(message)

    /** The queue for [id] (a browse id or a song id), or null when it can't be loaded. */
    suspend fun plan(id: String): Plan? {
        val where = source.where()
        return when (val parsed = AutoIds.parse(id)) {
            is AutoId.Song -> songIn(parsed, where)
            is AutoId.Album, is AutoId.Playlist, is AutoId.DownloadedAlbum, AutoId.Favourites ->
                songsOf(parsed, where)?.takeIf { it.isNotEmpty() }?.let { Plan(it, 0) }
            is AutoId.ShuffleAlbum -> songsOf(AutoId.Album(parsed.id), where)?.takeIf { it.isNotEmpty() }
                ?.let { Plan(it, random(it.size), shuffle = true) }
            AutoId.Shuffle -> libraryOf(where)?.let { QueueFiller.startingSongs(it) }?.takeIf { it.isNotEmpty() }
                ?.let { Plan(it, 0, shuffle = false, endless = true) }
            AutoId.Resume -> resume()?.let { Plan(emptyList(), it.startIndex, prebuilt = it) }
            null -> songById(id, where)?.let { Plan(listOf(it), 0) }
            else -> null
        }
    }

    private suspend fun songIn(id: AutoId.Song, where: AutoSource.Where): Plan? {
        val listId: AutoId? = when (id.parent) {
            AutoId.PARENT_ALBUM, AutoId.PARENT_SEARCH -> id.parentId.takeIf { it.isNotEmpty() }?.let { AutoId.Album(it) }
            AutoId.PARENT_DOWNLOAD -> AutoId.DownloadedAlbum(id.parentId)
            AutoId.PARENT_PLAYLIST -> AutoId.Playlist(id.parentId)
            AutoId.PARENT_FAV -> AutoId.Favourites
            else -> null
        }
        val list = listId?.let { songsOf(it, where) }.orEmpty()
        // A playlist can hold a song twice: the first one is played.
        val at = list.indexOfFirst { it.id == id.songId }
        if (at >= 0) return Plan(list, at)
        // The list couldn't be loaded (no album, offline and not downloaded, an error): the song alone.
        return songById(id.songId, where)?.let { Plan(listOf(it), 0) }
    }

    /** The songs of a list, as the car shows it (cached for 5 minutes); null when it can't be loaded. */
    private suspend fun songsOf(id: AutoId, where: AutoSource.Where): List<Song>? =
        try { browser.loaded(id, where)?.songs } catch (e: AutoBrowser.ServerProblem) { null }

    private fun libraryOf(where: AutoSource.Where) = when (where) {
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

    /** The queue for a [Plan], with its modes set: shuffle library only for shuffle, the saved modes for resume. */
    fun apply(plan: Plan): MediaSession.MediaItemsWithStartPosition {
        plan.prebuilt?.let { return it }
        setEndless(false)
        setShuffle(plan.shuffle)
        if (plan.endless) afterSet { setEndless(true) }
        return MediaSession.MediaItemsWithStartPosition(source.items(plan.songs), plan.index, 0)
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
            else -> plan(item.mediaId)?.takeIf { it.prebuilt == null && !it.endless }?.songs.orEmpty()
        }
        source.items(songs)
    }

    /** The app's own items: Media3 strips the URL between controller and session, it travels in requestMetadata. */
    private fun passThrough(item: MediaItem): MediaItem? {
        val uri = item.requestMetadata.mediaUri ?: return null
        return item.buildUpon().setUri(uri).setCustomCacheKey(com.tonihk00.clearplay.data.Downloads.cacheKey(item.mediaId)).build()
    }
}
