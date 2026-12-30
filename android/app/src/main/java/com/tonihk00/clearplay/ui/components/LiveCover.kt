package com.tonihk00.clearplay.ui.components

import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import com.tonihk00.clearplay.data.LiveCoverSettings
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.live.LiveCoverRules
import com.tonihk00.clearplay.live.LiveCovers
import com.tonihk00.clearplay.live.LiveMode
import com.tonihk00.clearplay.live.LivePlace
import com.tonihk00.clearplay.live.LiveCoverView
import com.tonihk00.clearplay.live.LiveVideo
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.takeWhile

/** Settings → Live covers, as the app has them (AppRoot). Off by default: previews and tests play nothing. */
val LocalLiveSettings = compositionLocalOf { LiveCoverSettings.Off }

/** The live-cover engine (the app's, created on first use; tests provide their own). */
val LocalLiveCovers = staticCompositionLocalOf<(() -> LiveCovers)?> { null }

/** What covers the places (AppRoot): the full player or a sheet over the page; the mini player hidden. */
@Stable
class LiveScene {
    /** The full player, a sheet or a dialog is over the page (album page, Albums grid). */
    var pageCovered by mutableStateOf(false)
    /** The mini player is on screen (not under the full player, the keyboard isn't up). */
    var barShown by mutableStateOf(true)
    /** The mini player is being drawn: also while the full player opens, closes or is pulled down. */
    var barDrawn by mutableStateOf(true)
}

val LocalLiveScene = staticCompositionLocalOf { LiveScene() }

fun LiveCoverSettings.on(place: LivePlace) = when (place) {
    LivePlace.AlbumPage -> albumPage
    LivePlace.NowPlayingBar -> nowPlayingBar
    LivePlace.FullPlayer -> fullPlayer
    LivePlace.AlbumsGrid -> albumsGrid
}

/** Settings' one-line summary: "Album page, now playing bar, full player", or "Off". */
fun LiveCoverSettings.summary(): String {
    val on = listOfNotNull(
        "album page".takeIf { albumPage },
        "now playing bar".takeIf { nowPlayingBar },
        "full player".takeIf { fullPlayer },
        "Albums grid".takeIf { albumsGrid },
    )
    if (on.isEmpty()) return "Off"
    return on.joinToString(", ").replaceFirstChar { it.uppercase() }
}

/**
 * A place switched off lets go of its player at once (not after the 2 s a place keeps it when it
 * is left); with all four off the engine itself goes (no player, no listener left in the process).
 */
@Composable
fun LiveCoverSwitches(settings: LiveCoverSettings, engine: () -> LiveCovers?, close: () -> Unit) {
    LaunchedEffect(settings) {
        if (!settings.anyOn) close() else engine()?.settingsChanged { place -> settings.on(place) }
    }
}

@Composable
private fun liveEngine(): LiveCovers {
    val provided = LocalLiveCovers.current
    return remember(provided) { provided?.invoke() ?: com.tonihk00.clearplay.ClearPlayApp.instance.liveCovers() }
}

/**
 * A place's live cover, drawn over its still cover (inside Cover's clip). With the place switched
 * off, or nothing to look up, this is nothing at all: no lookup, no player, no listener.
 */
@Composable
fun BoxScope.LiveCoverLayer(place: LivePlace, query: LiveCoverRules.Query?, mode: LiveMode) {
    val settings = LocalLiveSettings.current
    if (!settings.on(place) || query == null) return
    LiveCoverOn(place, query, mode, settings.mobileData)
}

@Composable
private fun BoxScope.LiveCoverOn(place: LivePlace, query: LiveCoverRules.Query, mode: LiveMode, mobileData: Boolean) {
    val engine = liveEngine()
    LaunchedEffect(engine, mobileData) { if (engine.mobileData != mobileData) engine.mobileData = mobileData }
    val allowed by engine.allowed.collectAsState()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val lifeState by lifecycle.currentStateFlow.collectAsState()
    val started = lifeState.isAtLeast(Lifecycle.State.STARTED)
    // App in the background, screen off, battery saver, a metered network: off at once.
    val hardOff = !allowed || !started
    val effective = if (hardOff) LiveMode.Off else mode

    // After Settings → Clear, every place asks again (so places showing one album agree).
    val cleared by engine.cleared.collectAsState()
    var url by remember(query.key, cleared) { mutableStateOf(engine.known(query)) }
    var failed by remember(url) { mutableStateOf(false) }
    // Looked up only when the place would play (not while the grid scrolls, not covered).
    LaunchedEffect(query.key, effective == LiveMode.Play, cleared) {
        if (effective == LiveMode.Play && url == null && !engine.knownMissing(query)) url = engine.find(query)
    }

    var video by remember { mutableStateOf<LiveVideo?>(null) }
    var size by remember { mutableStateOf(VideoSize.UNKNOWN) }
    // The grid lets a tile go at once; the other places keep their player ~2 s after leaving.
    val park = place != LivePlace.AlbumsGrid
    val target = url.takeIf { !failed }
    LaunchedEffect(target, effective) {
        val current = video
        if (target == null || effective == LiveMode.Off) {
            if (current != null) {
                video = null
                engine.release(current, park = park && !hardOff)
            }
            return@LaunchedEffect
        }
        val v = if (current != null && current.url == target) current else {
            current?.let { engine.release(it, park = false) }
            engine.acquire(place, target).also { video = it }
        }
        // The stream's player runs while any place showing it plays (one player per stream).
        engine.setPlaying(v, effective == LiveMode.Play)
    }
    val latest by rememberUpdatedState(video)
    DisposableEffect(engine) {
        onDispose { latest?.let { engine.release(it, park = park && engine.allowed.value) } }
    }
    val v = video ?: return
    DisposableEffect(v) {
        val l = object : Player.Listener {
            override fun onVideoSizeChanged(videoSize: VideoSize) { size = videoSize }
            // Any error: the still cover, no message.
            override fun onPlayerError(error: PlaybackException) { failed = true }
        }
        v.player.addListener(l)
        size = v.player.videoSize
        onDispose { v.player.removeListener(l) }
    }
    // Every place showing this stream shows the same frame: one draws it, the others copy it.
    AndroidView(
        factory = { ctx -> LiveCoverView(ctx) },
        modifier = Modifier.matchParentSize(),
        update = { view ->
            view.videoSize = size
            engine.attach(v, view)
        },
        onRelease = { view -> engine.detach(view) },
    )
}

