package com.tonihk00.clearplay.ui.shell

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.navigation.NavHostController
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.AlbumBulk
import com.tonihk00.clearplay.ui.UiActions
import com.tonihk00.clearplay.ui.components.ToastState
import com.tonihk00.clearplay.ui.player.PlayerControls
import java.net.URLEncoder
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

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
) : UiActions {
    private suspend fun songsOf(albums: List<Album>): List<Song> {
        val lib = app.library.value ?: return emptyList()
        return coroutineScope {
            albums.map { a -> async { a.song.ifEmpty { runCatching { lib.album(a.id).song }.getOrDefault(emptyList()) } } }.awaitAll().flatten()
        }
    }

    override fun openAlbum(id: String) { closePlayer(); nav.navigate("album/${URLEncoder.encode(id, "UTF-8")}") }
    override fun openArtist(id: String) { closePlayer(); nav.navigate("artist/${URLEncoder.encode(id, "UTF-8")}") }
    override fun openPlaylist(id: String) = nav.navigate("playlist/${URLEncoder.encode(id, "UTF-8")}")
    override fun openGenre(name: String) = nav.navigate("genre/${URLEncoder.encode(name, "UTF-8")}")
    override fun openDecade(start: Int) = nav.navigate("decade/$start")
    override fun play(songs: List<Song>, index: Int, shuffle: Boolean, queue: String?) = player.play(songs, index, shuffle, queue)
    override fun togglePlay() = player.togglePlay()
    override fun playNext(songs: List<Song>) {
        player.playNext(songs)
        toast.show(if (songs.size == 1) "Playing next: ${songs[0].title}" else "${plural(songs.size, "song")} play next")
    }
    override fun addToQueue(songs: List<Song>) {
        player.addToQueue(songs)
        toast.show(if (songs.size == 1) "Added to queue: ${songs[0].title}" else "${plural(songs.size, "song")} added to queue")
    }
    override fun shuffleLibrary() {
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
    override fun albums(albums: List<Album>, action: AlbumBulk) {
        scope.launch {
            val songs = songsOf(albums)
            if (songs.isEmpty()) return@launch toast.show("Nothing to play")
            when (action) {
                AlbumBulk.Play -> player.play(songs)
                AlbumBulk.Shuffle -> player.play(songs, shuffle = true)
                AlbumBulk.PlayNext -> playNext(songs)
                AlbumBulk.AddToQueue -> addToQueue(songs)
                AlbumBulk.Download -> download(songs)
                AlbumBulk.RemoveDownload -> removeDownload(songs.filter { app.downloads.states.value[it.id] != null })
            }
        }
    }
}

/** What the app is asked for from outside its own screens: launcher shortcuts, the widget, messages from the player service. */
@Composable
internal fun OutsideRequests(app: ClearPlayApp, player: PlayerConnection, actions: UiActions, toast: ToastState, openDownloads: () -> Unit, openPlayer: () -> Unit) {
    // Launcher shortcuts (also the one that started the app: replayed once to this collector).
    val shortcutActions = remember(player) {
        com.tonihk00.clearplay.ShortcutActions(
            signedIn = { true },
            whenConnected = { block -> player.whenConnected { block() } },
            shuffleLibrary = { actions.shuffleLibrary() },
            resume = { player.resume() },
            openDownloads = openDownloads,
            onNothingToResume = { toast.show("Nothing to resume") },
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
                    player.resume(play = false)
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
