package com.tonihk00.clearplay.ui.components

import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.lazy.LazyItemScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LocalPinnableContainer
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import com.tonihk00.clearplay.ui.liquid.LiquidGeometry
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LiquidTokens
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.liquid.liquidGlass
import com.tonihk00.clearplay.ui.liquid.outset
import com.tonihk00.clearplay.ui.liquid.playerFill
import com.tonihk00.clearplay.ui.player.HeldGlass
import com.tonihk00.clearplay.ui.player.QueueGlass
import com.tonihk00.clearplay.ui.player.moved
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

private const val FRAME_120_NS = 1_000_000_000f / 120

/**
 * A list whose rows can change places: the queue, and a playlist being edited.
 * - Hold a row still: it lifts. Let go: [RowDrag.onStill].
 * - Hold and move: the row follows the finger and the others make room; let go to drop it there.
 *   Near the top or bottom edge the list scrolls by itself, up to the first or the last place.
 * The hold and the drag are one gesture on the list (1.6.7 §4, [holdToDrag]), not on the row: the row can
 * change places, scroll and be laid out again without losing the finger. The held row is
 * pinned (kept composed) and drawn at the finger's place, whatever its laid-out place.
 */
@Stable
internal class RowDrag<T>(
    val list: LazyListState,
    private val keyOf: (T) -> String,
    /** Items above the first row. */
    private val before: Int,
    first: List<T>,
) {
    /** The rows as they show: the list's own order, except while one is held. */
    var rows by mutableStateOf(first)

    /** The row being held or dragged. */
    var key by mutableStateOf<String?>(null)
        private set
    var dragging by mutableStateOf(false)
        private set
    /** The finger's y in the list (px), and where it was when the row lifted. */
    private var fingerY by mutableFloatStateOf(0f)
    private var finger0 = 0f
    /** The held row's laid-out top when it lifted (the list's item offsets) and its height. */
    private var top0 = 0f
    private var size = 0
    /** True while the row follows the finger; false while it eases into its slot after the drop. */
    var following by mutableStateOf(false)
        private set
    /** The drop animation's distance from the slot (only while not [following]). */
    var offset by mutableFloatStateOf(0f)
        private set
    /** List index the held row should be at once the last swap is laid out. */
    private var expectIndex = -1
    /** The row last held, frosted until its lift has eased out after the drop (1.6.7 §5). */
    var lastKey by mutableStateOf<String?>(null)

    // The held (or settling) row is recorded here and drawn above the list, outside its fading
    // edges: at the very top or bottom it stays as clear as mid-list (1.6.7 §5).
    internal lateinit var liftedLayer: GraphicsLayer
    internal var liftedAt by mutableStateOf<Offset?>(null)
    internal var listAt by mutableStateOf(Offset.Zero)

    // What the list says now ([rememberRowDrag]).
    internal var from: List<T> = first
    internal var onStill: (T) -> Unit = {}
    internal var onMove: (row: T, from: Int, to: Int) -> Unit = { _, _, _ -> }
    internal var tick: (HapticFeedbackType) -> Unit = {}
    internal var insetTop = 0f
    internal var insetBottom = 0f
    internal var edgeMaxPx = 1f
    internal var maxSpeed = 0f

    /** Where the held row's top should be, in the list's item offsets: under the finger. */
    val top: Float get() = top0 + (fingerY - finger0)

    /** How far the row [k] is drawn from its laid-out place. */
    fun shift(k: String): Float = when {
        key != k -> 0f
        // Under the finger: its place minus where it is laid out now (read while drawing, after layout).
        following -> list.layoutInfo.visibleItemsInfo.firstOrNull { it.key == k }?.let { top - it.offset } ?: 0f
        else -> offset
    }

    private fun reset() {
        if (key != null) lastKey = key
        key = null
        dragging = false
        following = false
        offset = 0f
        expectIndex = -1
    }

    internal fun rowAt(y: Float): T? {
        val info = list.layoutInfo
        val at = y + info.viewportStartOffset
        val item = info.visibleItemsInfo.firstOrNull { at >= it.offset && at < it.offset + it.size }
        return item?.let { i -> rows.firstOrNull { keyOf(it) == i.key } }
    }

    internal fun hold(row: T, y: Float) {
        rows = from
        val item = list.layoutInfo.visibleItemsInfo.first { it.key == keyOf(row) }
        finger0 = y
        fingerY = y
        top0 = item.offset.toFloat()
        size = item.size
        offset = 0f
        following = true
        expectIndex = item.index
        key = keyOf(row)
        tick(HapticFeedbackType.LongPress)
    }

    internal fun startDrag() { dragging = true }

    internal fun moveTo(y: Float) {
        fingerY = y
        if (dragging) settleSwaps()
    }

    /** The gesture was lost (the list left, something covers it): as if never held. */
    internal fun cancel() {
        reset()
        rows = from
    }

    /**
     * Swaps the held row with a neighbour once its middle (under the finger) passes the
     * neighbour's middle, one swap per layout. The list is kept where it is by index
     * (requestScrollToItem): moving the first visible row would otherwise make the list follow it
     * (it keeps its place by the first row's key) and jump. True while a swap waits for its layout
     * or one was just made.
     */
    private fun settleSwaps(): Boolean {
        val info = list.layoutInfo
        val cur = info.visibleItemsInfo.firstOrNull { it.key == key } ?: return false
        if (cur.index != expectIndex) return true // last swap not laid out yet
        val centre = top + cur.size / 2f
        val next = info.visibleItemsInfo.firstOrNull { it.index == cur.index + 1 && it.index < before + rows.size }
        val prev = info.visibleItemsInfo.firstOrNull { it.index == cur.index - 1 && it.index >= before }
        val target = when {
            next != null && centre > next.offset + next.size / 2f -> next
            prev != null && centre < prev.offset + prev.size / 2f -> prev
            else -> return false
        }
        val first = list.firstVisibleItemIndex
        val firstOffset = list.firstVisibleItemScrollOffset
        rows = rows.moved(cur.index - before, target.index - before)
        list.requestScrollToItem(first, firstOffset)
        expectIndex = target.index
        tick(HapticFeedbackType.SegmentTick)
        return true
    }

    /**
     * Scroll by itself while the held row is within 64 dp of an edge, faster closer to it (at
     * most 14 dp a frame at 120 Hz, as fast at any other rate), until the first or the last place; asleep anywhere else. Each edge zone
     * is at most a third of the list's height: in a short list (landscape, about one row high) two
     * 64 dp zones would overlap and every drag would scroll up.
     */
    private fun edgeSpeed(): Float {
        val info = list.layoutInfo
        val start = info.viewportStartOffset + insetTop
        val end = info.viewportEndOffset - insetBottom
        val edgePx = minOf(edgeMaxPx, (end - start) / 3f).coerceAtLeast(1f)
        val top = top
        val bottom = top + size
        return when {
            top < start + edgePx -> {
                // In the first place already: what is above the rows needn't come into sight.
                if (before > 0 && info.visibleItemsInfo.any { it.key == key && it.index == before && it.offset >= top }) 0f
                else -maxSpeed * ((start + edgePx - top) / edgePx).coerceIn(0f, 1f)
            }
            bottom > end - edgePx -> maxSpeed * ((bottom - (end - edgePx)) / edgePx).coerceIn(0f, 1f)
            else -> 0f
        }
    }

    internal suspend fun scrollAtTheEdges() = kotlinx.coroutines.coroutineScope {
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
                    val y = fingerY
                    snapshotFlow { fingerY }.first { it != y }
                }
            }
        }
    }

    internal fun drop(row: T, reduce: Boolean, scope: kotlinx.coroutines.CoroutineScope) {
        val wasDragging = dragging
        dragging = false
        if (!wasDragging) {
            reset()
            onStill(row)
            return
        }
        val k = keyOf(row)
        val cur = list.layoutInfo.visibleItemsInfo.firstOrNull { it.key == k }
        offset = if (cur != null) top - cur.offset else 0f
        following = false
        tick(HapticFeedbackType.GestureEnd)
        scope.launch {
            var eased = false
            try {
                // Ease the row into its slot, then hand the new order on.
                if (!reduce) animate(offset, 0f, animationSpec = tween(Cp.ControlMs, easing = Cp.EaseOutSoft)) { v, _ -> offset = v }
                eased = true
            } finally {
                // Looked up only now: another list may have come while the row was easing (a save failed, the queue
                // changed), and in it the old place is another row's.
                val a = from.indexOfFirst { keyOf(it) == k }
                val b = rows.indexOfFirst { keyOf(it) == k }
                // Cancelled (the list left mid-drop): nothing is sent; the order stays as it was.
                reset()
                if (eased && a >= 0 && b >= 0 && a != b) onMove(row, a, b) else rows = from
            }
        }
    }
}

