package com.tonihk00.clearplay.ui.player

import androidx.compose.foundation.layout.Box
import com.tonihk00.clearplay.ui.liquid.*
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.layout.LocalPinnableContainer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.glassPanel
import com.tonihk00.clearplay.ui.edited
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.HazeInput
import dev.chrisbanes.haze.HazePerformanceMode
import dev.chrisbanes.haze.blur.HazeBlurStyle
import dev.chrisbanes.haze.blur.hazeBlur
import dev.chrisbanes.haze.hazeSource
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/** One queue row. [index] is its place in the player's queue; [key] stays the same while it moves. */
internal data class QueueEntry(val key: String, val song: Song, val index: Int)

/** Stable row keys: the song id plus which copy of it this is (a song can be queued twice). */
internal fun queueEntries(queue: List<Song>): List<QueueEntry> {
    val seen = HashMap<String, Int>()
    return queue.mapIndexed { i, s ->
        val n = (seen[s.id] ?: 0) + 1
        seen[s.id] = n
        QueueEntry("${s.id}#$n", s, i)
    }
}

/** [this] with the item at [from] moved to [to]. */
internal fun <T> List<T>.moved(from: Int, to: Int): List<T> =
    if (from == to || from !in indices || to !in indices) this else toMutableList().apply { add(to, removeAt(from)) }

/** Exactly one song came or went, and no other copy of it is queued (the copies' keys would shift). */
internal fun oneEdit(from: List<QueueEntry>, to: List<QueueEntry>): Boolean {
    if (from.isEmpty() || to.isEmpty() || kotlin.math.abs(from.size - to.size) != 1) return false
    val (small, big) = if (from.size < to.size) from to to else to to from
    val keys = small.mapTo(HashSet()) { it.key }
    val extra = big.filter { it.key !in keys }
    return extra.size == 1 && big.count { it.song.id == extra[0].song.id } == 1
}

/** Whether the last change of the queue is one that fades. */
private class QueueEdit {
    var fades by mutableStateOf(false)
    /** Rows keep the spec they were last laid out with, so it asks [fades] when a row really goes. */
    val out = object : androidx.compose.animation.core.FiniteAnimationSpec<Float> {
        override fun <V : androidx.compose.animation.core.AnimationVector> vectorize(converter: androidx.compose.animation.core.TwoWayConverter<Float, V>) =
            tween<Float>(if (fades) 100 else 0, easing = com.tonihk00.clearplay.ui.components.ShortMotion.Exit).vectorize(converter)
    }

    companion object {
        val In = tween<Float>(140, easing = com.tonihk00.clearplay.ui.components.ShortMotion.Enter)
    }
}

private const val FRAME_120_NS = 1_000_000_000f / 120

/** The row being held or dragged. */
private class QueueDrag {
    var key by mutableStateOf<String?>(null)
    var dragging by mutableStateOf(false)
    /** The finger's y in the list (px), and where it was when the row lifted. */
    var fingerY by mutableFloatStateOf(0f)
    var finger0 = 0f
    /** The held row's laid-out top when it lifted (the list's item offsets) and its height. */
    var top0 = 0f
    var size = 0
    /** True while the row follows the finger; false while it eases into its slot after the drop. */
    var following by mutableStateOf(false)
    /** The drop animation's distance from the slot (only while not [following]). */
    var offset by mutableFloatStateOf(0f)
    /** List index the held row should be at once the last swap is laid out. */
    var expectIndex = -1
    /** The row last held, frosted until its lift has eased out after the drop (1.6.7 §5). */
    var lastKey by mutableStateOf<String?>(null)

    /** Where the held row's top should be, in the list's item offsets: under the finger. */
    val top: Float get() = top0 + (fingerY - finger0)

    fun reset() {
        if (key != null) lastKey = key
        key = null
        dragging = false
        following = false
        offset = 0f
        expectIndex = -1
    }
}

