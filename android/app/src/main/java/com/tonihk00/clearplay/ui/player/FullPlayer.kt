package com.tonihk00.clearplay.ui.player

import com.tonihk00.clearplay.ui.liquid.*
import com.tonihk00.clearplay.ui.components.sideInsets
import com.tonihk00.clearplay.ui.components.LiveCoverLayer
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.clickable
import kotlinx.coroutines.launch
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.clip
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.remember
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.media3.common.Player
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.edited
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.layout.layout
import androidx.compose.runtime.mutableIntStateOf
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.DelayedContent
import com.tonihk00.clearplay.ui.components.ShortMotion
import com.tonihk00.clearplay.ui.components.CoverBackdrop
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.LikeButton
import com.tonihk00.clearplay.ui.components.PlayButton
import com.tonihk00.clearplay.ui.components.StarRating
import com.tonihk00.clearplay.ui.components.glassPanel
import com.tonihk00.clearplay.ui.theme.Cp
import kotlin.math.roundToInt

/** What the player screens can ask the player to do. */
interface PlayerControls {
    fun togglePlay() {}
    fun next() {}
    fun previous() {}
    fun seekTo(ms: Long) {}
    fun toggleShuffle() {}
    fun cycleRepeat() {}
    fun skipTo(index: Int) {}
    /** [id]: the song meant, should the queue have changed since it was drawn. */
    fun removeAt(index: Int, id: String? = null) {}
    /** The song just removed from the queue, while Undo can put it back. */
    val removed: kotlinx.coroutines.flow.StateFlow<com.tonihk00.clearplay.player.PlayerConnection.Removed?>? get() = null
    fun undoRemove(which: com.tonihk00.clearplay.player.PlayerConnection.Removed) {}
    fun dismissUndo() {}
    fun move(from: Int, to: Int) {}
    fun clearQueue() {}
    fun position(): Long = 0
    /** Every seek, start, stop and speed change (null in previews: the playing state decides). */
    val timing: kotlinx.coroutines.flow.StateFlow<com.tonihk00.clearplay.player.PlaybackTiming>? get() = null
    fun setSleep(minutes: Int?, endOfSong: Boolean = false) {}
    /** Signed in to a server: the queue menu offers Load / Save queue (Continue on other devices). */
    val hasServer: Boolean get() = false
    fun loadQueueFromServer() {}
    fun saveQueueToServer() {}
}

sealed interface LyricsState {
    data object Loading : LyricsState
    /** The server says that there are none. */
    data object None : LyricsState
    /** Nobody could say whether there are any. */
    data object Failed : LyricsState
    /**
     * [delayMs]: the listener's correction, later when positive. [revision] and [file]: of an imported file.
     * [stale]: the copy saved with the download, because the server gave no answer this time.
     */
    data class Ready(
        val lyrics: Lyrics, val source: LyricsSource = LyricsSource.Server, val delayMs: Int = 0,
        val revision: String? = null, val file: String? = null, val stale: Boolean = false,
    ) : LyricsState
}

enum class LyricsSource(val label: String) { Server("Server"), Download("Download"), File("Imported file") }

enum class Panel { None, Lyrics, Queue }

