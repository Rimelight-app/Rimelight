package com.tonihk00.clearplay.ui.shell

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameNanos
import androidx.navigation.NavHostController
import androidx.navigationevent.NavigationEventDispatcher
import androidx.navigationevent.NavigationEventTransitionState
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.AlbumBulk
import com.tonihk00.clearplay.ui.Opened
import com.tonihk00.clearplay.ui.Shows
import com.tonihk00.clearplay.ui.UiActions
import com.tonihk00.clearplay.ui.attempt
import com.tonihk00.clearplay.ui.components.NOT_DOWNLOADED
import com.tonihk00.clearplay.ui.components.OverlayBackHandler
import com.tonihk00.clearplay.ui.library.PlaylistAsk
import com.tonihk00.clearplay.ui.library.PlaylistEditor
import com.tonihk00.clearplay.ui.library.artistPage
import com.tonihk00.clearplay.ui.library.genrePage
import com.tonihk00.clearplay.ui.library.playlistPage
import com.tonihk00.clearplay.ui.library.playlistsToFill
import com.tonihk00.clearplay.ui.components.ToastState
import com.tonihk00.clearplay.ui.player.PlayerControls
import java.net.URLEncoder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** What pages, rows and menus can do ([UiActions]). [context] only tells whether the network is metered. */
internal class AppActions(
    private val app: ClearPlayApp,
    private val context: android.content.Context,
    private val nav: NavHostController,
    private val player: PlayerConnection,
    private val client: SubsonicClient?,
    private val scope: kotlinx.coroutines.CoroutineScope,
    private val toast: ToastState,
    private val closePlayer: () -> Unit,
    private val openMenu: (Song) -> Unit,
    private val backs: NavigationEventDispatcher? = null,
    private val travel: CoverTravel? = null,
    /** Opens the sheet that asks, in the song menu's place; null: closes that menu only. */
    private val ask: (PlaylistAsk?) -> Unit = {},
) : UiActions {
    /** The page about to open, read already. */
    val opened = Opened()
    private var opening: Job? = null

    /** Back as the pages' own arrow does it. */
    var goBack: () -> Unit = {}
    /** The page the tap was made on, while [opening] runs. */
    private var from: String? = null

    /**
     * Back in the moment between the tap and the page: the page stays closed. Without this, Back would leave
     * the page the tap was made on, or the app. The same until the new page listens to Back itself, a frame or two
     * after it was opened; then it goes back from there. Never switched while a back gesture runs: that would take
     * the gesture away from the page it belongs to (see BackDuringTransition).
     */
    val backWhileOpening = OverlayBackHandler { if (nav.currentBackStackEntry?.id == from) opening?.cancel() else goBack() }.apply { isBackEnabled = false }
    private fun gestureRuns() = backs?.transitionState?.value is NavigationEventTransitionState.InProgress

    /**
     * Opens [route] with its content: [read] takes some milliseconds from the phone, so the page is complete
     * in its first frame. Before the library is stored, and if it takes longer than that, it opens at once
     * and loads by itself. If something else opened in that moment (a tab), it doesn't open any more.
     */
    private fun open(route: String, name: String, tables: Array<String>, there: () -> Unit = {}, read: suspend AppLibrary.() -> Any) {
        opening?.cancel()
        val lib = (app.library.value as? AppLibrary)?.takeIf { it.isStored }
        val stamp = lib?.stamp(*tables)
        val content = lib?.let { l -> app.appScope.async(Dispatchers.Default) { runCatching { l.read() }.getOrNull() } }
        val here = nav.currentBackStackEntry?.id
        from = here
        if (!gestureRuns()) backWhileOpening.isBackEnabled = true
        fun go() { nav.navigate(route); there() }
        if (content == null) go()
        opening = scope.launch {
            try {
                if (content != null) {
                    withTimeoutOrNull(OPEN_MS) { content.await() }?.let { opened.put(Opened.Page(name, stamp!!, it)) }
                    if (nav.currentBackStackEntry?.id == here) go()
                }
                repeat(LISTENS_AFTER) { withFrameNanos {} }
            } finally {
                if (gestureRuns()) withContext(NonCancellable) { backs?.transitionState?.first { it !is NavigationEventTransitionState.InProgress } }
                if (opening === coroutineContext[Job]) backWhileOpening.isBackEnabled = false
            }
        }
    }

    private suspend fun songsOf(albums: List<Album>): List<Song> {
        val lib = app.library.value ?: return emptyList()
        // From the phone in one go; asked for one by one only before the library is stored, and for phone music.
        val wanted = albums.filter { it.song.isEmpty() && !AppLibrary.isPhones(it.id) }
        val stored = (lib as? AppLibrary)?.let { l -> l.songIdsOfAlbums(wanted)?.let { l.songsWithIds(it) } }?.groupBy { it.albumId }.orEmpty()
        return coroutineScope {
            albums.map { a -> async { a.song.ifEmpty { stored[a.id] ?: runCatching { lib.album(a.id).song }.getOrDefault(emptyList()) } } }.awaitAll().flatten()
        }
    }

    override fun openAlbum(id: String) { closePlayer(); open("album/${URLEncoder.encode(id, "UTF-8")}", "album:$id", Shows.album, { nav.currentBackStackEntry?.let { travel?.opened(id, it.id) } }) { album(id) } }
    override fun openArtist(id: String) { closePlayer(); open("artist/${URLEncoder.encode(id, "UTF-8")}", "artist:$id", Shows.artist) { artistPage(id) } }
    override fun openPlaylist(id: String) = open("playlist/${URLEncoder.encode(id, "UTF-8")}", "playlist:$id", Shows.playlist) { playlistPage(id) }
    override fun openGenre(name: String) = open("genre/${URLEncoder.encode(name, "UTF-8")}", "genre:$name", Shows.genre) { genrePage(name) }
    override fun openDecade(start: Int) = open("decade/$start", "decade:$start", Shows.decade) { albumsByYear(start, start + 9) }
    // The albums are in the page's address: it has the same ones after the app was started again.
    override fun openRediscover(ids: List<String>) =
        open("rediscover/${URLEncoder.encode(ids.joinToString("\n"), "UTF-8")}", com.tonihk00.clearplay.ui.library.rediscoverName(ids), Shows.albums) { albumsWith(ids) }

    /** What of them plays now; says so when nothing does. */
    private fun playable(songs: List<Song>, index: Int = 0): Pair<List<Song>, Int>? =
        app.playable.value.of(songs, index).takeIf { it.first.isNotEmpty() || songs.isEmpty() } ?: null.also { toast.show(NOT_DOWNLOADED) }

    override fun play(songs: List<Song>, index: Int, shuffle: Boolean, queue: String?) {
        val (those, at) = playable(songs, index) ?: return
        player.play(those, at, shuffle, queue)
    }
    override fun togglePlay() = player.togglePlay()
    override fun playNext(songs: List<Song>) {
        @Suppress("NAME_SHADOWING") val songs = playable(songs)?.first ?: return
        player.playNext(songs)
        toast.show(if (songs.size == 1) "Playing next: ${songs[0].title}" else "${plural(songs.size, "song")} play next")
    }
    override fun addToQueue(songs: List<Song>) {
        @Suppress("NAME_SHADOWING") val songs = playable(songs)?.first ?: return
        player.addToQueue(songs)
        toast.show(if (songs.size == 1) "Added to queue: ${songs[0].title}" else "${plural(songs.size, "song")} added to queue")
    }
    override fun shuffleLibrary() {
        if (!app.playable.value.some) return toast.show(NOT_DOWNLOADED)
        player.shuffleLibrary()
        toast.show("Shuffling your library")
    }
    /** The radio still waiting for its songs: a newer Start radio replaces it (the last tap wins). */
    private var radioJob: kotlinx.coroutines.Job? = null

    override fun startRadio(seed: com.tonihk00.clearplay.player.Radio.Seed) {
        val source = app.similarSource() ?: return
        radioJob?.cancel()
        radioJob = scope.launch {
            // Like the desktop: the radio turns on Keep playing similar music, then plays (Radio.start,
            // shared with Android Auto's Start radio rows).
            val started = com.tonihk00.clearplay.player.Radio.start(
                source, seed,
                similarOn = { app.settings.update { it.copy(similarMusic = true) } },
            ) { songs, title -> player.play(songs, 0, queue = title) }
            if (!started) toast.show(com.tonihk00.clearplay.player.Radio.nothingFound(seed))
        }
    }
    override fun songMenu(song: Song) = openMenu(song)
    override fun toggleLike(song: Song) {
        if (client == null) return toast.show("Likes need your server")
        app.toggleLike(song)
    }
    override fun rate(song: Song, stars: Int) {
        if (client == null) return toast.show("Ratings need your server")
        app.rate(song, stars)
    }
    override fun download(songs: List<Song>) {
        val c = client
        if (c == null || !app.connection.online.value) return toast.show("Downloading needs your server")
        val st = app.settings.state.value
        app.downloads.download(c, songs, st.downloadBitrate, st.format.param)
        toast.show(if (st.downloadWifiOnly && !isUnmetered(context)) "Will download on Wi-Fi" else "Downloading ${plural(songs.size, "song")}")
    }
    override fun removeDownload(songs: List<Song>) {
        app.downloads.remove(songs.map { it.id })
        toast.show("Removed ${plural(songs.size, "download")}")
    }
    /** The last tap's sheet opens, not also the one before it. */
    private var asking: Job? = null

    override fun addToPlaylist(songs: List<Song>) {
        val lib = playlistsHere() ?: return
        // What is only on this phone can't be in a playlist on the server.
        val those = songs.filter { !it.isLocal }
        if (those.isEmpty()) return ask(null).also { toast.show("Only songs on your server can be added") }
        asking?.cancel()
        asking = scope.launch {
            // From the phone: the sheet has its lists in its first frame.
            attempt { lib.playlistsToFill() }.fold({ ask(PlaylistAsk.Add(those, it)) }, { ask(null); toast.show("Couldn't load your playlists") })
        }
    }
    override fun newPlaylist() {
        if (playlistsHere() != null) ask(PlaylistAsk.New(emptyList()))
    }
    override fun queueAsPlaylist(queue: List<Song>) {
        if (playlistsHere() == null) return
        val those = queue.filter { !it.isLocal }
        if (those.isEmpty()) return toast.show("Only songs on your server can be added")
        ask(PlaylistAsk.New(those, leftOut = queue.size - those.size))
    }
    /** The library, if playlists can be changed now; says so if not. */
    private fun playlistsHere(): AppLibrary? =
        (app.library.value as? AppLibrary)?.takeIf { client != null && app.connection.online.value } ?: null.also { ask(null); toast.show(PlaylistEditor.OFFLINE) }

    override fun albums(albums: List<Album>, action: AlbumBulk) {
        if (action == AlbumBulk.AddToPlaylist && playlistsHere() == null) return
        scope.launch {
            val songs = songsOf(albums)
            if (songs.isEmpty()) return@launch toast.show(if (action == AlbumBulk.AddToPlaylist) "Nothing to add" else "Nothing to play")
            when (action) {
                AlbumBulk.Play -> play(songs)
                AlbumBulk.Shuffle -> play(songs, shuffle = true)
                AlbumBulk.PlayNext -> playNext(songs)
                AlbumBulk.AddToQueue -> addToQueue(songs)
                AlbumBulk.AddToPlaylist -> addToPlaylist(songs)
                AlbumBulk.Download -> download(songs)
                AlbumBulk.RemoveDownload -> removeDownload(songs.filter { app.downloads.states.value[it.id] != null })
            }
        }
    }
}