/**
 * The queue in the full player.
 * - Tap a song: play it.
 * - Hold it still: the row lifts; let go and the song menu opens (play next, go to album…).
 * - Hold and move: the row follows the finger and the others make room; let go to drop it there.
 *   Near the top or bottom edge the list scrolls by itself, up to the first or the last place.
 * The hold and the drag are one gesture on the list (1.6.7 §4), not on the row: the row can
 * change places, scroll and be laid out again without losing the finger. The held row is
 * pinned (kept composed) and drawn at the finger's place, whatever its laid-out place.
 */
@Composable
fun QueueList(state: PlayerState, controls: PlayerControls, modifier: Modifier = Modifier, glass: QueueGlass? = null) {
    val actions = LocalActions.current
    val haptic = LocalHapticFeedback.current
    val reduce = LocalReduceMotion.current
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current
    val list = rememberLazyListState(initialFirstVisibleItemIndex = state.index.coerceAtLeast(0))
    // Follow the playing song when it changes (not when the queue is only reordered).
    val drag = remember { QueueDrag() }
    // (Not while a row is held: that would pull the list away from under the finger.)
    LaunchedEffect(state.current?.id) { if (state.index >= 0 && drag.key == null) list.animateScrollToItem(state.index) }

    val fromPlayer = remember(state.queue) { queueEntries(state.queue) }
    var rows by remember { mutableStateOf(fromPlayer) }
    // The player's order, except while a row is held (the drop sends its move to the player,
    // which then sends the same order back).
    // One song added or removed fades; a new queue, copies of a song and a held row don't (M7).
    val edit = remember { QueueEdit() }
    LaunchedEffect(fromPlayer) {
        if (drag.key == null) {
            edit.fades = !reduce && drag.lastKey == null && oneEdit(rows, fromPlayer)
            rows = fromPlayer
        }
    }
    // By key, not by number: a row that just went is composed once more, and its old number may
    // be the playing song's new one.
    val playingKey = fromPlayer.getOrNull(state.index)?.key
    val latestFromPlayer by rememberUpdatedState(fromPlayer)
    val latestRows by rememberUpdatedState(rows)
    // The held (or settling) row is recorded here and drawn above the list, outside its fading
    // edges (edgeFade): at the very top or bottom it stays as clear as mid-list (1.6.7 §5).
    val liftedLayer = rememberGraphicsLayer()
    var liftedAt by remember { mutableStateOf<Offset?>(null) }
    var listAt by remember { mutableStateOf(Offset.Zero) }
    // The held row's glass: its sources record only while a row is lifted or settling.
    if (glass != null) {
        LaunchedEffect(glass) {
            snapshotFlow { drag.key != null || drag.lastKey != null }.collect { glass.sourcesOn = it }
        }
    }

    /**
     * Swaps the held row with a neighbour once its middle (under the finger) passes the
     * neighbour's middle, one swap per layout. The list is kept where it is by index
     * (requestScrollToItem): moving the first visible row would otherwise make the list follow it
     * (it keeps its place by the first row's key) and jump. True while a swap waits for its layout
     * or one was just made.
     */
    fun settleSwaps(): Boolean {
        val info = list.layoutInfo
        val cur = info.visibleItemsInfo.firstOrNull { it.key == drag.key } ?: return false
        if (cur.index != drag.expectIndex) return true // last swap not laid out yet
        val centre = drag.top + cur.size / 2f
        val next = info.visibleItemsInfo.firstOrNull { it.index == cur.index + 1 }
        val prev = info.visibleItemsInfo.firstOrNull { it.index == cur.index - 1 }
        val target = when {
            next != null && centre > next.offset + next.size / 2f -> next
            prev != null && centre < prev.offset + prev.size / 2f -> prev
            else -> return false
        }
        val first = list.firstVisibleItemIndex
        val firstOffset = list.firstVisibleItemScrollOffset
        rows = rows.moved(cur.index, target.index)
        list.requestScrollToItem(first, firstOffset)
        drag.expectIndex = target.index
        haptic.performHapticFeedback(HapticFeedbackType.SegmentTick)
        return true
    }

    // Scroll by itself while the held row is within 64 dp of an edge, faster closer to it (at
    // most 14 dp a frame at 120 Hz, as fast at any other rate), until the first or the last place; asleep anywhere else. Each edge zone
    // is at most a third of the list's height: in a short list (landscape, about one row high) two
    // 64 dp zones would overlap and every drag would scroll up.
    val edgeMaxPx = with(density) { 64.dp.toPx() }
    val maxSpeed = with(density) { 14.dp.toPx() }
    fun edgeSpeed(): Float {
        val info = list.layoutInfo
        val edgePx = minOf(edgeMaxPx, (info.viewportEndOffset - info.viewportStartOffset) / 3f).coerceAtLeast(1f)
        val top = drag.top
        val bottom = top + drag.size
        return when {
            top < info.viewportStartOffset + edgePx -> -maxSpeed * ((info.viewportStartOffset + edgePx - top) / edgePx).coerceIn(0f, 1f)
            bottom > info.viewportEndOffset - edgePx -> maxSpeed * ((bottom - (info.viewportEndOffset - edgePx)) / edgePx).coerceIn(0f, 1f)
            else -> 0f
        }
    }
    LaunchedEffect(drag.dragging) {
        if (!drag.dragging) return@LaunchedEffect
        while (isActive) {
            // Asleep until the row is near an edge (no frames meanwhile).
            snapshotFlow { edgeSpeed() != 0f }.first { it }
            var last = withFrameNanos { it }
            while (true) {
                val now = withFrameNanos { it }
                val speed = edgeSpeed() * ((now - last) / FRAME_120_NS).coerceAtMost(4f)
                last = now
                if (speed == 0f) break
                val used = list.dispatchRawDelta(speed)
                val busy = settleSwaps()
                if (used == 0f && !busy) {
                    // At the first or the last place: asleep until the finger moves.
                    val y = drag.fingerY
                    snapshotFlow { drag.fingerY }.first { it != y }
                }
            }
        }
    }

    fun drop(entry: QueueEntry) {
        val wasDragging = drag.dragging
        drag.dragging = false
        if (!wasDragging) {
            drag.reset()
            actions.songMenu(entry.song)
            return
        }
        val cur = list.layoutInfo.visibleItemsInfo.firstOrNull { it.key == entry.key }
        drag.offset = if (cur != null) drag.top - cur.offset else 0f
        drag.following = false
        val from = latestFromPlayer.indexOfFirst { it.key == entry.key }
        val to = rows.indexOfFirst { it.key == entry.key }
        haptic.performHapticFeedback(HapticFeedbackType.GestureEnd)
        scope.launch {
            var eased = false
            try {
                // Ease the row into its slot, then hand the new order to the player.
                if (!reduce) animate(drag.offset, 0f, animationSpec = tween(Cp.ControlMs, easing = Cp.EaseOutSoft)) { v, _ -> drag.offset = v }
                eased = true
            } finally {
                // Cancelled (the queue left mid-drop): nothing is sent; the player's order stays.
                drag.reset()
                if (eased && from >= 0 && to >= 0 && from != to) controls.move(from, to) else rows = latestFromPlayer
            }
        }
    }

    Column(modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().padding(start = 24.dp, end = 16.dp, top = 6.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (state.endless) "Queue · shuffling the library" else "Queue · ${state.queue.size} song${if (state.queue.size == 1) "" else "s"}",
                style = MaterialTheme.typography.titleSmall,
                color = Cp.TextSoft,
                modifier = Modifier.weight(1f),
            )
            Row(
                Modifier.glassPanel(CircleShape, strong = true).clickable(onClick = controls::clearQueue).padding(horizontal = 14.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CpIcon(R.drawable.ic_list_x, size = 16.dp, tint = Cp.TextSoft)
                Spacer(Modifier.width(6.dp))
                Text("Clear", style = MaterialTheme.typography.labelLarge, color = Cp.TextSoft)
            }
            if (controls.hasServer) QueueServerMenu(controls)
        }
        LazyColumn(
            Modifier.fillMaxSize()
                .holdToDrag(
                    rowAt = { y ->
                        val info = list.layoutInfo
                        val at = y + info.viewportStartOffset
                        val item = info.visibleItemsInfo.firstOrNull { at >= it.offset && at < it.offset + it.size }
                        item?.let { i -> latestRows.firstOrNull { it.key == i.key } }
                    },
                    onHold = { entry, y ->
                        rows = latestFromPlayer
                        val item = list.layoutInfo.visibleItemsInfo.first { it.key == entry.key }
                        drag.finger0 = y
                        drag.fingerY = y
                        drag.top0 = item.offset.toFloat()
                        drag.size = item.size
                        drag.offset = 0f
                        drag.following = true
                        drag.expectIndex = item.index
                        drag.key = entry.key
                        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                    },
                    onDragStart = { drag.dragging = true },
                    onMove = { y ->
                        drag.fingerY = y
                        if (drag.dragging) settleSwaps()
                    },
                    onRelease = { drop(it) },
                    onCancel = {
                        // The gesture was lost (the list left, the player closed): as if never held.
                        drag.reset()
                        rows = latestFromPlayer
                    },
                )
                .onPlaced { listAt = it.positionInRoot() }
                // The lifted row, after the list and its fade, clipped to the list.
                .drawWithContent {
                    drawContent()
                    val at = liftedAt ?: return@drawWithContent
                    clipRect { translate(at.x - listAt.x, at.y - listAt.y) { drawLayer(liftedLayer) } }
                }
                .edgeFade(0.04f, 0.08f),
            state = list,
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
        ) {
            items(rows, key = { it.key }) { entry ->
                val held = drag.key == entry.key
                val liftState = animateFloatAsState(if (held) 1f else 0f,
                    if (liquid && !reduce) LiquidTokens.Motion.Lift else tween(if (reduce) 0 else Cp.ControlMs, easing = Cp.EaseOutSoft),
                    label = "lift")
                val lift = liftState.value.coerceAtLeast(0f)
                // Frosted from the lift until it has eased out after the drop.
                val frosted = lift > 0f && (held || drag.lastKey == entry.key)
                if (!held && lift == 0f && drag.lastKey == entry.key) SideEffect { drag.lastKey = null }
                // Kept composed while held, even out of sight, so the gesture and its row stay.
                val pinnable = LocalPinnableContainer.current
                DisposableEffect(held, pinnable) {
                    val handle = if (held) pinnable?.pin() else null
                    onDispose { handle?.release() }
                }
                // Lifted (held, or settling after the drop): drawn by the list above its fade, not here.
                val lifted = held || frosted
                DisposableEffect(lifted) {
                    onDispose { if (lifted) liftedAt = null }
                }
                QueueRow(
                    entry.song.edited(),
                    current = entry.key == playingKey,
                    past = entry.index < state.index || entry.index == state.index && entry.key != playingKey,
                    lift = lift,
                    onClick = { controls.skipTo(entry.index) },
                    onRemove = { controls.removeAt(entry.index, entry.song.id) },
                    glass = glass,
                    frosted = frosted,
                    modifier = Modifier
                        .then(
                            if (!lifted) {
                                Modifier
                            } else {
                                Modifier
                                    .onPlaced { liftedAt = it.positionInRoot() }
                                    .drawWithContent { liftedLayer.record { this@drawWithContent.drawContent() } }
                            },
                        )
                        .then(if (held) Modifier.zIndex(1f) else Modifier.animateItem(fadeInSpec = if (edit.fades) QueueEdit.In else null, fadeOutSpec = edit.out, placementSpec = tween(if (reduce) 0 else Cp.ControlMs + 40, easing = Cp.EaseOutSoft)))
                        // What the held row blurs: the other rows (never itself).
                        .then(if (glass != null && glass.sourcesOn && !frosted) Modifier.hazeSource(glass.haze, zIndex = 1f) else Modifier)
                        .graphicsLayer {
                            translationY = when {
                                !held -> 0f
                                drag.following -> {
                                    // Under the finger: its place minus where it is laid out now (read here, after layout).
                                    val laid = list.layoutInfo.visibleItemsInfo.firstOrNull { it.key == entry.key }
                                    if (laid != null) drag.top - laid.offset else 0f
                                }
                                else -> drag.offset
                            }
                        },
                )
            }
        }
    }
}

