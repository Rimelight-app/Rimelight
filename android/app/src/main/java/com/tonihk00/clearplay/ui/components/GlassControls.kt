package com.tonihk00.clearplay.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.theme.Cp
import kotlin.math.roundToInt

/**
 * The glass slider (1.6.6 §9, the widget editor's opacity): a glassPanel track, the part up to the value in the
 * app's white, a white thumb. Drag or tap; TalkBack reads "[label], 82 percent" and can set it.
 */
@Composable
fun GlassSlider(value: Int, range: IntRange, label: String, modifier: Modifier = Modifier, onChange: (Int) -> Unit) {
    val change by rememberUpdatedState(onChange)
    val span = (range.last - range.first).coerceAtLeast(1)
    val v = value.coerceIn(range)
    BoxWithConstraints(
        modifier.fillMaxWidth().height(36.dp)
            .semantics(mergeDescendants = true) {
                contentDescription = label
                stateDescription = "$v percent"
                progressBarRangeInfo = ProgressBarRangeInfo(v.toFloat(), range.first.toFloat()..range.last.toFloat())
                setProgress { t -> change(t.roundToInt().coerceIn(range)); true }
            },
        contentAlignment = Alignment.CenterStart,
    ) {
        val thumb = 22.dp
        val widthPx = with(LocalDensity.current) { (maxWidth - thumb).toPx() }.coerceAtLeast(1f)
        val thumbPx = with(LocalDensity.current) { thumb.toPx() }
        fun at(x: Float): Int = (range.first + ((x - thumbPx / 2) / widthPx).coerceIn(0f, 1f) * span).roundToInt()
        val frac = (v - range.first) / span.toFloat()
        val touch = Modifier.pointerInput(range) {
            detectTapGestures { change(at(it.x)) }
        }.pointerInput(range) {
            detectHorizontalDragGestures { c, _ -> change(at(c.position.x)) }
        }
        Box(Modifier.matchParentSize().then(touch))
        // The track: glass, 8 dp high, round.
        Box(Modifier.fillMaxWidth().padding(horizontal = thumb / 2).height(8.dp).glassPanel(CircleShape, strong = true))
        Box(Modifier.padding(start = thumb / 2).width((maxWidth - thumb) * frac).height(8.dp).clip(CircleShape).background(Cp.Primary.copy(alpha = 0.85f)))
        Box(
            Modifier.offset(x = (maxWidth - thumb) * frac).size(thumb).clip(CircleShape).background(Cp.Primary)
                .border(1.dp, Cp.GlassStroke, CircleShape),
        )
    }
}

/**
 * The glass preview frame (1.6.6 §9): a strong glass panel, 24 dp round, that holds a live preview centred,
 * with room around it (the widget editor's top and the Widget page's "None placed" panel).
 */
@Composable
fun GlassPreviewFrame(modifier: Modifier = Modifier, padding: Dp = 18.dp, content: @Composable BoxScope.() -> Unit) {
    Box(
        modifier.fillMaxWidth().glassPanel(RoundedCornerShape(24.dp), strong = true).padding(padding),
        contentAlignment = Alignment.Center,
        content = content,
    )
}
