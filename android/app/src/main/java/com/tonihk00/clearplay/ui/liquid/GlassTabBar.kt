package com.tonihk00.clearplay.ui.liquid

import android.os.Build
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.Interaction
import androidx.compose.foundation.interaction.InteractionSource
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.channels.BufferOverflow
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.*
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.liquid.LiquidTokens.Motion
import com.tonihk00.clearplay.ui.liquid.LiquidTokens.Piece
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.HazePerformanceMode
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlin.math.abs

@Stable
internal class TabBarState(initial: Int, private val scope: CoroutineScope, val reduce: Boolean) {
    val position = Animatable(initial.toFloat())
    val stretch = Animatable(0f)
    val press = Animatable(0f)
    // The glass node attaches on the first positive spring frame, after DOWN.
    private val presses = MutableSharedFlow<Interaction>(replay = 1, extraBufferCapacity = 8,
        onBufferOverflow = BufferOverflow.DROP_OLDEST)
    val interactionSource = object : InteractionSource {
        override val interactions = presses
    }
    var dragging = false
    var target = initial
    private var dragOffset by mutableFloatStateOf(0f)
    private var anchor = initial.toFloat()
    private var idleStretch: Job? = null
    private var moves = 0
    private fun displayedPosition() = position.value + dragOffset

    private var travel: Job? = null
    private var growth: Job? = null
    private var speed: Job? = null
    private var finger: PressInteraction.Press? = null
    private var speedTarget = 0f

    fun lens(width: Float, rtl: Boolean) =
        TabSnap.bounds(width, displayedPosition(), press.value, stretch.value, rtl)

    private fun grow(to: Float) {
        val carried = press.velocity
        growth?.cancel()
        growth = scope.launch { press.animateTo(to, Motion.Press, initialVelocity = carried) }
    }

    private fun speed(to: Float) {
        if (to == speedTarget) return
        speedTarget = to
        val carried = stretch.velocity
        speed?.cancel()
        speed = scope.launch { stretch.animateTo(to, Motion.Press, initialVelocity = carried) }
    }

    fun down(point: Offset, grab: Float? = null) {
        val carried = position.velocity
        val catching = position.isRunning && !reduce
        anchor = if (catching && grab != null) TabSnap.magnetic(grab) else position.value
        travel?.cancel()
        if (catching) {
            // Let residual motion decay under the finger. Pointer displacement is
            // added directly, so reversing never restarts this spring.
            travel = scope.launch { position.animateTo(anchor, Motion.DockSnap, initialVelocity = carried) }
            speed(0f)
        }
        finger = PressInteraction.Press(point).also { presses.tryEmit(it) }
        if (!reduce) grow(1f)
    }

    fun preview(raw: Float, velocity: Float = 0f, tick: () -> Unit) {
        dragging = true
        val next = TabSnap.withHysteresis(raw, target)
        if (!reduce) {
            dragOffset = TabSnap.magnetic(raw) - anchor
            val wanted = TabSnap.stretch(TabSnap.lensVelocity(raw, velocity) + position.velocity)
            if (abs(wanted - speedTarget) > .025f) speed(wanted)
            // A stationary finger sends no more MOVE events: relax after 64 ms without one. Counted on
            // the coroutine's own clock (not SystemClock), checked once a frame while stretched.
            moves++
            if (speedTarget > 0f && idleStretch?.isActive != true) {
                idleStretch = scope.launch {
                    var quiet = 0L
                    var seen = moves
                    while (quiet < 64L) {
                        delay(16L)
                        if (moves == seen) quiet += 16L else { quiet = 0L; seen = moves }
                    }
                    speed(0f)
                }
            }
        }
        if (next != target) {
            tick()
            if (reduce) move(next, 0f, preview = true) else target = next
        }
    }

    fun release(index: Int, velocity: Float, pulse: Boolean, cancel: Boolean = false) {
        finger?.let { presses.tryEmit(if (cancel) PressInteraction.Cancel(it) else PressInteraction.Release(it)) }
        finger = null
        val wasDragging = dragging
        dragging = false
        idleStretch?.cancel()
        move(index, velocity + position.velocity, preview = pulse, shrinkAt = if (wasDragging) .6f else 1f)
        if (pulse && !reduce) {
            val carried = press.velocity
            growth?.cancel()
            growth = scope.launch {
                press.animateTo(-.353f, Motion.Press, initialVelocity = carried)
                press.animateTo(0f, Motion.Press)
            }
        }
    }