/**
 * The list's hold-and-drag. Hold a row without moving for the long-press time, then: let go →
 * [onRelease] without a drag; move → [onDragStart], [onMove] per movement, [onRelease] at the
 * end. Moving before the hold time is a normal scroll (nothing is consumed), and a quick tap
 * stays the row's tap. Once held, the events are taken before the rows and the list's scroll
 * see them. A gesture that ends any other way (the list leaves, the pointer is gone) is
 * [onCancel]led, always (finally).
 */
private fun Modifier.holdToDrag(
    rowAt: (y: Float) -> QueueEntry?,
    onHold: (QueueEntry, y: Float) -> Unit,
    onDragStart: () -> Unit,
    onMove: (y: Float) -> Unit,
    onRelease: (QueueEntry) -> Unit,
    onCancel: () -> Unit,
): Modifier = pointerInput(Unit) {
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        val slop = viewConfiguration.touchSlop
        // null = still held after the timeout; true = lifted or moved/taken by a scroll first.
        val ended = withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) {
            while (true) {
                val ev = awaitPointerEvent()
                val c = ev.changes.firstOrNull { it.id == down.id } ?: return@withTimeoutOrNull true
                if (!c.pressed || c.isConsumed) return@withTimeoutOrNull true
                if ((c.position - down.position).getDistance() > slop) return@withTimeoutOrNull true
            }
            @Suppress("UNREACHABLE_CODE")
            true
        }
        if (ended != null) return@awaitEachGesture
        val entry = rowAt(down.position.y) ?: return@awaitEachGesture
        var done = false
        try {
            onHold(entry, down.position.y)
            var dragging = false
            val start = down.position
            while (true) {
                val ev = awaitPointerEvent(PointerEventPass.Initial)
                val c = ev.changes.firstOrNull { it.id == down.id } ?: break
                if (!c.pressed) {
                    c.consume()
                    done = true
                    onRelease(entry)
                    break
                }
                if (!dragging && (c.position - start).getDistance() > slop) {
                    dragging = true
                    onDragStart()
                }
                onMove(c.position.y)
                c.consume()
            }
        } finally {
            if (!done) onCancel()
        }
    }
}

