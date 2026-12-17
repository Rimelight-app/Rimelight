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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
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
    // A discrete target change would flip the lean by .22 tabs in one frame.
    // Follow the spring through the crossing and keep the same lean at rest.
    private var dragRaw by mutableFloatStateOf(Float.NaN)
    private fun displayedPosition(): Float {
        val x = position.value
        val raw = dragRaw
        return if (raw.isNaN()) x else x + TabSnap.lean(raw, x)
    }
    private var travel: Job? = null
    private var growth: Job? = null
    private var speed: Job? = null
    private var finger: PressInteraction.Press? = null
    private var speedTarget = 0f

    fun lens(width: Float, rtl: Boolean) =
        TabSnap.bounds(width, displayedPosition(), press.value, stretch.value, rtl)

    private fun grow(to: Float) {
        growth?.cancel()
        growth = scope.launch { press.animateTo(to, Motion.Press) }
    }

    private fun speed(to: Float) {
        if (to == speedTarget) return
        speedTarget = to
        speed?.cancel()
        speed = scope.launch { stretch.animateTo(to, Motion.Press) }
    }

    fun down(point: Offset) {
        travel?.cancel()
        finger = PressInteraction.Press(point).also { presses.tryEmit(it) }
        if (!reduce) grow(1f)
    }

    fun preview(raw: Float, tick: () -> Unit) {
        dragging = true
        val next = TabSnap.withHysteresis(raw, target)
        if (!reduce) dragRaw = raw
        if (next != target) {
            tick()
            move(next, position.velocity, preview = true)
        }
    }

    fun release(index: Int, velocity: Float, pulse: Boolean, cancel: Boolean = false) {
        finger?.let { presses.tryEmit(if (cancel) PressInteraction.Cancel(it) else PressInteraction.Release(it)) }
        finger = null
        val wasDragging = dragging
        dragging = false
        move(index, velocity, preview = pulse, shrinkAt = if (wasDragging) .6f else 1f)
        if (pulse && !reduce) {
            growth?.cancel()
            growth = scope.launch {
                press.animateTo(-.353f, Motion.Press)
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
            if (!dragging && !dragRaw.isNaN()) {
                position.snapTo(displayedPosition())
                dragRaw = Float.NaN
            }
            val distance = abs(position.value - end)
            var shrink = !preview
            position.animateTo(end, Motion.Snap, initialVelocity = velocity) {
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
        Modifier.fillMaxWidth().height(62.dp)
            .liquidGlass(Piece.BarRegular, haze, CircleShape, page = true,
                performance = HazePerformanceMode.Performance)
            .selectableGroup()
            .pointerInput(state) {
                awaitEachGesture {
                    val down = awaitFirstDown()
                    val width = size.width.toFloat()
                    val tracker = VelocityTracker()
                    tracker.addPosition(down.uptimeMillis, down.position)
                    val localWidth = width / 4f - 4.dp.toPx()
                    val bounds = state.lens(width / density, rtl)
                    val x = ((down.position.x - bounds.x * density) / (bounds.width * density) + .5f)
                    state.down(Offset(x.coerceIn(0f, 1f) * localWidth,
                        (down.position.y - 8.dp.toPx()).coerceIn(0f, 46.dp.toPx())))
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
                                state.preview(raw) {
                                    haptic.performHapticFeedback(if (Build.VERSION.SDK_INT >= 34)
                                        HapticFeedbackType.SegmentFrequentTick else HapticFeedbackType.TextHandleMove)
                                }
                                p.consume()
                            }
                            if (!p.pressed) {
                                val drag = state.dragging
                                val v = if (drag) {
                                    val px = TabSnap.releaseVelocity(tracker.calculateVelocity().x, motion.delta())
                                    px * (if (rtl) -4f else 4f) / width
                                } else 0f
                                p.consume()
                                finished = true
                                select(if (drag) TabSnap.projectFling(raw, v) else TabSnap.nearest(raw), v, drag)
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
        val chip = Modifier.width((maxWidth / 4 - 4.dp).coerceAtLeast(1.dp)).height(46.dp)
        fun Modifier.transform(lens: Boolean) = graphicsLayer {
            val bounds = state.lens(width, rtl)
            translationX = (bounds.x - width / 2) * density
            scaleX = bounds.width * density / size.width
            scaleY = bounds.height * density / size.height
            val progress = (state.press.value * 3f).coerceIn(0f, 1f)
            alpha = if (lens) progress else 1f - progress
        }
        Box(chip.transform(false).background(LiquidTokens.active, CircleShape))
        val active by remember(state) { derivedStateOf { state.press.value > 0f } }
        if (active) {
            Box(chip.transform(true).liquidGlass(Piece.BarClear, haze, CircleShape, page = true,
                interaction = state.interactionSource, shadows = false, frosted = true))
        }
        Row(Modifier.fillMaxSize().drawWithCache {
            val path = Path()
            onDrawWithContent {
                if (state.press.value <= 0f) {
                    drawContent()
                } else {
                    val b = state.lens(width, rtl)
                    val pivot = Offset(b.x * density, size.height / 2)
                    val mask = Rect(pivot, b.width * density / 2f)
                    val top = pivot.y - b.height * density / 2f
                    path.rewind()
                    path.addRoundRect(RoundRect(Rect(mask.left, top, mask.right, size.height - top), CornerRadius(b.height * density / 2f)))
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
