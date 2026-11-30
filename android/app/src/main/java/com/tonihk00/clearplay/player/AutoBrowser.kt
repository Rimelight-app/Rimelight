package com.tonihk00.clearplay.player

import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import androidx.annotation.DrawableRes
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaConstants
import androidx.media3.session.MediaLibraryService.LibraryParams
import androidx.media3.session.MediaLibraryService.MediaLibrarySession
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionError
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.guava.future
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.ConcurrentHashMap

/**
 * Android Auto's browse tree (PlaybackService's LibraryCallback asks it): loads what [AutoTree]
 * lays out from the library, off the main thread with 8 s per server call, keeps each list for
 * 5 minutes, and turns rows into MediaItems with CoverProvider covers and monochrome icons.
 */
@UnstableApi
class AutoBrowser(
    private val context: Context,
    private val scope: CoroutineScope,
    private val source: AutoSource,
    private val clock: () -> Long = SystemClock::elapsedRealtime,
) {
    /** Set by the service once the session exists (for notifyChildrenChanged). */
    var session: MediaLibrarySession? = null

    /** A list shown in the car, and for song lists the songs it was made from (what a tap plays). */
    class Loaded(val nodes: List<AutoNode>, val songs: List<Song>? = null) {
        /** How many the list stands for ("Showing 393 of 10000" when it doesn't fit): its songs, else its rows. */
        val total: Int get() = songs?.size ?: nodes.size
    }

    private class Entry(val at: Long, val loaded: Loaded)

    private val cache = ConcurrentHashMap<String, Entry>()

    /** Each browser's ROOT_CHILDREN_LIMIT from its root hints (Android Auto: 4). */
    private val rootLimits = ConcurrentHashMap<String, Int>()

    /** The song the Resume row names (as last told by the player), so its label follows at once. */
    @Volatile private var resumeSong: Song? = null

    /** A server call failed or took longer than 8 s. */
    class ServerProblem(cause: Throwable? = null) : Exception(cause)

    init {
        scope.launch { source.changes.collect { invalidate() } }
    }

    // ------------------------------------------------------------------ root

    /** Answers at once (no loading): the root, or with isRecent the "recently played" root. */
    fun root(browser: MediaSession.ControllerInfo, params: LibraryParams?): LibraryResult<MediaItem> {
        params?.extras?.getInt(MediaConstants.EXTRAS_KEY_ROOT_CHILDREN_LIMIT, 0)?.takeIf { it > 0 }?.let { rootLimits[browser.packageName] = it }
        val recent = params?.isRecent == true
        val id = if (recent) AutoId.Recent else AutoId.Root
        val root = MediaItem.Builder()
            .setMediaId(AutoIds.encode(id))
            .setMediaMetadata(
                MediaMetadata.Builder().setTitle("Rimelight").setIsBrowsable(true).setIsPlayable(false)
                    .setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED).build(),
            ).build()
        val extras = Bundle().apply {
            putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM)
            putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_PLAYABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM)
        }
        return LibraryResult.ofItem(root, LibraryParams.Builder().setRecent(recent).setExtras(extras).build())
    }

    // ------------------------------------------------------------------ children

    fun children(browser: MediaSession.ControllerInfo, parentId: String, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> =
        scope.future {
            val id = AutoIds.parse(parentId)
                ?: return@future LibraryResult.ofError(SessionError(SessionError.ERROR_BAD_VALUE, "Unknown item"))
            // The recently-played root: the saved song from disk, never the network; nothing saved
            // (or signed out) is an empty list, not an error.
            if (id == AutoId.Recent) {
                val saved = source.savedQueue()
                val nodes = AutoTree.recent(saved?.songs?.getOrNull(saved.index))
                return@future LibraryResult.ofItemList(ImmutableList.copyOf(nodes.map { item(it) }), params)
            }
            val where = source.where()
            try {
                val loaded = loaded(id, where, rootLimits[browser.packageName] ?: AutoTree.MAX_TABS)
                    ?: return@future errorFor(where)
                LibraryResult.ofItemList(ImmutableList.copyOf(fit(loaded.nodes, loaded.total).map { item(it) }), params)
            } catch (e: ServerProblem) {
                // Never the sign-in error for this: the account is fine, the server didn't answer.
                source.serverFailed()
                LibraryResult.ofError(SessionError(SessionError.ERROR_IO, unreachableText(serverOf(where))))
            }
        }

    /**
     * No library to show for [where]. Signed out: Media3 turns this error into the platform
     * session's error state (LIBRARY_ERROR_REPLICATION_MODE_FATAL), which Android Auto shows.
     */
    private fun errorFor(where: AutoSource.Where): LibraryResult<ImmutableList<MediaItem>> =
        if (where == AutoSource.Where.Starting) {
            LibraryResult.ofError(SessionError(SessionError.ERROR_INVALID_STATE, "Rimelight is starting. Try again in a moment."))
        } else {
            LibraryResult.ofError(SessionError(SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED, SIGN_IN_TEXT))
        }

    private fun unreachableText(server: String) = "Can't reach ${server.ifEmpty { "the server" }}. Downloads still work."

    /** The list for [id], from the cache when it is younger than 5 minutes. Null: nothing to show for [where]. */
    suspend fun loaded(id: AutoId, where: AutoSource.Where, rootLimit: Int = AutoTree.MAX_TABS): Loaded? {
        val key = AutoIds.encode(id)
        cache[key]?.let { if (clock() - it.at < CACHE_MS) return it.loaded }
        val loaded = withContext(Dispatchers.Default) { load(id, where, rootLimit) } ?: return null
        if (id != AutoId.Root) cache[key] = Entry(clock(), loaded)
        return loaded
    }

    private fun mode(where: AutoSource.Where): AutoTree.Mode? = when (where) {
        is AutoSource.Where.Online -> AutoTree.Mode.Online
        is AutoSource.Where.Offline -> AutoTree.Mode.Offline
        is AutoSource.Where.Local -> AutoTree.Mode.Local
        else -> null
    }

    /** The library lists are read from: the server online, downloads (and phone music) otherwise. */
    private fun libraryOf(where: AutoSource.Where): MusicLibrary? = when (where) {
        is AutoSource.Where.Online -> where.library
        is AutoSource.Where.Offline -> where.offline
        is AutoSource.Where.Local -> where.library
        else -> null
    }

    private fun serverOf(where: AutoSource.Where) = when (where) {
        is AutoSource.Where.Online -> where.server
        is AutoSource.Where.Offline -> where.server
        else -> ""
    }

    private suspend fun <T> call(block: suspend () -> T): T {
        val result = try {
            withTimeoutOrNull(CALL_TIMEOUT_MS) { Result.success(block()) }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        } ?: throw ServerProblem()
        return result.getOrElse { throw ServerProblem(it) }
    }

    private suspend fun load(id: AutoId, where: AutoSource.Where, rootLimit: Int): Loaded? {
        val mode = mode(where) ?: return null
        val lib = libraryOf(where) ?: return null
        val server = serverOf(where)
        return when (id) {
            AutoId.Root -> Loaded(AutoTree.tabs(rootLimit))
            is AutoId.Tab -> when (id.tab) {
                AutoId.TabKind.Home -> {
                    val saved = source.savedQueue()
                    val resume = saved?.let { s -> resumeSong?.takeIf { r -> s.songs.any { it.id == r.id } } ?: s.songs.getOrNull(s.index) }
                    val hasSongs = when (mode) {
                        AutoTree.Mode.Online -> true
                        else -> source.downloads().isNotEmpty() || source.phoneMusic().isNotEmpty()
                    }
                    Loaded(AutoTree.home(mode, server, resume, hasSongs))
                }
                AutoId.TabKind.Library -> {
                    val empty = if (mode != AutoTree.Mode.Local) emptySet() else buildSet {
                        if (lib.albumList(size = 1).isEmpty()) add(AutoId.LibAlbums)
                        if (lib.artists().isEmpty()) add(AutoId.LibArtists)
                        if (lib.starred().songs.isEmpty()) add(AutoId.Favourites)
                    }
                    Loaded(AutoTree.library(mode, server, empty))
                }
                AutoId.TabKind.Playlists ->
                    Loaded(AutoTree.playlists(mode, server, if (mode == AutoTree.Mode.Offline) emptyList() else call { lib.playlists() }))
                AutoId.TabKind.Downloads -> {
                    val (dl, phone) = downloadLibraries()
                    Loaded(AutoTree.downloads(dl.albumList(size = Int.MAX_VALUE), phone.albumList(size = Int.MAX_VALUE)))
                }
            }
            is AutoId.AlbumList -> Loaded(AutoTree.albumList(call { lib.albumList(id.type, AutoTree.RECENT_ALBUMS) }))
            AutoId.LibAlbums -> Loaded(AutoTree.albumsAZ(allAlbums(lib)))
            AutoId.LibArtists -> Loaded(AutoTree.artistsAZ(call { lib.artists() }))
            is AutoId.Artist -> Loaded(AutoTree.artistAlbums(call { lib.artist(id.id) }))
            is AutoId.Album -> call { lib.album(id.id) }.let { Loaded(AutoTree.albumSongs(it), it.song) }
            is AutoId.DownloadedAlbum -> downloadedAlbum(id.id)?.let { Loaded(AutoTree.albumSongs(it, downloaded = true), it.song) } ?: Loaded(emptyList(), emptyList())
            is AutoId.Playlist -> call { lib.playlist(id.id) }.let { Loaded(AutoTree.playlistSongs(it), it.entry) }
            AutoId.Favourites -> call { lib.starred() }.songs.let { Loaded(AutoTree.favourites(it), it) }
            else -> Loaded(emptyList())
        }
    }

    /** Every album: Navidrome gives at most 500 a page. */
    private suspend fun allAlbums(lib: MusicLibrary): List<Album> {
        if (lib !is SubsonicClient) return lib.albumList(size = Int.MAX_VALUE)
        val all = ArrayList<Album>()
        while (true) {
            val page = call { lib.albumList("alphabeticalByName", ALBUM_PAGE, all.size) }
            all += page
            if (page.size < ALBUM_PAGE) return all
        }
    }

    /** Downloads and (if allowed) phone music, each as its own library. */
    private fun downloadLibraries(): Pair<OfflineLibrary, OfflineLibrary> =
        OfflineLibrary(source.downloads()) to OfflineLibrary(source.phoneMusic())

    private suspend fun downloadedAlbum(id: String): Album? {
        val (dl, phone) = downloadLibraries()
        return runCatching { dl.album(id) }.getOrNull() ?: runCatching { phone.album(id) }.getOrNull()
    }

    // ------------------------------------------------------------------ search

    private class Found(val at: Long, val nodes: List<AutoNode>)

    private val searches = ConcurrentHashMap<String, Found>()

    /**
     * onSearch: searches now (the server, or downloads and phone music offline) and tells the
     * browser when the results are ready (notifySearchResultChanged); onGetSearchResult reads them.
     */
    fun search(browser: MediaSession.ControllerInfo, query: String, params: LibraryParams?): ListenableFuture<LibraryResult<Void>> {
        scope.launch {
            val nodes = runCatching { searchNodes(query) }.getOrDefault(emptyList())
            searches[query] = Found(clock(), nodes)
            session?.notifySearchResultChanged(browser, query, nodes.size, params)
        }
        return com.google.common.util.concurrent.Futures.immediateFuture(LibraryResult.ofVoid(params))
    }

    fun searchResult(query: String, params: LibraryParams?): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = scope.future {
        val nodes = searches[query]?.takeIf { clock() - it.at < CACHE_MS }?.nodes
            ?: try { searchNodes(query) } catch (e: ServerProblem) {
                source.serverFailed()
                return@future LibraryResult.ofError(SessionError(SessionError.ERROR_IO, "Search failed"))
            }
        LibraryResult.ofItemList(ImmutableList.copyOf(fit(nodes).map { item(it) }), params)
    }

    /** Songs (20), Albums (10), Artists (10), as groups. */
    suspend fun searchNodes(query: String): List<AutoNode> {
        val q = query.trim()
        if (q.isEmpty()) return emptyList()
        val lib = libraryOf(source.where()) ?: return emptyList()
        val r = call { lib.search(q, AutoTree.SEARCH_SONGS, AutoTree.SEARCH_ALBUMS, 40) }
        return AutoTree.search(com.tonihk00.clearplay.data.api.SearchRanking.ranked(q, r, AutoTree.SEARCH_ARTISTS))
    }

    /** The library a request is answered from: the server online, downloads (and phone music) otherwise. */
    suspend fun library(): MusicLibrary? = libraryOf(source.where())

    // ------------------------------------------------------------------ changes

    /** The playing song changed: the Resume row names it (refreshed in the car once per song). */
    fun songChanged(song: Song) {
        if (resumeSong?.id == song.id) return
        resumeSong = song
        val home = AutoIds.encode(AutoId.Tab(AutoId.TabKind.Home))
        cache.remove(home)
        session?.notifyChildrenChanged(home, 5, null)
    }

    /** The account or the library changed: everything is loaded again. */
    fun invalidate() {
        cache.clear()
        searches.clear()
        val s = session ?: return
        s.notifyChildrenChanged(AutoIds.encode(AutoId.Root), AutoTree.MAX_TABS, null)
        for (t in AutoId.TabKind.entries) s.notifyChildrenChanged(AutoIds.encode(AutoId.Tab(t)), 5, null)
    }

    // ------------------------------------------------------------------ items

    /**
     * A row as small as it can be: Media3 sends a legacy browser (Android Auto) at most 256 KB per
     * list and drops the rest, so only what differs from the defaults goes in (list style is the
     * root's default; grid is set only on rows whose children are albums).
     */
    fun item(n: AutoNode): MediaItem {
        var extras: Bundle? = null
        if (n.kind.childStyle == AutoNode.Style.Grid) {
            extras = Bundle().apply { putInt(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_BROWSABLE, MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_GRID_ITEM) }
        }
        n.group?.let { (extras ?: Bundle().also { b -> extras = b }).putString(MediaConstants.EXTRAS_KEY_CONTENT_STYLE_GROUP_TITLE, it) }
        val meta = MediaMetadata.Builder()
            .setTitle(n.title)
            .setIsBrowsable(n.browsable)
            .setIsPlayable(n.playable)
            .setArtworkUri(artOf(n))
            .setExtras(extras)
        // A song's second line is its artist (Bluetooth and Auto read it there); other rows a subtitle.
        if (n.kind == AutoNode.Kind.Song) meta.setArtist(n.subtitle) else meta.setSubtitle(n.subtitle)
        if (n.kind in FOLDER_KINDS) meta.setMediaType(mediaType(n))
        return MediaItem.Builder().setMediaId(AutoIds.encode(n.id)).setMediaMetadata(meta.build()).build()
    }

    /** As a plain string URI (Uri.parse): how a Uri parcels depends on its kind, and [estimate] must match Media3's. */
    private fun artOf(n: AutoNode): Uri? =
        (n.coverArt?.let { CoverUris.uri(context.packageName, it, source.client()?.server?.baseUrl) }
            ?: (n.icon ?: fallbackIcon(n.kind))?.let(::iconUri))?.let { Uri.parse(it.toString()) }

    /** Rows without a cover get the icon of what they are. */
    private fun fallbackIcon(kind: AutoNode.Kind): AutoNode.Icon? = when (kind) {
        AutoNode.Kind.Album -> AutoNode.Icon.Albums
        AutoNode.Kind.Artist -> AutoNode.Icon.Artists
        AutoNode.Kind.Playlist -> AutoNode.Icon.Playlists
        AutoNode.Kind.Song -> AutoNode.Icon.Song
        else -> null
    }

    /**
     * Keeps [nodes] under what Media3 hands a legacy browser in one list (256 KB of parcel; it cuts
     * the rest silently). A list that doesn't fit ends where it fits, with a row saying how many are
     * shown. The size is estimated from the strings each row carries.
     */
    fun fit(nodes: List<AutoNode>, total: Int = nodes.size, budget: Int = LIST_BUDGET_BYTES): List<AutoNode> {
        var used = 0
        val note = 2_000 // room for the closing row
        for ((i, n) in nodes.withIndex()) {
            used += estimate(n)
            if (used > budget - note) {
                if (debuggable) android.util.Log.d(AutoAccess.TAG, "list of ${nodes.size} rows cut at $i (${used / 1024} KB measured)")
                val kept = nodes.subList(0, i)
                // Song lists count songs (not the Shuffle row); a tap on one still plays the whole list.
                val shown = if (nodes.any { it.kind == AutoNode.Kind.Song }) kept.count { it.kind == AutoNode.Kind.Song } else kept.size
                val hint = if (shown < kept.size || nodes.first().kind == AutoNode.Kind.Song) "A song plays the whole list from there" else "Search finds the rest"
                return kept + AutoNode(AutoId.Message, "Showing $shown of $total", hint, AutoNode.Kind.Message, icon = AutoNode.Icon.Search)
            }
        }
        if (debuggable && nodes.size > 100) android.util.Log.d(AutoAccess.TAG, "list of ${nodes.size} rows fits (${used / 1024} KB measured)")
        return nodes
    }

    private val debuggable = context.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0

    /**
     * Parcel bytes of one row as Media3 hands it to a legacy browser: Media3's
     * MediaBrowserCompat.MediaItem writes its class name, its flags and the platform
     * MediaDescription, so the same platform objects are parcelled here (exact on every Android
     * version: API 26 rows are ~30 % bigger than Android 17's).
     */
    fun estimate(n: AutoNode): Int {
        val item = item(n)
        val m = item.mediaMetadata
        val desc = android.media.MediaDescription.Builder()
            .setMediaId(item.mediaId)
            .setTitle(m.title)
            .setSubtitle(if (n.kind == AutoNode.Kind.Song) m.artist else m.subtitle)
            .setIconUri(m.artworkUri)
            .setExtras(m.extras?.let(::Bundle)?.apply { if (n.kind in FOLDER_KINDS) putLong(MEDIA_TYPE_KEY, 0L) })
            .build()
        val flags = (if (n.browsable) android.media.browse.MediaBrowser.MediaItem.FLAG_BROWSABLE else 0) or
            (if (n.playable) android.media.browse.MediaBrowser.MediaItem.FLAG_PLAYABLE else 0)
        val p = android.os.Parcel.obtain()
        return try {
            p.writeString(LEGACY_ITEM_CLASS)
            android.media.browse.MediaBrowser.MediaItem(desc, flags).writeToParcel(p, 0)
            (p.dataSize() * ROW_MARGIN).toInt() + ROW_SLACK_BYTES
        } finally {
            p.recycle()
        }
    }

    private fun mediaType(n: AutoNode): Int = when (n.kind) {
        AutoNode.Kind.Album -> MediaMetadata.MEDIA_TYPE_ALBUM
        AutoNode.Kind.Artist -> MediaMetadata.MEDIA_TYPE_ARTIST
        AutoNode.Kind.Playlist -> MediaMetadata.MEDIA_TYPE_PLAYLIST
        AutoNode.Kind.Song -> MediaMetadata.MEDIA_TYPE_MUSIC
        AutoNode.Kind.AlbumFolder -> MediaMetadata.MEDIA_TYPE_FOLDER_ALBUMS
        AutoNode.Kind.ListFolder -> if (n.id == AutoId.LibArtists) MediaMetadata.MEDIA_TYPE_FOLDER_ARTISTS else MediaMetadata.MEDIA_TYPE_FOLDER_MIXED
        AutoNode.Kind.Tab -> if (n.id == AutoId.Tab(AutoId.TabKind.Playlists)) MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS else MediaMetadata.MEDIA_TYPE_FOLDER_MIXED
        AutoNode.Kind.Action, AutoNode.Kind.Message -> MediaMetadata.MEDIA_TYPE_MIXED
    }

    private val FOLDER_KINDS = setOf(AutoNode.Kind.Tab, AutoNode.Kind.ListFolder, AutoNode.Kind.AlbumFolder)

    @DrawableRes
    private fun iconRes(icon: AutoNode.Icon): Int = when (icon) {
        AutoNode.Icon.Home -> R.drawable.ic_house
        AutoNode.Icon.Library -> R.drawable.ic_library
        AutoNode.Icon.Playlists -> R.drawable.ic_list_music
        AutoNode.Icon.Downloads -> R.drawable.ic_download
        AutoNode.Icon.Shuffle -> R.drawable.ic_shuffle
        AutoNode.Icon.Resume -> R.drawable.ic_play_filled
        AutoNode.Icon.Albums -> R.drawable.ic_disc_3
        AutoNode.Icon.Artists -> R.drawable.ic_users
        AutoNode.Icon.Favourites -> R.drawable.ic_heart
        AutoNode.Icon.Recent -> R.drawable.ic_refresh_cw
        AutoNode.Icon.Alert -> R.drawable.ic_circle_alert
        AutoNode.Icon.Search -> R.drawable.ic_search
        AutoNode.Icon.Song -> R.drawable.ic_music
    }

    /** android.resource://<package>/drawable/<name> (names read at run time, so resource shrinking can't break them). */
    private fun iconUri(icon: AutoNode.Icon): Uri {
        val id = iconRes(icon)
        val res = context.resources
        return Uri.Builder().scheme(ContentResolver.SCHEME_ANDROID_RESOURCE).authority(context.packageName)
            .appendPath(res.getResourceTypeName(id)).appendPath(res.getResourceEntryName(id)).build()
    }

    companion object {
        const val SIGN_IN_TEXT = "Open Rimelight on your phone to sign in"
        const val CACHE_MS = 5 * 60_000L
        const val CALL_TIMEOUT_MS = 8_000L
        private const val ALBUM_PAGE = 500

        /** Media3's limit for one list to a legacy browser is 256 KB (MediaUtils.TRANSACTION_SIZE_LIMIT_IN_BYTES); a little margin. */
        const val LIST_BUDGET_BYTES = 250 * 1024

        /** Media3's legacy item class name, as Parcel.writeParcelable writes it. */
        private const val LEGACY_ITEM_CLASS = "androidx.media3.session.legacy.MediaBrowserCompat\$MediaItem"
        private const val MEDIA_TYPE_KEY = "androidx.media3.session.EXTRAS_KEY_MEDIA_TYPE_COMPAT"

        /** Media3's own MediaDescriptionCompat wrapper fields per row (a few ints). */
        private const val ROW_SLACK_BYTES = 24

        /**
         * Media3's own measure of a row came out up to ~9 % above this one on API 26 (377 rows cut
         * where 407 were measured to fit; on Android 17 it matched within a few %), so rows count
         * 15 % more: the list then always ends with its own "Showing N of M" row.
         */
        private const val ROW_MARGIN = 1.15
    }
}