@Composable
private fun QueueRow(
    song: Song,
    current: Boolean,
    past: Boolean,
    lift: Float,
    onClick: () -> Unit,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
    glass: QueueGlass? = null,
    frosted: Boolean = false,
) {
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    val reduce = LocalReduceMotion.current
    val shape = RoundedCornerShape(12.dp)
    @Composable
    fun content(base: Modifier) {
        Row(
            base
                .fillMaxWidth()
                .graphicsLayer {
                    val s = if (liquid) 1f else 1f + 0.03f * lift
                    scaleX = s; scaleY = s
                }
                // A lifted row is frosted glass (1.6.7 §5): the rows and the cover behind it blurred, a
                // little black, the glass fill and border. Blur off: more black instead of the blur.
                .then(
                    when {
                        liquid || !frosted -> Modifier
                        glass != null -> Modifier.clip(shape)
                            .hazeBlur(
                                HazeInput.Sources(glass.haze),
                                HazeBlurStyle {
                                    blurRadius(HeldBlur)
                                    backgroundColor(Cp.Base)
                                    noiseFactor(0f)
                                },
                                performanceMode = HazePerformanceMode.Fixed(HeldGlass.QUALITY),
                            )
                            .background(Color.Black.copy(alpha = HeldGlass.OVERLAY * lift), shape)
                        else -> Modifier.background(Color.Black.copy(alpha = HeldDimNoBlur * lift), shape)
                    },
                )
                .then(if ((current || lift > 0f) && !liquid) Modifier.glassPanel(shape, strong = true) else Modifier)
                .clickable(onClick = onClick)
                .padding(horizontal = QueueRowPadH, vertical = QueueRowPadV),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Cover(song.coverArt, Modifier.size(44.dp), RoundedCornerShape(LiquidGeometry.queueCoverRadius), 120)
            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                val c = when { current -> Cp.TextStrong; past -> Cp.TextFaint; else -> Cp.TextStrong.copy(alpha = 0.88f) }
                Text(song.title, style = MaterialTheme.typography.titleMedium, color = c, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(song.artist.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (!current) IconButtonCp(R.drawable.ic_x, "Remove", onRemove, size = 34.dp, iconSize = 16.dp, tint = Cp.TextFaint)
        }
    }
    if (!liquid) {
        content(modifier)
        return
    }
    // Liquid: the row's surface reaches out to an equal 8 dp around the cover, so its corners are
    // concentric with the cover's. Drawn behind the row, so the layout and text never move.
    val liquidShape = RoundedCornerShape(LiquidGeometry.queueRowRadius)
    val outH = LiquidGeometry.queueCoverInset - QueueRowPadH
    val outV = LiquidGeometry.queueCoverInset - QueueRowPadV
    Box(modifier.fillMaxWidth().graphicsLayer {
        val scale = if (frosted && !reduce) 1f + .04f * lift else 1f
        scaleX = scale
        scaleY = scale
    }) {
        when {
            frosted -> Box(Modifier.matchParentSize().outset(outH, outV).graphicsLayer { alpha = lift.coerceIn(0f, 1f) }
                .liquidGlass(LiquidTokens.Piece.BarClear, glass?.haze, liquidShape, minFill = playerFill))
            current -> Box(Modifier.matchParentSize().outset(outH, outV).glassPanel(liquidShape, strong = true))
        }
        content(Modifier)
    }
}

private val QueueRowPadH = 8.dp
private val QueueRowPadV = 6.dp

/** The held row's blur radius (the app's blur is 28 dp; a row is small). */
private val HeldBlur = 24.dp

/**
 * The held row's black with Live glass blur off or before Android 12: no blur hides the rows
 * sliding under it, so it is dark enough that their text can't be read through it (its own title
 * stays at least 4.5:1 over a white-text row; 0.35 let them show through as double text).
 */
private const val HeldDimNoBlur = 0.75f

/** ⋮ next to Clear: Load queue from server / Save queue to server (Continue on other devices). */
@Composable
private fun QueueServerMenu(controls: PlayerControls) {
    val host = com.tonihk00.clearplay.ui.components.LocalSheetHost.current
    if (LocalLiquidMode.current != LiquidMode.Off && host != null) {
        LiquidQueueMenu(controls, host)
        return
    }
    var open by remember { mutableStateOf(false) }
    androidx.compose.foundation.layout.Box {
        IconButtonCp(R.drawable.ic_ellipsis_vertical, "Queue menu", { open = true }, size = 36.dp, iconSize = 18.dp)
        androidx.compose.material3.DropdownMenu(
            expanded = open,
            onDismissRequest = { open = false },
            containerColor = Cp.Card,
            shape = RoundedCornerShape(14.dp),
        ) {
            androidx.compose.material3.DropdownMenuItem(
                text = { Text("Load queue from server", style = MaterialTheme.typography.bodyLarge) },
                leadingIcon = { CpIcon(R.drawable.ic_cloud_download, size = 18.dp, tint = Cp.TextSoft) },
                onClick = { open = false; controls.loadQueueFromServer() },
            )
            androidx.compose.material3.DropdownMenuItem(
                text = { Text("Save queue to server", style = MaterialTheme.typography.bodyLarge) },
                leadingIcon = { CpIcon(R.drawable.ic_server, size = 18.dp, tint = Cp.TextSoft) },
                onClick = { open = false; controls.saveQueueToServer() },
            )
        }
    }
}