/**
 * The Albums grid's live tiles: of the tiles inside the visible part of the grid (not under the
 * now playing bar and tab bar), at most Settings' number, nearest the centre first. While the grid
 * scrolls nothing new is looked up or started and playing tiles hold their frame; ~300 ms after it
 * stops they start. A tile that leaves the visible part lets go of its player at once.
 */
@Stable
class GridLive {
    var playing by mutableStateOf<Set<String>>(emptySet())
    var scrolling by mutableStateOf(false)

    fun modeOf(albumId: String): LiveMode = when {
        albumId !in playing -> LiveMode.Off
        scrolling -> LiveMode.Hold
        else -> LiveMode.Play
    }

    companion object {
        const val SETTLE_MS = 300L
    }
}

val LocalGridLive = staticCompositionLocalOf<GridLive?> { null }

/** The grid's controller, or null with the Albums grid switch off (nothing at all then). */
@Composable
fun rememberGridLive(grid: LazyGridState, albums: () -> List<Album>): GridLive? {
    val settings = LocalLiveSettings.current
    if (!settings.albumsGrid) return null
    val engine = liveEngine()
    val live = remember { GridLive() }
    val scene = LocalLiveScene.current
    val count = settings.gridCount
    val latestAlbums by rememberUpdatedState(albums)
    val allowed by engine.allowed.collectAsState()
    LaunchedEffect(grid, count, allowed) {
        // A lower number lets go of the extra tiles at once (those farthest from the centre).
        if (live.playing.size > count) {
            val (tiles, bottom) = tilesOf(grid)
            val keep = live.playing
            live.playing = LiveCoverRules.gridChoice(tiles, 0, bottom, grid.layoutInfo.viewportSize.width / 2, count, hasStream = { it in keep }).toSet()
        }
        snapshotFlow { grid.isScrollInProgress to scene.pageCovered }.distinctUntilChanged().collectLatest { (scrolling, covered) ->
            live.scrolling = scrolling
            if (covered || !allowed) {
                live.playing = emptySet()
                return@collectLatest
            }
            if (scrolling) {
                // Keep only what is still visible; start nothing.
                if (live.playing.isNotEmpty()) snapshotFlow { visibleIds(grid) }.takeWhile { vis ->
                    live.playing = live.playing.filterTo(HashSet()) { it in vis }
                    live.playing.isNotEmpty()
                }.collect {}
                return@collectLatest
            }
            delay(GridLive.SETTLE_MS)
            engine.loaded() // the streams found earlier count from the first choice on
            snapshotFlow { tilesOf(grid) }.distinctUntilChanged().collectLatest { (tiles, bottom) ->
                val byId = albumsOnScreen(grid, latestAlbums())
                val centre = grid.layoutInfo.viewportSize.width / 2
                fun choose() = LiveCoverRules.gridChoice(
                    tiles, 0, bottom, centre, count,
                    hasStream = { id -> byId[id]?.let(LiveCoverRules::forAlbum)?.let(engine::known) != null },
                ).toSet()
                // What is known already plays at once (and what left is dropped); then the visible
                // tiles are looked up, nearest the centre first, until the number is reached.
                live.playing = choose()
                for (id in LiveCoverRules.gridChoice(tiles, 0, bottom, centre, count = Int.MAX_VALUE)) {
                    if (live.playing.size >= count) break
                    val q = byId[id]?.let(LiveCoverRules::forAlbum) ?: continue
                    if (engine.known(q) != null || engine.knownMissing(q)) continue
                    engine.find(q)
                    live.playing = choose()
                }
            }
        }
    }
    return live
}

/** The albums of the tiles on screen, by id. The grid's places are the list's; a tile of a list that just changed is looked for. */
internal fun albumsOnScreen(grid: LazyGridState, albums: List<Album>): Map<String, Album> {
    val by = HashMap<String, Album>()
    for (tile in grid.layoutInfo.visibleItemsInfo) {
        val id = tile.key as? String ?: continue
        (albums.getOrNull(tile.index)?.takeIf { it.id == id } ?: albums.firstOrNull { it.id == id })?.let { by[id] = it }
    }
    return by
}

private fun visibleIds(grid: LazyGridState): Set<String> {
    val (tiles, bottom) = tilesOf(grid)
    return LiveCoverRules.visibleTiles(tiles, 0, bottom).mapTo(HashSet()) { it.id }
}

/** The grid's album tiles in viewport pixels, and the bottom of the part nothing covers. */
private fun tilesOf(grid: LazyGridState): Pair<List<LiveCoverRules.Tile>, Int> {
    val info = grid.layoutInfo
    val bottom = info.viewportEndOffset - info.afterContentPadding
    val tiles = info.visibleItemsInfo.mapNotNull { item ->
        val id = item.key as? String ?: return@mapNotNull null
        LiveCoverRules.Tile(id, item.offset.y, item.offset.y + item.size.height, item.offset.x + item.size.width / 2)
    }
    return tiles to bottom
}