@Composable
fun FullPlayer(
    state: PlayerState,
    controls: PlayerControls,
    lyrics: LyricsState,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
    initialPanel: Panel = Panel.None,
    fixedPositionMs: Long? = null,
    backdrop: @Composable () -> Unit = { CoverBackdrop(state.current?.coverArt, dim = 0.05f) },
    sleep: com.tonihk00.clearplay.player.PlayerConnection.Sleep? = null,
    /** Bitrate cap and format in use (to show "→ OPUS 192"), or null. */
    streamCap: Pair<Int, String>? = null,
    /** True while the player is being pulled down, so the page underneath must draw again. */
    onReveal: (Boolean) -> Unit = {},
    /** Live glass blur is on: a held queue row is frosted glass over the cover and the rows (1.6.7 §5). */
    liveBlur: Boolean = false,
    /** False once the player is closing: what only a visible player needs stops. */
    open: Boolean = true,
    /** The player starts being pulled down (finger or back swipe). */
    onPull: () -> Unit = {},
    /** Settings → Playback → Lyrics is Auto: lines with times for their words light up word by word. */
    wordByWord: Boolean = true,
    /** What More on the lyrics page does; null (previews): no such button. */
    lyricsTools: LyricsTools? = null,
    /** The still cover that travels to and from the small header; null (previews): the pages only fade. */
    stills: (() -> PanelArt.Pictures)? = null,
) {
    val raw = state.current ?: return
    val song = raw.edited()
    // A pause changes the button, the seek bar and the lyrics' clock. What is composed around them reads the
    // state in there, so the cover, the header and the queue aren't composed again.
    val now by androidx.compose.runtime.rememberUpdatedState(state)
    val listed = remember(state.queue, state.index, state.current, state.endless) { PlayerState(state.current, queue = state.queue, index = state.index, endless = state.endless) }
    var panel by rememberSaveable { mutableStateOf(initialPanel) }
    var sleepSheet by remember { mutableStateOf(false) }
    var lyricsSheet by rememberSaveable { mutableStateOf(LyricsSheet.None) }
    val scope = rememberCoroutineScope()
    val still = com.tonihk00.clearplay.ui.theme.LocalReduceMotion.current
    val art = remember(scope) { PanelArt(scope) }
    LaunchedEffect(art, raw.id) { art.stop() }
    fun show(p: Panel) {
        if ((p == Panel.None) != (panel == Panel.None) && !still && stills != null) art.go(p == Panel.None, stills())
        panel = p
    }
    fun toggle(p: Panel) = show(if (panel == p) Panel.None else p)
    val pull = rememberPullToDismiss(onClose)
    LaunchedEffect(pull) { androidx.compose.runtime.snapshotFlow { pull.offset > 0f }.collect { if (it) onPull(); onReveal(it) } }
    val flight = LocalArtFlight.current
    if (flight != null) {
        androidx.compose.runtime.SideEffect {
            flight.pull = { pull.offset }
            flight.coverPanel = panel == Panel.None
            flight.panelMoves = { art.flying }
        }
        // Opened again while it was closing after a pull: back up from where it is.
        LaunchedEffect(open) { if (open && pull.offset > 0f) pull.cancelBack() }
    }
    // Predictive back: the player follows the back swipe down, then closes (or springs back).
    val screenPx = with(androidx.compose.ui.platform.LocalDensity.current) { androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp.dp.toPx() }
    androidx.activity.compose.PredictiveBackHandler { progress ->
        try {
            progress.collect { e -> pull.follow(e.progress * screenPx * 0.35f) }
            onClose()
        } catch (e: kotlinx.coroutines.CancellationException) {
            pull.cancelBack()
            throw e
        }
    }
    // Back (key and gesture) from lyrics or the queue returns to the player; Back again closes it.
    // Registered after the player's own handler, so it is asked first while a panel shows.
    androidx.activity.compose.BackHandler(enabled = panel != Panel.None) { show(Panel.None) }

    Box(
        modifier.fillMaxSize()
            .graphicsLayer {
                translationY = pull.offset
                val f = (pull.offset / size.height).coerceIn(0f, 1f)
                shape = RoundedCornerShape((f * 160).coerceAtMost(28f).dp)
                clip = pull.offset > 0f
            }
            .then(if (flight != null) Modifier.onGloballyPositioned { flight.sheet = it } else Modifier)
            .nestedScroll(pull.connection)
            .draggable(pull.draggable, Orientation.Vertical, onDragStopped = { v -> pull.settle(v) }),
    ) {
        val headerHaze = surfaceHaze()
        val queueHaze = dev.chrisbanes.haze.rememberHazeState()
        val queueGlass = remember(queueHaze, liveBlur) { if (liveBlur) QueueGlass(queueHaze) else null }
        // The cover behind a held queue row and Undo (a Haze source only while one of them is there).
        Box(Modifier.fillMaxSize().surfaceSource(headerHaze)) { queueGlass?.Backdrop { backdrop() } ?: backdrop() }
        Column(Modifier.fillMaxSize().sideInsets().systemBarsPadding()) {
            // Grab handle: pull down anywhere outside the lyrics to minimise.
            Box(Modifier.fillMaxWidth().padding(top = 2.dp), contentAlignment = Alignment.Center) {
                Box(Modifier.size(width = 36.dp, height = 4.dp).clip(CircleShape).background(Cp.TextFaint.copy(alpha = 0.5f)))
            }
            // Top bar: close on the left, lyrics/queue toggles in a glass chip on the right.
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButtonCp(R.drawable.ic_chevron_down, "Close", onClose, size = 40.dp, tint = Cp.TextSoft)
                Spacer(Modifier.weight(1f))
                if (LocalLiquidMode.current != LiquidMode.Off) {
                    val active = when {
                        sleepSheet -> 2
                        panel == Panel.Lyrics -> 0
                        panel == Panel.Queue -> 1
                        sleep != null -> 2
                        else -> -1
                    }
                    GlassSegmented(3, active, headerHaze) { i ->
                        when (i) {
                            0 -> IconButtonCp(R.drawable.ic_mic_vocal, "Lyrics", { toggle(Panel.Lyrics) }, size = 48.dp, iconSize = 18.dp)
                            1 -> IconButtonCp(R.drawable.ic_list_music, "Queue", { toggle(Panel.Queue) }, size = 48.dp, iconSize = 18.dp)
                            else -> IconButtonCp(R.drawable.ic_moon, "Sleep timer", { sleepSheet = true }, size = 48.dp, iconSize = 18.dp)
                        }
                    }
                } else Row(Modifier.glassPanel(CircleShape, strong = true).padding(2.dp)) {
                    IconButtonCp(R.drawable.ic_mic_vocal, "Lyrics", { toggle(Panel.Lyrics) }, size = 38.dp, iconSize = 18.dp, active = panel == Panel.Lyrics)
                    IconButtonCp(R.drawable.ic_list_music, "Queue", { toggle(Panel.Queue) }, size = 38.dp, iconSize = 18.dp, active = panel == Panel.Queue)
                    IconButtonCp(R.drawable.ic_moon, "Sleep timer", { sleepSheet = true }, size = 38.dp, iconSize = 18.dp, active = sleep != null)
                }
            }

            val reduce = com.tonihk00.clearplay.ui.theme.LocalReduceMotion.current
            val rtl = androidx.compose.ui.platform.LocalLayoutDirection.current == androidx.compose.ui.unit.LayoutDirection.Rtl
            val shift = with(androidx.compose.ui.platform.LocalDensity.current) { 6.dp.roundToPx() }
            // The panels always have the whole area, so none of them changes size or jumps when
            // another one comes; lyrics and the queue end above the controls, which lie on top.
            val controlsHeight = remember { mutableIntStateOf(0) }
            // Lyrics and the queue come in from their own side. Only what differs slides: not the
            // cover, and not the small header both share (M5).
            val came = remember { arrayOf(panel, panel) }
            if (came[1] != panel) { came[0] = came[1]; came[1] = panel }
            val side = if (panel > came[0] == !rtl) shift else -shift
            val slide = if (reduce) androidx.compose.animation.EnterTransition.None
                else androidx.compose.animation.slideInHorizontally(tween(ShortMotion.RESULT_MS, easing = ShortMotion.Enter)) { side }
            val stay = androidx.compose.animation.ExitTransition.None
            androidx.compose.ui.layout.Layout({
                AnimatedContent(
                    panel,
                    Modifier.fillMaxSize(),
                    transitionSpec = {
                        if (reduce) androidx.compose.animation.EnterTransition.None togetherWith androidx.compose.animation.ExitTransition.None using null
                        else {
                            fadeIn(tween(ShortMotion.RESULT_MS, easing = ShortMotion.Enter)) togetherWith
                                fadeOut(tween(ShortMotion.LEAVE_MS, easing = ShortMotion.Exit)) using null
                        }
                    },
                    label = "panel",
                ) { p ->
                    when (p) {
                        Panel.None -> Box(Modifier.fillMaxSize().leaving(p != panel)) {
                            CoverAndTitle(song, streamCap, coverShown = panel == Panel.None, settled = !transition.isRunning, art = art) {
                                SeekBar(controls::position, now.durationMs, now.isPlaying, "${now.current?.id}#${now.starts}", controls::seekTo, timing = controls.timing)
                                Spacer(Modifier.height(6.dp))
                                TransportRow(now, controls)
                            }
                        }
                        Panel.Lyrics -> Column(Modifier.fillMaxSize().above(controlsHeight).leaving(p != panel)) {
                            SmallHeader(song, art, { show(Panel.None) }, onMore = lyricsTools?.let { { lyricsSheet = LyricsSheet.More } })
                            Box(Modifier.weight(1f).animateEnterExit(slide, stay).padding(horizontal = 24.dp)) {
                                DelayedContent(lyrics == LyricsState.Loading, raw.id) { when (lyrics) {
                                    is LyricsState.Ready -> LyricsView(
                                        lyrics.lyrics, controls::position, now.isPlaying,
                                        // Never past the song's end, where a corrected last line may be.
                                        onSeek = { ms -> controls.seekTo(if (now.durationMs > 0) ms.coerceAtMost((now.durationMs - 1).coerceAtLeast(0)) else ms) },
                                        songKey = raw.id, fixedPositionMs = fixedPositionMs,
                                        // (While the timing is adjusted, its sheet has the moving line.)
                                        timing = controls.timing, live = open && panel == Panel.Lyrics && lyricsSheet != LyricsSheet.Timing,
                                        words = wordByWord, delayMs = lyrics.delayMs,
                                    )
                                    LyricsState.Loading -> NoLyrics(loading = true)
                                    LyricsState.None -> NoLyrics(loading = false)
                                    LyricsState.Failed -> NoLyrics(loading = false, failed = true, onRetry = lyricsTools?.let { it::retry })
                                } }
                            }
                        }
                        Panel.Queue -> Column(Modifier.fillMaxSize().above(controlsHeight).leaving(p != panel)) {
                            SmallHeader(song, art, { show(Panel.None) })
                            Box(Modifier.weight(1f)) {
                                // (The slide on a box of its own: as the list's modifier it would be a new one at every pause.)
                                Box(Modifier.animateEnterExit(slide, stay)) { QueueList(listed, controls, glass = queueGlass) }
                                UndoPill(controls, Modifier.align(Alignment.BottomCenter).padding(horizontal = 16.dp, vertical = 8.dp), over = queueGlass)
                            }
                        }
                    }
                }
                androidx.compose.animation.AnimatedVisibility(
                    panel != Panel.None,
                    // (Outside its fade, whose layer would cut off what moves out of it.)
                    Modifier.panelBar(art, big = false),
                    enter = if (reduce) androidx.compose.animation.EnterTransition.None else fadeIn(tween(ShortMotion.RESULT_MS, easing = ShortMotion.Enter)),
                    exit = if (reduce) androidx.compose.animation.ExitTransition.None else fadeOut(tween(ShortMotion.LEAVE_MS, easing = ShortMotion.Exit)),
                    label = "controls",
                ) {
                    Column(Modifier.leaving(panel == Panel.None).padding(horizontal = PanelArt.BarSide).padding(bottom = PanelArt.BarBelow)) {
                        Spacer(Modifier.height(10.dp))
                        SeekBar(controls::position, state.durationMs, state.isPlaying, "${raw.id}#${state.starts}", controls::seekTo, timing = controls.timing)
                        Spacer(Modifier.height(6.dp))
                        TransportRow(state, controls)
                    }
                }
            }, Modifier.weight(1f)) { parts, room ->
                val low = parts.getOrNull(1)?.measure(room.copy(minHeight = 0))
                if (low != null && low.height > 0) controlsHeight.intValue = low.height
                val high = parts[0].measure(room)
                layout(high.width, high.height) {
                    high.place(0, 0)
                    low?.place(0, high.height - low.height)
                }
            }
        }
        PanelArtOverlay(art)
    }
    if (sleepSheet) SleepSheet(sleep, controls::setSleep) { sleepSheet = false }
    if (lyricsTools != null && open) LyricsSheets(lyricsSheet, { lyricsSheet = it }, state, raw, lyrics, wordByWord, lyricsTools, controls)
}