/**
 * [from]: the rows as they really are; they show ([RowDrag.rows]) once no row is held. [onMove] gets the row and
 * its places in it. [insetTop], [insetBottom]: what covers the list's ends, so it scrolls before that.
 */
@Composable
internal fun <T> rememberRowDrag(
    list: LazyListState,
    from: List<T>,
    keyOf: (T) -> String,
    before: Int = 0,
    insetTop: Dp = 0.dp,
    insetBottom: Dp = 0.dp,
    onStill: (T) -> Unit = {},
    /** Just before other rows take the place of [RowDrag.rows]. */
    onChange: (RowDrag<T>, List<T>) -> Unit = { _, _ -> },
    onMove: (row: T, from: Int, to: Int) -> Unit,
): RowDrag<T> {
    val haptic = LocalHapticFeedback.current
    val density = LocalDensity.current
    val drag = remember(list) { RowDrag(list, keyOf, before, from) }
    drag.liftedLayer = rememberGraphicsLayer()
    val still by rememberUpdatedState(onStill)
    val move by rememberUpdatedState(onMove)
    SideEffect {
        drag.from = from
        drag.onStill = { still(it) }
        drag.onMove = { row, a, b -> move(row, a, b) }
        drag.tick = haptic::performHapticFeedback
        with(density) {
            drag.insetTop = insetTop.toPx()
            drag.insetBottom = insetBottom.toPx()
            drag.edgeMaxPx = 64.dp.toPx()
            drag.maxSpeed = 14.dp.toPx()
        }
    }
    LaunchedEffect(from) {
        if (drag.key == null) {
            onChange(drag, from)
            drag.rows = from
        }
    }
    LaunchedEffect(drag, drag.dragging) { if (drag.dragging) drag.scrollAtTheEdges() }
    return drag
}