/** A page waits this long for its content at most before it opens without it. */
private const val OPEN_MS = 100L

/** So many frames after it was opened a page takes Back itself (NavHost, BackDuringTransition). */
private const val LISTENS_AFTER = 3

/** What the app is asked for from outside its own screens: launcher shortcuts, the widget, messages from the player service. */
@Composable
internal fun OutsideRequests(app: ClearPlayApp, player: PlayerConnection, actions: UiActions, toast: ToastState, openDownloads: () -> Unit, openPlayer: () -> Unit) {
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    // Launcher shortcuts (also the one that started the app: replayed once to this collector).
    val shortcutActions = remember(player) {
        com.tonihk00.clearplay.ShortcutActions(
            signedIn = { true },
            whenConnected = { block -> player.whenConnected { block() } },
            shuffleLibrary = { actions.shuffleLibrary() },
            resume = { scope.launch { if (!player.resumeSoon()) toast.show("Nothing to resume") }; true },
            openDownloads = openDownloads,
        )
    }
    // "Couldn't play …" and other playback messages from the player service.
    LaunchedEffect(toast) { app.playbackMessages.collect { toast.show(it) } }
    // The home-screen widget's cover or title: the full player, once the player knows its song.
    LaunchedEffect(Unit) {
        app.openPlayerRequests.collect {
            app.openPlayerRequests.resetReplayCache()
            // With the app killed nothing is loaded yet: the saved queue, paused (as Resume does).
            kotlinx.coroutines.withTimeoutOrNull(5_000) {
                while (player.state.value.current == null) {
                    player.resumeSoon(play = false)
                    if (player.state.value.current == null) kotlinx.coroutines.delay(300)
                }
            }?.let { openPlayer() }
        }
    }
    LaunchedEffect(shortcutActions) {
        app.shortcutRequests.collect { action ->
            app.shortcutRequests.resetReplayCache()
            shortcutActions.handle(action)
        }
    }
}