/** Leaves [height] free below; read while measuring, after the controls were measured in the same pass. */
private fun Modifier.above(height: androidx.compose.runtime.IntState) = layout { m, room ->
    val inner = m.measure(room.copy(minHeight = 0, maxHeight = (room.maxHeight - height.intValue).coerceAtLeast(0)))
    layout(inner.width, room.maxHeight) { inner.place(0, 0) }
}

/** A panel on its way out is only a picture: not for TalkBack. */
private fun Modifier.leaving(yes: Boolean) = if (yes) clearAndSetSemantics {} else this

/** Drag-down-to-minimise state shared by the player's own drag and nested scrolling lists. */
class PullToDismiss(private val scope: kotlinx.coroutines.CoroutineScope, private val threshold: Float, private val onDismiss: () -> Unit) {
    private val anim = androidx.compose.animation.core.Animatable(0f)
    val offset get() = anim.value

    val draggable = androidx.compose.foundation.gestures.DraggableState { d -> scope.launch { anim.snapTo((anim.value + d).coerceAtLeast(0f)) } }

    /** Follow an external drag (predictive back) to [px]. */
    suspend fun follow(px: Float) = anim.snapTo(px.coerceAtLeast(0f))

    /** A cancelled back swipe: back up with BackMotion's timing (as the gesture's finish). */
    fun cancelBack() {
        scope.launch { anim.animateTo(0f, com.tonihk00.clearplay.ui.BackMotion.spec()) }
    }

