package com.tonihk00.clearplay.ui.shell

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.BackMotion
import com.tonihk00.clearplay.ui.player.FullPlayer
import com.tonihk00.clearplay.ui.player.LyricsTools
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.hazeSource

/** The full player over the app, and the cover that travels between it and the mini player. */
@Composable
internal fun PlayerLayer(
    state: State<PlayerState>,
    controls: PlayerControls,
    lyrics: CurrentLyrics,
    sleep: PlayerConnection.Sleep?,
    streamCap: Pair<Int, String>?,
    open: Boolean,
    playerVisibility: androidx.compose.animation.core.MutableTransitionState<Boolean>,
    flight: com.tonihk00.clearplay.ui.player.ArtFlight,
    covers: () -> com.tonihk00.clearplay.ui.player.ArtFlight.Covers,
    stills: () -> com.tonihk00.clearplay.ui.player.PanelArt.Pictures,
    pageBackdrop: androidx.compose.ui.graphics.ImageBitmap?,
    hazeState: HazeState,
    wordByWord: Boolean,
    lyricsTools: LyricsTools,
    liveBlur: Boolean,
    sheetShowing: Boolean,
    onReveal: (Boolean) -> Unit,
    onClose: () -> Unit,
) {
    val reduce = LocalReduceMotion.current
    val closeSlide = remember(flight) { flight.closeSpec<androidx.compose.ui.unit.IntOffset>(BackMotion.MS, BackMotion.Easing) }
    val closeFade = remember(flight) { flight.closeSpec<Float>(250, androidx.compose.animation.core.FastOutSlowInEasing) }
    val closeShown = remember(flight) { flight.closeSpec<Float>(BackMotion.MS, BackMotion.Easing) }
    AnimatedVisibility(
        playerVisibility,
        enter = slideInVertically(tween(if (reduce) 0 else Cp.ScreenMs, easing = Cp.EaseOutSoft)) { it } + fadeIn(tween(if (reduce) 0 else 200)),
        // Closing (its button, Back, the back gesture once the finger lifts): BackMotion.
        exit = if (reduce) slideOutVertically(BackMotion.spec(true)) { it } + fadeOut(tween(0))
        else slideOutVertically(closeSlide) { it } + fadeOut(closeFade),
    ) {
        // The same timing as the slide above, so the travelling cover and the player move as one.
        val shown = transition.animateFloat(
            { if (targetState == androidx.compose.animation.EnterExitState.Visible) tween(if (reduce) 0 else Cp.ScreenMs, easing = Cp.EaseOutSoft) else if (reduce) tween(0) else closeShown },
            label = "player shown",
        ) { if (it == androidx.compose.animation.EnterExitState.Visible) 1f else 0f }
        androidx.compose.runtime.DisposableEffect(flight, shown) {
            flight.shown = shown
            onDispose { flight.end(); flight.shown = null; flight.sheet = null; flight.pull = { 0f } }
        }
        Box(Modifier.hazeSource(hazeState, zIndex = 2f).then(if (sheetShowing) Modifier.clearAndSetSemantics {} else Modifier)) {
            FullPlayer(state.value, controls, lyrics.state, wordByWord = wordByWord, lyricsTools = lyricsTools, onClose = { flight.closing(covers); flight.closed(); onClose() },
                // The page's blurred cover: the same song, so nothing is loaded and blurred twice.
                backdrop = { com.tonihk00.clearplay.ui.components.BackdropLayer(pageBackdrop, dim = 0.05f, kept = true) }, sleep = sleep, streamCap = streamCap, onReveal = onReveal, liveBlur = liveBlur, open = open, onPull = { if (open) flight.closing(covers) }, stills = stills)
        }
    }
    com.tonihk00.clearplay.ui.player.ArtFlightOverlay(flight, covers)
}

/** A live cover is known for [song] and shows in the mini or the full player: that one is not copied. */
internal fun liveCoverOf(app: ClearPlayApp, on: com.tonihk00.clearplay.data.LiveCoverSettings, song: com.tonihk00.clearplay.data.api.Song): Boolean {
    if (!on.nowPlayingBar && !on.fullPlayer) return false
    val q = com.tonihk00.clearplay.live.LiveCoverRules.forSong(song) ?: return false
    return app.liveCoversOrNull()?.known(q) != null
}

/** The names of [coverArt]'s sizes in the memory cache, biggest first. */
internal fun coverMemoryKeys(context: android.content.Context, client: SubsonicClient?, coverArt: String?): List<coil3.memory.MemoryCache.Key?> =
    listOf(600, 300, 150).map { px ->
        coverArt?.let { com.tonihk00.clearplay.ui.components.coverRequest(context, client, it, px) }?.memoryCacheKey?.let { coil3.memory.MemoryCache.Key(it) }
    }

/** The covers under [keys] that are decoded already. Never loads anything. */
internal fun coversInMemory(context: android.content.Context, song: String?, keys: List<coil3.memory.MemoryCache.Key?>): com.tonihk00.clearplay.ui.player.ArtFlight.Covers {
    val cache = coil3.SingletonImageLoader.get(context).memoryCache
    val found = keys.map { key -> (key?.let { cache?.get(it) }?.image as? coil3.BitmapImage)?.bitmap }
    return com.tonihk00.clearplay.ui.player.ArtFlight.Covers(song, found.filterNotNull(), best = found.first() != null)
}
