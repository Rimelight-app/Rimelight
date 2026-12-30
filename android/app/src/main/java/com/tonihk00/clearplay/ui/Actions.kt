package com.tonihk00.clearplay.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.data.DownloadState
import com.tonihk00.clearplay.data.library.EditQueue
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.theme.Cp
import kotlinx.coroutines.ensureActive

/** Everything a screen can ask the app to do. Screenshot tests pass [NoActions]. */
interface UiActions {
    fun openAlbum(id: String) {}
    fun openArtist(id: String) {}
    fun openPlaylist(id: String) {}
    fun openGenre(name: String) {}
    /** The page with these albums ([com.tonihk00.clearplay.data.library.Rediscover]). */
    fun openRediscover(ids: List<String>) {}
    /** [queue]: the list's name for Android Auto's queue title (a playlist, Favourite songs). */
    fun play(songs: List<Song>, index: Int = 0, shuffle: Boolean = false, queue: String? = null) {}
    /** Pause, or resume what is loaded. */
    fun togglePlay() {}
    fun playNext(songs: List<Song>) {}
    fun addToQueue(songs: List<Song>) {}
    fun shuffleLibrary() {}
    fun songMenu(song: Song) {}
    fun toggleLike(song: Song) {}
    fun rate(song: Song, stars: Int) {}
    fun download(songs: List<Song>) {}
    fun removeDownload(songs: List<Song>) {}
    /** Asks for the playlist, then adds them to it. */
    fun addToPlaylist(songs: List<Song>) {}
    /** Asks for a name, then makes an empty playlist. */
    fun newPlaylist() {}
    /** Asks for a name, then makes a playlist of what is in the queue. */
    fun queueAsPlaylist(queue: List<Song>) {}
    fun openDownloads() {}
    fun openStats() {}
    /** Albums from a decade, e.g. 1990 for the 1990s. */
    fun openDecade(start: Int) {}
    /** Play, queue or download several albums at once (multi-select). */
    fun albums(albums: List<Album>, action: AlbumBulk) {}
    /** Start radio from a song, album or artist (replaces the queue; see [com.tonihk00.clearplay.player.Radio]). */
    fun startRadio(seed: com.tonihk00.clearplay.player.Radio.Seed) {}
}

/** Start radio is offered: the server answers and this is server music (not "music on this phone"). */
@Composable
fun radioAvailable(song: Song? = null): Boolean =
    com.tonihk00.clearplay.player.Radio.available(LocalOnline.current, LocalLibrary.current?.hasServer == true, song)

enum class AlbumBulk { Play, Shuffle, PlayNext, AddToQueue, AddToPlaylist, Download, RemoveDownload }

/** False while the server can't be reached (the library then shows downloads). */
val LocalOnline = compositionLocalOf { true }

/** Offline because the server no longer takes the login: logging in again helps, waiting doesn't. */
val LocalLoginRefused = compositionLocalOf { false }

object NoActions : UiActions

val LocalActions = staticCompositionLocalOf<UiActions> { NoActions }
val LocalEdits = staticCompositionLocalOf { EditQueue(null) }

/**
 * Download state per song id (empty in previews and tests). It changes every second while something downloads:
 * read one song's with [downloadOf], or what a list needs through derivedStateOf, never the map itself.
 */
val LocalDownloadStates = staticCompositionLocalOf<State<Map<String, DownloadState>>> { androidx.compose.runtime.mutableStateOf(emptyMap()) }

/** [songId]'s download. Only what calls this is drawn again when that one moves on. */
@Composable
fun downloadOf(songId: String): DownloadState? {
    val all = LocalDownloadStates.current
    return remember(all, songId) { androidx.compose.runtime.derivedStateOf { all.value[songId] } }.value
}

/** Completed downloads, newest first. */
val LocalDownloadedSongs = compositionLocalOf<List<Song>> { emptyList() }

/** Downloads on their way or failed; [PendingWork.retry] null: nothing can be asked for now (offline). */
class PendingWork(val downloads: com.tonihk00.clearplay.data.PendingDownloads, val retry: (() -> Unit)?)

val LocalPendingDownloads = compositionLocalOf { PendingWork(com.tonihk00.clearplay.data.PendingDownloads(), null) }

/** What is playing, for screens that react to it (the album's Play/Pause pill). */
data class NowPlaying(val albumId: String? = null, val playing: Boolean = false)

val LocalNowPlaying = compositionLocalOf { NowPlaying() }

/** Settings → Playback → Playback source (tests: downloads, the behaviour before it existed). */
val LocalPlaybackSource = compositionLocalOf { com.tonihk00.clearplay.data.PlaybackSource.Downloads }

/** Background strength from Settings → Appearance. */
val LocalBackdropMode = compositionLocalOf { Backdrop.Balanced }

/** The song with the likes and ratings made here ([EditQueue]). */
@Composable
fun Song.edited(): Song {
    val edits = LocalEdits.current
    val map by edits.shown.collectAsState()
    return edits.apply(this, map)
}

/**
 * runCatching for requests. Leaving the screen cancels them: that is thrown on, not handled as an
 * error. A timeout inside [block] is a CancellationException too, but the screen is still there then:
 * that one is a failure.
 */
internal suspend inline fun <T> attempt(block: () -> T): Result<T> = try {
    Result.success(block())
} catch (e: kotlinx.coroutines.CancellationException) {
    kotlin.coroutines.coroutineContext.ensureActive()
    Result.failure(e)
} catch (e: Throwable) {
    Result.failure(e)
}