    fun settle(velocity: Float) {
        scope.launch {
            if (anim.value > threshold || (velocity > 1600f && anim.value > 0f)) onDismiss()
            else anim.animateTo(0f, tween(Cp.ControlMs + 40, easing = Cp.EaseOutSoft))
        }
    }

    /** A list at its top hands further downward pulls to the player. */
    val connection = object : androidx.compose.ui.input.nestedscroll.NestedScrollConnection {
        override fun onPreScroll(available: androidx.compose.ui.geometry.Offset, source: androidx.compose.ui.input.nestedscroll.NestedScrollSource): androidx.compose.ui.geometry.Offset {
            if (anim.value > 0f && available.y < 0f) {
                val used = maxOf(available.y, -anim.value)
                scope.launch { anim.snapTo(anim.value + used) }
                return androidx.compose.ui.geometry.Offset(0f, used)
            }
            return androidx.compose.ui.geometry.Offset.Zero
        }

        override fun onPostScroll(consumed: androidx.compose.ui.geometry.Offset, available: androidx.compose.ui.geometry.Offset, source: androidx.compose.ui.input.nestedscroll.NestedScrollSource): androidx.compose.ui.geometry.Offset {
            if (available.y > 0f && source == androidx.compose.ui.input.nestedscroll.NestedScrollSource.UserInput) {
                scope.launch { anim.snapTo(anim.value + available.y) }
                return androidx.compose.ui.geometry.Offset(0f, available.y)
            }
            return androidx.compose.ui.geometry.Offset.Zero
        }

        override suspend fun onPreFling(available: androidx.compose.ui.unit.Velocity): androidx.compose.ui.unit.Velocity {
            if (anim.value > 0f) {
                settle(available.y)
                return available
            }
            return androidx.compose.ui.unit.Velocity.Zero
        }
    }
}