    fun external(index: Int) {
        if (index != target && finger == null) move(index, position.velocity)
    }

    private fun move(index: Int, velocity: Float, preview: Boolean = false, shrinkAt: Float = 0f) {
        target = index
        travel?.cancel()
        travel = scope.launch {
            val end = index.toFloat()
            if (reduce) {
                position.snapTo(end)
                return@launch
            }
            if (dragOffset != 0f) {
                position.snapTo(displayedPosition())
                dragOffset = 0f
            }
            val distance = abs(position.value - end)
            var shrink = !preview
            position.animateTo(end, Motion.DockSnap, initialVelocity = velocity) {
                val nextSpeed = TabSnap.stretch(this.velocity)
                if (abs(nextSpeed - speedTarget) > .025f) speed(nextSpeed)
                if (shrink && abs(value - end) <= distance * (1f - shrinkAt)) {
                    shrink = false
                    grow(0f)
                }
            }
            speed(0f)
            if (shrink) grow(0f)
        }
    }
}

@Composable
internal fun GlassTabBar(
    selectedIndex: Int,
    haze: HazeState?,
    onTab: (Int) -> Unit,
    label: @Composable (Int) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val reduce = LocalReduceMotion.current
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    val haptic = LocalHapticFeedback.current
    val state = remember(reduce, rtl) { TabBarState(selectedIndex, scope, reduce) }
    val current by rememberUpdatedState(selectedIndex)
    val navigate by rememberUpdatedState(onTab)
    LaunchedEffect(selectedIndex, state) { state.external(selectedIndex) }
    fun select(index: Int, velocity: Float, dragged: Boolean) {
        state.release(index, velocity, pulse = !dragged && index == current)
        if (!dragged || index != current) navigate(index)
    }
    BoxWithConstraints(
        Modifier.fillMaxWidth().height(TabSnap.barHeight.dp)
            .liquidGlass(Piece.BarRegular, haze, CircleShape, page = true,
                performance = HazePerformanceMode.Performance)
            .selectableGroup()
            .pointerInput(state) {
                awaitEachGesture {
                    val down = awaitFirstDown()
                    val width = size.width.toFloat()
                    val tracker = VelocityTracker()
                    tracker.addPosition(down.uptimeMillis, down.position)
                    val bounds = state.lens(width / density, rtl)
                    val x = ((down.position.x - bounds.x * density) / (bounds.width * density) + .5f)
                    state.down(Offset(x.coerceIn(0f, 1f) * bounds.width * density,
                        (down.position.y - bounds.inset * density).coerceIn(0f, bounds.height * density)),
                        grab = if (x in 0f..1f) TabSnap.raw(down.position.x, width, rtl) else null)
                    var previousRaw = TabSnap.raw(down.position.x, width, rtl)
                    var previousTime = down.uptimeMillis
                    val motion = TabSnap.RecentMotion()
                    motion.add(down.uptimeMillis, down.position.x)
                    var finished = false
                    try {
                        while (true) {
                            val event = awaitPointerEvent()
                            val p = event.changes.singleOrNull() ?: break
                            if (p.id != down.id || p.isConsumed) break
                            tracker.addPosition(p.uptimeMillis, p.position)
                            motion.add(p.uptimeMillis, p.position.x)
                            val delta = p.position - down.position
                            if (!state.dragging && abs(delta.y) > viewConfiguration.touchSlop &&
                                abs(delta.y) > abs(delta.x)) break
                            val raw = TabSnap.raw(p.position.x, width, rtl)
                            if (state.dragging || abs(delta.x) > viewConfiguration.touchSlop) {
                                val dt = p.uptimeMillis - previousTime
                                val speed = if (dt > 0) (raw - previousRaw) * 1000f / dt else 0f
                                state.preview(raw, speed) {
                                    haptic.performHapticFeedback(if (Build.VERSION.SDK_INT >= 34)
                                        HapticFeedbackType.SegmentFrequentTick else HapticFeedbackType.TextHandleMove)
                                }
                                p.consume()
                            }
                            previousRaw = raw
                            previousTime = p.uptimeMillis
                            if (!p.pressed) {
                                val drag = state.dragging
                                val v = if (drag) {
                                    val px = TabSnap.releaseVelocity(tracker.calculateVelocity().x, motion.delta())
                                    px * (if (rtl) -4f else 4f) / width
                                } else 0f
                                p.consume()
                                finished = true
                                val index = if (drag) TabSnap.projectFling(raw, v) else TabSnap.nearest(raw)
                                val edgeFactor = when {
                                    raw <= -.25f || raw >= 3.25f -> 0f
                                    raw !in 0f..3f -> .3f
                                    else -> 1f
                                }
                                select(index, TabSnap.lensVelocity(raw, v * edgeFactor), drag)
                                break
                            }
                        }
                    } finally {
                        if (!finished) state.release(current, 0f, pulse = false, cancel = true)
                    }
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        val width = maxWidth.value
        // A non-uniform layer scale would turn the circular glass caps into ellipses.
        // Keep the host fixed. Only the lens child changes size on deformation.
        fun Modifier.transform(lens: Boolean) = fillMaxSize().layout { measurable, constraints ->
            val w = constraints.maxWidth
            val h = constraints.maxHeight
            val shape = TabSnap.bounds(width, 0f, state.press.value, state.stretch.value, false)
            val child = measurable.measure(Constraints.fixed(
                shape.width.dp.roundToPx().coerceIn(0, w),
                shape.height.dp.roundToPx().coerceIn(0, h),
            ))
            layout(w, h) {
                child.placeWithLayer(0, 0) {
                    translationX = state.lens(width, rtl).x * density - size.width / 2
                    translationY = (h - size.height) / 2
                    val progress = (state.press.value * 3f).coerceIn(0f, 1f)
                    alpha = if (lens) progress else 1f - progress
                }
            }
        }
        Box(Modifier.transform(false).background(LiquidTokens.active, CircleShape))
        // Always composed, invisible at rest (alpha follows the press). Creating the glass on
        // press and dropping it on settle cost one 16–27 ms render frame plus a long UI frame each
        // time on the Moto, which was most of the drag's P99.
        // Hidden (alpha 0) while not pressed: while the page moves there is nothing to show, so its
        // glass isn't drawn (it re-sampled the moving page on every frame); at rest it is, so a press
        // finds its layer ready.
        val pageMotion = LocalPageMotion.current
        Box(Modifier.transform(true).drawWithContent { if (state.press.value > 0f || pageMotion?.moving != true) drawContent() }
            .liquidGlass(Piece.BarClear, haze, CircleShape, page = true,
            interaction = state.interactionSource, shadows = false, performance = HazePerformanceMode.Performance))
        Row(Modifier.fillMaxSize().drawWithCache {
            val path = Path()
            onDrawWithContent {
                if (state.press.value <= 0f) {
                    drawContent()
                } else {
                    val b = state.lens(width, rtl)
                    val pivot = Offset(b.x * density, size.height / 2)
                    val halfWidth = b.width.dp.roundToPx() / 2f
                    val radius = b.height.dp.roundToPx() / 2f
                    path.rewind()
                    path.addRoundRect(RoundRect(Rect(pivot.x - halfWidth, pivot.y - radius, pivot.x + halfWidth, pivot.y + radius), CornerRadius(radius)))
                    clipPath(path, ClipOp.Difference) { this@onDrawWithContent.drawContent() }
                    clipPath(path) {
                        scale(1f + .14f * state.press.value.coerceIn(0f, 1f), pivot) { this@onDrawWithContent.drawContent() }
                    }
                }
            }
        }) {
            repeat(4) { i ->
                Box(Modifier.weight(1f).fillMaxHeight().semantics(mergeDescendants = true) {
                    role = Role.Tab
                    selected = i == selectedIndex
                    onClick { select(i, 0f, false); true }
                }.graphicsLayer {
                    val center = state.lens(width, rtl).x * 4f / width - .5f
                    val distance = abs(center - (if (rtl) 3 - i else i)).coerceAtMost(1f)
                    alpha = .96f - .48f * distance
                }, contentAlignment = Alignment.Center) { label(i) }
            }
        }
    }
}