sealed interface Load<out T> {
    /** Looking on the phone's disk first (a few milliseconds): nothing is shown yet, no spinner either. */
    data object Reading : Load<Nothing>
    data object Loading : Load<Nothing>
    data class Done<T>(val value: T) : Load<T>
    /** [retry] loads the page again ([PageError.Server]); null where trying again can't help. */
    data class Failed(val message: String, val kind: PageError = PageError.Server, val retry: (() -> Unit)? = null) : Load<Nothing>
}

/** How a failed page load looks to the user (like the desktop's classifyPageError). */
enum class PageError { NotFound, Server, Auth }

/**
 * "Not found" only for Subsonic error 70; 40 / 41 / 44 mean the login is no longer accepted;
 * everything else (an HTTP error, a timeout, an answer that isn't JSON) is a server error that a
 * Retry may fix.
 */
fun classifyPageError(e: Throwable): PageError = when {
    e is com.tonihk00.clearplay.data.api.SubsonicException && e.code == 70 -> PageError.NotFound
    e is com.tonihk00.clearplay.data.api.SubsonicException && e.code in setOf(40, 41, 44) -> PageError.Auth
    else -> PageError.Server
}

/** What a page says after [e]; offline (downloads and phone music) it loads again by itself once the server answers, so no Retry. */
fun failedLoad(e: Throwable, library: MusicLibrary, retry: () -> Unit): Load.Failed {
    if (!library.serverAnswers) return Load.Failed(com.tonihk00.clearplay.ui.login.friendlyError(e), PageError.NotFound)
    return when (val kind = classifyPageError(e)) {
        PageError.NotFound -> Load.Failed(e.message ?: "Not found", kind)
        PageError.Auth -> Load.Failed("Your username or password is no longer accepted.", kind)
        PageError.Server -> Load.Failed("The server didn't answer properly. Check that it's running, then try again.", kind, retry)
    }
}

/** Opens the login screen for the current server ("Log in again" on an auth error); null in previews. */
val LocalLogInAgain = staticCompositionLocalOf<(() -> Unit)?> { null }

/** Where screens read music from: the server, or downloads/phone music when offline. */
val LocalLibrary = compositionLocalOf<MusicLibrary?> { null }

/** Called when a request fails, so the app re-checks the server and can switch to offline. */
val LocalConnectionLost = staticCompositionLocalOf<() -> Unit> { {} }

/** What plays now. Each row and button reads its own part (derivedStateOf), so a lost connection redraws only what changes. */
val LocalPlayable = staticCompositionLocalOf<State<com.tonihk00.clearplay.data.Playable>> { androidx.compose.runtime.mutableStateOf(com.tonihk00.clearplay.data.Playable()) }

/** Phone music next to a server's library: its own group in Downloads and in offline search. */
val LocalPhoneMusic = compositionLocalOf<List<Song>> { emptyList() }

/** Whether [song] plays now. */
@Composable
fun plays(song: Song): Boolean {
    val playable = LocalPlayable.current
    return remember(playable, song.id) { androidx.compose.runtime.derivedStateOf { playable.value.song(song.id) } }.value
}

/** Whether at least one song of the album plays now. */
@Composable
fun albumPlays(id: String): Boolean {
    val playable = LocalPlayable.current
    return remember(playable, id) { androidx.compose.runtime.derivedStateOf { playable.value.album(id) } }.value
}

/** Short confirmation pill ("Added to queue"). */
val LocalToast = staticCompositionLocalOf<(String) -> Unit> { {} }

/**
 * Data a screen loaded, kept for as long as the screen is in the back stack (a ViewModel
 * per navigation entry). Going back shows it at once, so lists keep their scroll position.
 */
class ScreenCache : androidx.lifecycle.ViewModel() {
    val map = HashMap<String, Any?>()
}

@Composable
fun screenCache(): ScreenCache = androidx.lifecycle.viewmodel.compose.viewModel()

@Composable
fun <T> LoadBox(
    state: Load<T>,
    modifier: Modifier = Modifier,
    /** The page's shapes while its first answer is on the way; null = a turning ring. */
    waiting: (@Composable () -> Unit)? = null,
    content: @Composable (T) -> Unit,
) {
    when (state) {
        is Load.Done -> content(state.value)
        Load.Reading -> Unit
        Load.Loading -> if (waiting != null) com.tonihk00.clearplay.ui.components.Waiting(shapes = waiting) else Box(modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(Modifier.size(28.dp), color = Cp.TextSoft, strokeWidth = 2.dp, trackColor = Cp.Muted)
        }
        is Load.Failed -> {
            val logIn = LocalLogInAgain.current
            when (state.kind) {
                PageError.Server -> EmptyState(
                    R.drawable.ic_circle_alert, "Couldn't load this page", state.message, modifier,
                    action = state.retry?.let { "Retry" to it },
                )
                PageError.Auth -> EmptyState(
                    R.drawable.ic_circle_alert, "The server rejected your login", state.message, modifier,
                    action = logIn?.let { "Log in again" to it },
                )
                PageError.NotFound -> EmptyState(R.drawable.ic_circle_alert, "Couldn't load", state.message, modifier)
            }
        }
    }
}

@Composable
fun EmptyState(icon: Int, title: String, subtitle: String? = null, modifier: Modifier = Modifier, action: Pair<String, () -> Unit>? = null) {
    Column(
        modifier.fillMaxSize().padding(40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
    ) {
        CpIcon(icon, size = 32.dp, tint = Cp.TextFaint)
        Text(title, style = MaterialTheme.typography.titleMedium, color = Cp.TextSoft)
        if (subtitle != null) {
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint, textAlign = TextAlign.Center)
        }
        if (action != null) {
            androidx.compose.foundation.layout.Spacer(Modifier.padding(top = 4.dp))
            com.tonihk00.clearplay.ui.components.PrimaryPill(action.first, null, action.second)
        }
    }
}