@Composable
fun rememberPullToDismiss(onDismiss: () -> Unit): PullToDismiss {
    val scope = rememberCoroutineScope()
    val threshold = with(androidx.compose.ui.platform.LocalDensity.current) { 140.dp.toPx() }
    val latest = androidx.compose.runtime.rememberUpdatedState(onDismiss)
    return remember { PullToDismiss(scope, threshold) { latest.value() } }
}

/**
 * Cover, title, seek bar and controls as one group, sitting a little above centre: spare
 * height is split one third above, two thirds below, so nothing floats apart on tall phones.
 */
@Composable
private fun CoverAndTitle(song: Song, streamCap: Pair<Int, String>?, coverShown: Boolean = true, settled: Boolean = true, art: PanelArt? = null, controls: @Composable () -> Unit) {
    val flight = LocalArtFlight.current
    androidx.compose.runtime.SideEffect { flight?.coverSettled = settled }
    val place = rememberPlace(art, big = true)
    androidx.compose.ui.layout.Layout({
        Cover(
            song.coverArt,
            if (flight != null) Modifier.fullArt(flight, 36.dp) { art?.shadow() ?: 1f }.panelCover(art, place, big = true)
            else Modifier.panelCover(art, place, big = true).shadow(36.dp, Cp.BigCoverShape, ambientColor = androidx.compose.ui.graphics.Color.Black, spotColor = androidx.compose.ui.graphics.Color.Black),
            Cp.BigCoverShape,
            sizePx = 600,
            overlay = {
                // Paused while lyrics or the queue cover the cover.
                LiveCoverLayer(
                    com.tonihk00.clearplay.live.LivePlace.FullPlayer,
                    androidx.compose.runtime.remember(song.id, song.album) { com.tonihk00.clearplay.live.LiveCoverRules.forSong(song) },
                    if (coverShown) com.tonihk00.clearplay.live.LiveMode.Play else com.tonihk00.clearplay.live.LiveMode.Off,
                )
            },
        )
        TitleBlock(song, streamCap, art, place)
        Column(Modifier.panelBar(art, big = true)) { controls() }
    }, Modifier.fillMaxSize()) { (cover, title, buttons), room ->
        val w = room.maxWidth; val h = room.maxHeight
        val edge = 24.dp.roundToPx(); val between = 10.dp.roundToPx()
        // On its side there is no height for one below the other: the seek bar and the buttons were
        // below the screen's end. The buttons come first, then the text, and the cover takes the rest.
        val beside = w > h && h < 490.dp.roundToPx() && w >= 520.dp.roundToPx()
        val side = if (beside) minOf(h - 8.dp.roundToPx(), ((w - 3 * edge) * .45f).toInt())
            else minOf(w - 56.dp.roundToPx(), h - 330.dp.roundToPx()).coerceAtLeast(160.dp.roundToPx())
        val textWidth = if (beside) w - 3 * edge - side else w - 2 * edge
        val low = buttons.measure(androidx.compose.ui.unit.Constraints.fixedWidth(textWidth))
        val text = title.measure(androidx.compose.ui.unit.Constraints(textWidth, textWidth, 0, (h - low.height - between).coerceAtLeast(0)))
        val block = text.height + between + low.height
        if (beside) {
            val art = cover.measure(androidx.compose.ui.unit.Constraints.fixed(side, side))
            layout(w, h) {
                art.placeRelative(edge, (h - side) / 2)
                val top = ((h - block) / 2).coerceAtLeast(0)
                text.placeRelative(2 * edge + side, top)
                low.placeRelative(2 * edge + side, top + text.height + between)
            }
        } else {
            val gap = 22.dp.roundToPx()
            val fits = minOf(side, h - gap - block).let { if (it < 72.dp.roundToPx()) 0 else it }
            val art = cover.measure(androidx.compose.ui.unit.Constraints.fixed(fits, fits))
            val group = block + if (fits > 0) fits + gap else 0
            layout(w, h) {
                val top = ((h - group) / 3f).roundToInt().coerceAtLeast(0)
                art.placeRelative((w - fits) / 2, top)
                text.placeRelative(edge, top + group - block)
                low.placeRelative(edge, top + group - low.height)
            }
        }
    }
}