/** The list's side: the gesture, and the lifted row above everything the list draws. Put its own fades after this. */
@Composable
internal fun <T> Modifier.dragsRows(drag: RowDrag<T>, enabled: Boolean = true): Modifier {
    val reduce = LocalReduceMotion.current
    val scope = rememberCoroutineScope()
    val still by rememberUpdatedState(reduce)
    return this
        .then(
            if (!enabled) Modifier else Modifier.holdToDrag(
                rowAt = drag::rowAt, onHold = drag::hold, onDragStart = drag::startDrag, onMove = drag::moveTo,
                onRelease = { drag.drop(it, still, scope) }, onCancel = drag::cancel,
            ),
        )
        .onPlaced { drag.listAt = it.positionInRoot() }
        // The lifted row, after the list and its fade, clipped to the list.
        .drawWithContent {
            drawContent()
            val at = drag.liftedAt ?: return@drawWithContent
            clipRect { translate(at.x - drag.listAt.x, at.y - drag.listAt.y) { drawLayer(drag.liftedLayer) } }
        }
}

/**
 * One row of such a list: [content] gets the modifier for its root, how far it is lifted (0 to 1) and whether
 * it is frosted glass. [animated]: how a row that isn't held moves to another place.
 */
@Composable
internal fun <T> LazyItemScope.DragRow(
    drag: RowDrag<T>,
    key: String,
    glass: QueueGlass?,
    animated: LazyItemScope.() -> Modifier,
    content: @Composable (modifier: Modifier, lift: Float, frosted: Boolean) -> Unit,
) {
    val reduce = LocalReduceMotion.current
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    val held = drag.key == key
    val liftState = animateFloatAsState(if (held) 1f else 0f,
        if (liquid && !reduce) LiquidTokens.Motion.Lift else tween(if (reduce) 0 else Cp.ControlMs, easing = Cp.EaseOutSoft),
        label = "lift")
    val lift = liftState.value.coerceAtLeast(0f)
    // Frosted from the lift until it has eased out after the drop.
    val frosted = lift > 0f && (held || drag.lastKey == key)
    if (!held && lift == 0f && drag.lastKey == key) SideEffect { drag.lastKey = null }
    // Kept composed while held, even out of sight, so the gesture and its row stay.
    val pinnable = LocalPinnableContainer.current
    DisposableEffect(held, pinnable) {
        val handle = if (held) pinnable?.pin() else null
        onDispose { handle?.release() }
    }
    // Lifted (held, or settling after the drop): drawn by the list above its fade, not here.
    val lifted = held || frosted
    DisposableEffect(lifted) {
        onDispose { if (lifted) drag.liftedAt = null }
    }
    content(
        Modifier
            .then(
                if (!lifted) {
                    Modifier
                } else {
                    Modifier
                        .onPlaced { drag.liftedAt = it.positionInRoot() }
                        .drawWithContent { drag.liftedLayer.record { this@drawWithContent.drawContent() } }
                },
            )
            .then(if (held) Modifier.zIndex(1f) else animated())
            // What the held row blurs: the other rows (never itself).
            .then(if (glass != null && glass.sourcesOn && !frosted) Modifier.hazeSource(glass.haze, zIndex = 1f) else Modifier)
            .graphicsLayer { translationY = drag.shift(key) },
        lift, frosted,
    )
}