internal class PlayerControlsImpl(private val p: PlayerConnection) : PlayerControls {
    override fun togglePlay() = p.togglePlay()
    override fun next() = p.next()
    override fun previous() = p.previous()
    override fun seekTo(ms: Long) = p.seekTo(ms)
    override fun toggleShuffle() = p.toggleShuffle()
    override fun cycleRepeat() = p.cycleRepeat()
    override fun skipTo(index: Int) = p.skipTo(index)
    override fun removeAt(index: Int, id: String?) = p.removeAt(index, id)
    override val removed get() = p.removed
    override fun undoRemove(which: PlayerConnection.Removed) = p.undoRemove(which)
    override fun dismissUndo() = p.dismissUndo()
    override fun move(from: Int, to: Int) = p.move(from, to)
    override fun clearQueue() = p.clearQueue()
    override fun position(): Long = p.positionMs
    override val timing get() = p.timing
    override fun setSleep(minutes: Int?, endOfSong: Boolean) = p.setSleepTimer(minutes, endOfSong)
}

/** The queue menu's server actions (Continue on other devices), with a toast for the result. */
internal class QueueServerControls(
    private val base: PlayerControls,
    private val scope: kotlinx.coroutines.CoroutineScope,
    private val toast: (String) -> Unit,
    override val hasServer: Boolean,
) : PlayerControls by base {
    private val handoff get() = ClearPlayApp.instance.handoff
    override fun loadQueueFromServer() {
        scope.launch { toast(if (handoff.loadFromServer()) "Queue loaded from your server" else "No saved queue on your server") }
    }
    override fun saveQueueToServer() {
        scope.launch { toast(if (handoff.saveToServer()) "Queue saved to your server" else "Couldn't save the queue") }
    }
}

private fun plural(n: Int, one: String) = "$n $one${if (n == 1) "" else "s"}"

private fun isUnmetered(context: android.content.Context): Boolean {
    val cm = context.getSystemService(android.net.ConnectivityManager::class.java) ?: return true
    return cm.getNetworkCapabilities(cm.activeNetwork)?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ?: false
}