@Composable
private fun TitleBlock(song: Song, streamCap: Pair<Int, String>?, art: PanelArt?, place: PanelArt.Place) {
    val actions = LocalActions.current
    Row(verticalAlignment = Alignment.Top) {
        // These lines keep their room when a song has less to say, so the seek bar and the buttons
        // below stay where they are from song to song, and when the first one starts to play.
        WhatFits(Modifier.weight(1f), first = intArrayOf(0, 1, 4, 2, 3)) {
            Text(song.title, Modifier.panelTitle(art, place), style = MaterialTheme.typography.headlineMedium, maxLines = 1, overflow = TextOverflow.Ellipsis, onTextLayout = { place.titleText = it })
            Text(
                listOfNotNull(song.artist, song.album).joinToString(" · "),
                style = MaterialTheme.typography.titleMedium,
                color = Cp.TextSoft,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 4.dp).clickable { song.albumId?.let(actions::openAlbum) }.panelSecond(art, place),
                onTextLayout = { place.secondText = it },
            )
            Reserved({ Row { Text("", style = MaterialTheme.typography.labelMedium); HiResBadge() } }, Modifier.padding(top = 6.dp)) { QualityLine(song, streamCap) }
            Reserved({ Text("", style = MaterialTheme.typography.labelMedium) }, Modifier.padding(top = 2.dp)) {
                OutputLine(song, com.tonihk00.clearplay.player.AudioPath.state.collectAsState().value)
            }
            if (!song.isLocal) StarRating(song.userRating, { actions.rate(song, it) }, Modifier.padding(top = 4.dp), starSize = StarSize)
            else Spacer(Modifier.height(StarSize + 14.dp))
        }
        if (!song.isLocal) LikeButton(song.isStarred, { actions.toggleLike(song) })
    }
}

/** A column that leaves lines out when it isn't high enough for all, keeping those named [first] as long as they fit. */
@Composable
private fun WhatFits(modifier: Modifier, first: IntArray, lines: @Composable () -> Unit) =
    androidx.compose.ui.layout.Layout(lines, modifier) { all, room ->
        val each = all.map { it.measure(room.copy(minWidth = 0, minHeight = 0, maxHeight = androidx.compose.ui.unit.Constraints.Infinity)) }
        val shown = BooleanArray(each.size); var height = 0
        for (i in first) if (i in each.indices && height + each[i].height <= room.maxHeight) { shown[i] = true; height += each[i].height } else break
        layout(room.maxWidth, height) {
            var y = 0
            each.forEachIndexed { i, line -> if (shown[i]) { line.placeRelative(0, y); y += line.height } }
        }
    }

