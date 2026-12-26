package com.tonihk00.clearplay.ui.liquid

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.*
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.*
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.*
import kotlinx.coroutines.launch

internal val LocalLiquidBlur = staticCompositionLocalOf { false }
internal val LocalSurface = staticCompositionLocalOf<HazeState?> { null }

@Composable
internal fun surfaceHaze() = if (LocalLiquidBlur.current) rememberHazeState() else null

internal fun Modifier.surfaceSource(haze: HazeState?) = if (haze == null) this else hazeSource(haze)

/**
 * Keep the control outside its own input. Its measured height belongs to list padding. The page keeps it while it is
 * away: without it a page that comes back had its list too high in the first frame, and an album's cover on its way to
 * its tile there (motion 2) left from too low.
 */
@Composable
internal fun PinnedControl(pageHaze: HazeState? = null, header: @Composable () -> Unit, body: @Composable (Dp) -> Unit) {
    if (LocalLiquidMode.current == LiquidMode.Off) {
        header()
        body(0.dp)
        return
    }
    val haze = pageHaze ?: surfaceHaze()
    val density = LocalDensity.current
    var top by rememberSaveable { mutableFloatStateOf(0f) }
    Box(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().surfaceSource(haze)) { body(top.dp) }
        CompositionLocalProvider(LocalSurface provides haze) {
            Box(Modifier.onSizeChanged { top = with(density) { it.height.toDp() }.value }) { header() }
        }
    }
}

@Composable
internal fun GlassSegmented(
    count: Int,
    selected: Int,
    haze: HazeState?,
    modifier: Modifier = Modifier,
    piece: LiquidTokens.Piece = LiquidTokens.Piece.ThinRegular,
    performance: HazePerformanceMode? = null, // null = the usual quality; the Library tabs work at the dock's and the mini player's
    item: @Composable (Int) -> Unit,
) {
    val reduce = LocalReduceMotion.current
    val widths = remember(count) { mutableStateListOf<Int>().apply { repeat(count) { add(0) } } }
    val scroll = rememberScrollState()
    var offset = 0
    for (i in 0 until minOf(selected, widths.size)) offset += widths[i]
    val start = offset
    val width = widths.getOrNull(selected) ?: 0
    val x = remember { Animatable(0f) }
    val span = remember { Animatable(0f) }
    var viewport by remember { mutableIntStateOf(0) }
    LaunchedEffect(start, width, viewport, reduce) {
        if (width == 0) {
            span.snapTo(0f)
            return@LaunchedEffect
        }
        val destination = (start + (width - viewport) / 2).coerceIn(0, scroll.maxValue)
        if (reduce || span.value == 0f) {
            x.snapTo(start.toFloat())
            span.snapTo(width.toFloat())
            scroll.scrollTo(destination)
        } else {
            launch { x.animateTo(start.toFloat(), LiquidTokens.Motion.Snap) }
            launch { span.animateTo(width.toFloat(), LiquidTokens.Motion.Snap) }
            // Not when there is nowhere to go: a tap during any scroll only stops the scroll and is lost.
            if (scroll.value != destination) scroll.animateScrollTo(destination)
        }
    }
    Box(modifier.liquidGlass(piece, haze, CircleShape, performance = performance).padding(4.dp)) {
        Row(Modifier.onSizeChanged { viewport = it.width }.horizontalScroll(scroll).selectableGroup().drawBehind {
            if (span.value <= 0f) return@drawBehind
            val stretch = if (reduce) 0f else TabSnap.stretch(x.velocity / span.value)
            val w = (span.value * (1f + stretch)).coerceAtMost(size.width)
            val h = minOf(w, size.height * (1f - stretch / 2))
            val left = (x.value + (span.value - w) / 2).coerceIn(0f, size.width - w)
            val physical = if (layoutDirection == LayoutDirection.Rtl) size.width - w - left else left
            drawRoundRect(LiquidTokens.active, Offset(physical, (size.height - h) / 2), Size(w, h), CornerRadius(h / 2))
        }, verticalAlignment = Alignment.CenterVertically) {
            repeat(count) { i -> Box(Modifier.onSizeChanged { widths[i] = it.width }) { item(i) } }
        }
    }
}

@Composable
internal fun LibrarySegments(tabs: List<String>, selected: Int, select: (Int) -> Unit) {
    GlassSegmented(tabs.size, selected, LocalSurface.current,
        Modifier.padding(horizontal = 12.dp).padding(bottom = 8.dp), LiquidTokens.Piece.LibraryThin, HazePerformanceMode.Performance) { i ->
        Box(Modifier.clip(CircleShape).selectable(i == selected, role = Role.Tab, onClick = { select(i) })
            .heightIn(min = 48.dp).padding(horizontal = 16.dp), contentAlignment = Alignment.Center) {
            Text(tabs[i], overflow = androidx.compose.ui.text.style.TextOverflow.Clip, style = MaterialTheme.typography.titleSmall, maxLines = 1,
                color = if (i == selected) Cp.TextStrong else Cp.TextStrong.copy(alpha = .84f))
        }
    }
}