/** The held row's glass: its sources record only while a row is lifted or settling. */
@Composable
internal fun <T> HeldGlassSources(glass: QueueGlass?, drag: RowDrag<T>) {
    if (glass != null) {
        LaunchedEffect(glass, drag) {
            snapshotFlow { drag.key != null || drag.lastKey != null }.collect { glass.sourcesOn = it }
        }
    }
}

/**
 * What a row that can be lifted lies on: nothing at rest ([marked]: the quiet glass of the playing song), frosted
 * glass while it is held (1.6.7 §5): the rows and the cover behind it blurred, a little black, the glass fill and border.
 * [content] adds its paddings ([padH], [padV]) to the modifier it gets.
 */
@Composable
internal fun LiftedSurface(
    lift: Float,
    frosted: Boolean,
    glass: QueueGlass?,
    padH: Dp,
    padV: Dp,
    modifier: Modifier = Modifier,
    marked: Boolean = false,
    content: @Composable (Modifier) -> Unit,
) {
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    val reduce = LocalReduceMotion.current
    val shape = RoundedCornerShape(12.dp)
    fun surface(base: Modifier) = base
        .fillMaxWidth()
        .graphicsLayer {
            val s = if (liquid) 1f else 1f + 0.03f * lift
            scaleX = s; scaleY = s
        }
        // Blur off: more black instead of the blur.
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
        .then(if ((marked || lift > 0f) && !liquid) Modifier.glassPanel(shape, strong = true) else Modifier)
    if (!liquid) {
        content(surface(modifier))
        return
    }
    // Liquid: the row's surface reaches out to an equal 8 dp around the cover, so its corners are
    // concentric with the cover's. Drawn behind the row, so the layout and text never move.
    val liquidShape = RoundedCornerShape(LiquidGeometry.queueRowRadius)
    val outH = LiquidGeometry.queueCoverInset - padH
    val outV = LiquidGeometry.queueCoverInset - padV
    Box(modifier.fillMaxWidth().graphicsLayer {
        val scale = if (frosted && !reduce) 1f + .04f * lift else 1f
        scaleX = scale
        scaleY = scale
    }) {
        when {
            frosted -> Box(Modifier.matchParentSize().outset(outH, outV).graphicsLayer { alpha = lift.coerceIn(0f, 1f) }
                .liquidGlass(LiquidTokens.Piece.BarClear, glass?.haze, liquidShape, minFill = playerFill))
            marked -> Box(Modifier.matchParentSize().outset(outH, outV).glassPanel(liquidShape, strong = true))
        }
        content(surface(Modifier))
    }
}

/** The held row's blur radius (the app's blur is 28 dp; a row is small). */
private val HeldBlur = 24.dp

/**
 * The held row's black with Live glass blur off or before Android 12: no blur hides the rows
 * sliding under it, so it is dark enough that their text can't be read through it (its own title
 * stays at least 4.5:1 over a white-text row; 0.35 let them show through as double text).
 */
private const val HeldDimNoBlur = 0.75f

/**
 * The list's hold-and-drag. Hold a row without moving for the long-press time, then: let go →
 * [onRelease] without a drag; move → [onDragStart], [onMove] per movement, [onRelease] at the
 * end. Moving before the hold time is a normal scroll (nothing is consumed), and a quick tap
 * stays the row's tap. Once held, the events are taken before the rows and the list's scroll
 * see them. A gesture that ends any other way (the list leaves, the pointer is gone) is
 * [onCancel]led, always (finally).
 */
private fun <T> Modifier.holdToDrag(
    rowAt: (y: Float) -> T?,
    onHold: (T, y: Float) -> Unit,
    onDragStart: () -> Unit,
    onMove: (y: Float) -> Unit,
    onRelease: (T) -> Unit,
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