private val StarSize = 17.dp

/** [content], at least as high as [room], which is only measured: never drawn or read out. */
@Composable
private fun Reserved(room: @Composable () -> Unit, modifier: Modifier, content: @Composable () -> Unit) {
    Box(modifier, contentAlignment = Alignment.CenterStart) {
        Box(Modifier.clearAndSetSemantics {}.layout { m, c -> val p = m.measure(c); layout(0, p.height) {} }) { room() }
        content()
    }
}

@Composable
private fun HiResBadge(modifier: Modifier = Modifier) = Text(
    "Hi-Res",
    modifier.border(1.dp, Cp.TextFaint, RoundedCornerShape(4.dp)).padding(horizontal = 5.dp, vertical = 1.dp),
    style = MaterialTheme.typography.labelSmall, color = Cp.TextSoft, maxLines = 1, softWrap = false,
)

/** "FLAC · 24-bit · 96 kHz · 2 304 kbps" with a Hi-Res badge, like the desktop player bar. */
@Composable
fun QualityLine(song: Song, streamCap: Pair<Int, String>?, modifier: Modifier = Modifier) {
    val parts = listOfNotNull(
        song.suffix?.uppercase(),
        song.bitDepth?.takeIf { it > 0 }?.let { "$it-bit" },
        song.samplingRate?.takeIf { it > 0 }?.let { r -> if (r % 1000 == 0) "${r / 1000} kHz" else "%.1f kHz".format(r / 1000.0) },
        song.bitRate?.takeIf { it > 0 }?.let { "$it kbps" },
    )
    if (parts.isEmpty()) return
    val hiRes = (song.bitDepth ?: 0) >= 24 && (song.samplingRate ?: 0) >= 48_000
    val download = com.tonihk00.clearplay.ui.downloadOf(song.id)
    val downloaded = com.tonihk00.clearplay.ui.LocalPlaybackSource.current.useDownload(
        downloaded = download?.done == true,
        online = com.tonihk00.clearplay.ui.LocalOnline.current,
        hasServer = com.tonihk00.clearplay.ui.components.LocalClient.current != null,
    )
    // A download plays as it was saved: the original file, or converted at the download quality.
    val converted = if (downloaded) download?.transcode
    else streamCap?.takeIf { (cap, _) -> !song.isLocal && cap > 0 && (song.bitRate ?: 0) > cap }?.let { (cap, fmt) -> cap to fmt as String? }
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        // With large text the details give way, not the badge or what it is converted to.
        Text(parts.joinToString(" · "), Modifier.weight(1f, fill = false), style = MaterialTheme.typography.labelMedium, color = Cp.TextFaint, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (hiRes && converted == null) {
            HiResBadge(Modifier.padding(start = 8.dp))
        }
        if (converted != null) {
            Text("  →  " + (converted.second?.let { "${it.uppercase()} ${converted.first}" } ?: "${converted.first} kbps"), style = MaterialTheme.typography.labelMedium, color = Cp.TextSoft, maxLines = 1)
        }
    }
}

