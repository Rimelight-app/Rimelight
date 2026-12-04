package com.tonihk00.clearplay.ui.components

import android.graphics.Matrix
import android.view.TextureView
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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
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
import com.tonihk00.clearplay.live.LiveVideo
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged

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

    var url by remember(query.key) { mutableStateOf(engine.known(query)) }
    var failed by remember(url) { mutableStateOf(false) }
    // Looked up only when the place would play (not while the grid scrolls, not covered).
    LaunchedEffect(query.key, effective == LiveMode.Play) {
        if (effective == LiveMode.Play && url == null && !engine.knownMissing(query)) url = engine.find(query)
    }

    var video by remember { mutableStateOf<LiveVideo?>(null) }
    var shown by remember { mutableStateOf(false) }
    var size by remember { mutableStateOf(VideoSize.UNKNOWN) }
    // The grid lets a tile go at once; the other places keep their player ~2 s after leaving.
    val park = place != LivePlace.AlbumsGrid
    val target = url.takeIf { !failed }
    LaunchedEffect(target, effective) {
        val current = video
        if (target == null || effective == LiveMode.Off) {
            if (current != null) {
                video = null
                shown = false
                engine.release(current, park = park && !hardOff)
            }
            return@LaunchedEffect
        }
        val v = if (current != null && current.url == target) current else {
            current?.let { engine.release(it, park = false) }
            shown = false
            engine.acquire(place, target).also { video = it }
        }
        if (effective == LiveMode.Play) v.player.play() else v.player.pause()
    }
    val latest by rememberUpdatedState(video)
    DisposableEffect(engine) {
        onDispose { latest?.let { engine.release(it, park = park && engine.allowed.value) } }
    }
    val v = video ?: return
    DisposableEffect(v) {
        val l = object : Player.Listener {
            override fun onRenderedFirstFrame() { shown = true }
            override fun onVideoSizeChanged(videoSize: VideoSize) { size = videoSize }
            // Any error: the still cover, no message.
            override fun onPlayerError(error: PlaybackException) { failed = true }
        }
        v.player.addListener(l)
        size = v.player.videoSize
        onDispose { v.player.removeListener(l) }
    }
    // In step with every other place showing this stream (only while its video moves).
    val debuggable = LocalContext.current.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0
    // Keyed on the video only: buffering after a seek must not restart this (and seek again).
    if (effective == LiveMode.Play) LaunchedEffect(v) {
        v.steady = false
        while (true) {
            val p = v.player
            if (p.isPlaying && p.playbackState == Player.STATE_READY && p.duration > 0) {
                val lead = engine.leaderPosition(v, p.duration)
                // Debug builds: how far this place's picture is from the one it follows (the emulator checks read it).
                if (lead != null && debuggable) android.util.Log.d("RimelightLiveDrift", "${v.place} drift ${LiveCovers.drift(v.shownPosition(p.duration), lead, p.duration)}")
                LiveCovers.steer(
                    p, v.shownPosition(p.duration), lead ?: engine.expectedPosition(v.url, p.duration), p.duration,
                    starting = !v.steady, byClock = lead == null,
                )
                v.steady = true
            }
            delay(if (v.steady) LiveCovers.STEER_MS else 30)
        }
    }
    AndroidView(
        factory = { ctx ->
            TextureView(ctx).apply {
                isOpaque = false
                addOnLayoutChangeListener { view, _, _, _, _, _, _, _, _ -> centreCrop(view as TextureView) }
            }
        },
        modifier = Modifier.matchParentSize().graphicsLayer { alpha = if (shown) 1f else 0f },
        update = { tv ->
            v.player.setVideoTextureView(tv)
            tv.tag = size
            centreCrop(tv)
        },
        onRelease = { tv -> v.player.clearVideoTextureView(tv) },
    )
}

/** Fills the cover like the still one (ContentScale.Crop) whatever the clip's shape. */
private fun centreCrop(tv: TextureView) {
    val s = tv.tag as? VideoSize ?: return
    val w = tv.width.toFloat()
    val h = tv.height.toFloat()
    if (s.width <= 0 || s.height <= 0 || w <= 0f || h <= 0f) return
    val video = s.width * s.pixelWidthHeightRatio / s.height
    val view = w / h
    val m = Matrix()
    if (video > view) m.setScale(video / view, 1f, w / 2, h / 2) else m.setScale(1f, view / video, w / 2, h / 2)
    tv.setTransform(m)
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
                snapshotFlow { visibleIds(grid) }.collect { vis -> live.playing = live.playing.filterTo(HashSet()) { it in vis } }
                return@collectLatest
            }
            delay(GridLive.SETTLE_MS)
            snapshotFlow { tilesOf(grid) }.distinctUntilChanged().collectLatest { (tiles, bottom) ->
                val byId = latestAlbums().associateBy { it.id }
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