/** Where the sound really goes, under the quality line. Hidden until a song has played. */
@Composable
fun OutputLine(song: Song, path: com.tonihk00.clearplay.player.OutputPath, modifier: Modifier = Modifier) {
    val text = outputText(song.samplingRate, song.bitDepth, path) ?: return
    val exact = path.kind == com.tonihk00.clearplay.player.OutputPath.Kind.BitPerfect
    Column(modifier) {
        Text(text, style = MaterialTheme.typography.labelMedium, color = if (exact) Cp.TextStrong else Cp.TextFaint, maxLines = 1, overflow = TextOverflow.Ellipsis)
        // Why bit-perfect isn't on although Settings asks for it (own line, so it is never cut off).
        path.reason?.let {
            Text(it.replaceFirstChar(Char::uppercase), style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

/**
 * Short status of the output: "Bit-perfect · 96 kHz · 24-bit", "No resampling · 44.1 kHz · 24-bit"
 * (mixer set to the song's format on phones without bit-perfect), "Resampled to 48 kHz",
 * "Mixed at 48 kHz", "Android mixer" (rate not reported) or "Bluetooth · re-encoded".
 * The decoded rate ([OutputPath.inputRate]) wins over the server's [songRate], so a converted
 * download is judged by what really plays.
 */
fun outputText(songRate: Int?, songBits: Int?, path: com.tonihk00.clearplay.player.OutputPath): String? {
    fun khz(r: Int) = com.tonihk00.clearplay.player.khzText(r)
    val input = path.inputRate.takeIf { it > 0 } ?: songRate?.takeIf { it > 0 }
    return when (path.kind) {
        com.tonihk00.clearplay.player.OutputPath.Kind.Unknown -> null
        com.tonihk00.clearplay.player.OutputPath.Kind.BitPerfect -> {
            val bits = songBits?.takeIf { it > 0 }
            if (bits != null && bits > path.bits) "Cut to ${path.bits}-bit · ${khz(path.sampleRate)}"
            else "Bit-perfect · ${khz(path.sampleRate)} · ${bits ?: path.bits}-bit"
        }
        com.tonihk00.clearplay.player.OutputPath.Kind.NativeRate -> {
            val bits = songBits?.takeIf { it > 0 }
            if (bits != null && bits > path.bits) "Cut to ${path.bits}-bit · ${khz(path.sampleRate)}"
            else "No resampling · ${khz(path.sampleRate)} · ${bits ?: path.bits}-bit"
        }
        com.tonihk00.clearplay.player.OutputPath.Kind.Bluetooth -> "Bluetooth · re-encoded"
        com.tonihk00.clearplay.player.OutputPath.Kind.Mixer -> when {
            path.sampleRate <= 0 -> "Android mixer"
            input != null && input != path.sampleRate -> "Resampled to ${khz(path.sampleRate)}"
            else -> "Mixed at ${khz(path.sampleRate)}"
        }
    }
}

@Composable
private fun SmallHeader(song: Song, art: PanelArt, onOpen: () -> Unit, onMore: (() -> Unit)? = null) {
    val actions = LocalActions.current
    val place = rememberPlace(art, big = false)
    Row(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        // Tapped, it opens the big cover's page.
        Row(
            Modifier.weight(1f).clip(RoundedCornerShape(12.dp)).clickable(onClickLabel = "Show the cover", role = androidx.compose.ui.semantics.Role.Button, onClick = onOpen),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Cover(song.coverArt, Modifier.panelCover(art, place, big = false).size(56.dp), RoundedCornerShape(12.dp), 200)
            Column(Modifier.weight(1f).padding(start = 14.dp)) {
                Text(song.title, Modifier.panelTitle(art, place), style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, onTextLayout = { place.titleText = it })
                Text(song.artist.orEmpty(), Modifier.panelSecond(art, place), style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, maxLines = 1, overflow = TextOverflow.Ellipsis, onTextLayout = { place.secondText = it })
            }
        }
        if (!song.isLocal) LikeButton(song.isStarred, { actions.toggleLike(song) }, size = 40.dp, iconSize = 20.dp)
        // 48 dp to touch; its dots stand where the row ends.
        if (onMore != null) IconButtonCp(R.drawable.ic_ellipsis_vertical, "Lyrics options", onMore, Modifier.offset(x = 12.dp), size = 48.dp, iconSize = 20.dp, tint = Cp.TextSoft)
    }
}

@Composable
fun TransportRow(state: PlayerState, controls: PlayerControls, modifier: Modifier = Modifier) = PlaybackDirection {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        IconButtonCp(R.drawable.ic_shuffle, "Shuffle", controls::toggleShuffle, active = state.shuffle, tint = if (state.shuffle) Cp.TextStrong else Cp.TextFaint, transport = true)
        IconButtonCp(R.drawable.ic_skip_back_filled, "Previous", controls::previous, size = 52.dp, iconSize = 26.dp, tint = Cp.TextStrong, transport = true)
        PlayButton(state.isPlaying, controls::togglePlay, size = 72.dp)
        IconButtonCp(R.drawable.ic_skip_forward_filled, "Next", controls::next, size = 52.dp, iconSize = 26.dp, tint = Cp.TextStrong, transport = true)
        val one = state.repeat == Player.REPEAT_MODE_ONE
        val on = state.repeat != Player.REPEAT_MODE_OFF
        IconButtonCp(if (one) R.drawable.ic_repeat_1 else R.drawable.ic_repeat, "Repeat", controls::cycleRepeat, active = on, tint = if (on) Cp.TextStrong else Cp.TextFaint, transport = true)
    }
}
