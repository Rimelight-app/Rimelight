package com.tonihk00.clearplay.ui.player

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.MutableLongState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.focusable
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.player.PlaybackTiming
import com.tonihk00.clearplay.ui.components.formatDuration
import com.tonihk00.clearplay.ui.theme.Cp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.flowOf
import kotlin.math.roundToInt

/**
 * Polls the player position only while it is shown (app on screen, [shown]) and playing, so nothing
 * else recomposes on progress ticks (the desktop's old player-bar bug). [timing]: read again at once
 * on every seek or start, also while paused.
 */
@Composable
fun rememberPosition(
    position: () -> Long, playing: Boolean, key: Any?, intervalMs: Long = 250,
    timing: StateFlow<PlaybackTiming>? = null, shown: Boolean = true,
): MutableLongState {
    val posState = remember(key) { mutableLongStateOf(position()) }
    var pos by posState
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    // Shown again: the position now, before the first frame of it.
    DisposableEffect(shown) {
        if (shown) pos = position()
        onDispose { }
    }
    LaunchedEffect(playing, key, lifecycle, timing, shown) {
        if (!shown) return@LaunchedEffect
        pos = position()
        if (!playing && timing == null) return@LaunchedEffect
        // Only while the app is on screen. In the background [playing] is the last value the
        // screen saw (AppRoot stops collecting the player state there), so after a pause in the
        // background this kept waking the phone 4 times a second for nothing. Back on screen it
        // reads the position at once.
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            (timing ?: flowOf(null)).collectLatest {
                pos = position()
                while (playing) {
                    delay(intervalMs)
                    pos = position()
                }
            }
        }
    }
    return posState
}

/**
 * Thin white track with a grab-to-seek area, elapsed and total time underneath. The position is
 * read where it's drawn: each 250 ms tick redraws only the track (its own layer) and, once a
 * second, the elapsed time; nothing else in the full player recomposes or re-records.
 *
 * [songKey] names this playing of the song: when another starts under the finger, the drag is over
 * and seeks nothing. The finger's area is 48 dp high, more than the 24 dp the track takes up.
 * TalkBack hears it as a slider with the times; the arrow keys move it by [KEY_STEP_MS].
 */
@Composable
fun SeekBar(position: () -> Long, durationMs: Long, playing: Boolean, songKey: Any?, onSeek: (Long) -> Unit, modifier: Modifier = Modifier, timing: StateFlow<PlaybackTiming>? = null) =
    PlaybackDirection { SeekBarContent(position, durationMs, playing, songKey, onSeek, modifier, timing) }

/** Playing runs left to right in every language: the bar, its times and the skip arrows never mirror. */
@Composable
internal fun PlaybackDirection(content: @Composable () -> Unit) =
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr, content = content)

@Composable
private fun SeekBarContent(position: () -> Long, durationMs: Long, playing: Boolean, songKey: Any?, onSeek: (Long) -> Unit, modifier: Modifier, timing: StateFlow<PlaybackTiming>?) {
    val pos = rememberPosition(position, playing, songKey, timing = timing)
    var dragging by remember(songKey, durationMs) { mutableStateOf(false) }
    var dragFrac by remember(songKey, durationMs) { mutableFloatStateOf(0f) }
    val seek by rememberUpdatedState(onSeek)
    fun frac() = if (dragging) dragFrac else if (durationMs > 0) (pos.longValue.toFloat() / durationMs).coerceIn(0f, 1f) else 0f
    fun seekTo(ms: Long) {
        if (durationMs <= 0) return
        val to = ms.coerceIn(0, durationMs)
        // Shown at once: the player's own answer comes with the next tick.
        pos.longValue = to
        seek(to)
    }
    // Read while drawing only: growing under the finger redraws the track, it doesn't lay it out again.
    val thickness = animateDpAsState(if (dragging) 6.dp else 4.dp, tween(Cp.ControlMs), label = "thick")
    // What accessibility reads: a value every so often, not on each tick (a focused slider is read out when it changes).
    val spoken by remember(songKey, durationMs, pos) { derivedStateOf { pos.longValue / SPOKEN_STEP_MS } }

    Column(modifier) {
        Box(
            Modifier.fillMaxWidth().height(24.dp).wrapContentHeight(unbounded = true).height(48.dp)
                .then(
                    if (durationMs <= 0) Modifier.semantics { contentDescription = "Song position"; disabled() }
                    else Modifier
                        .semantics {
                            contentDescription = "Song position"
                            val at = (spoken * SPOKEN_STEP_MS).coerceIn(0, durationMs)
                            stateDescription = "${formatDuration((at / 1000).toInt())} of ${formatDuration((durationMs / 1000).toInt())}"
                            progressBarRangeInfo = ProgressBarRangeInfo(at.toFloat(), 0f..durationMs.toFloat())
                            setProgress { seekTo(it.toLong()); true }
                        }
                        .onKeyEvent { e ->
                            val step = when (e.key) {
                                Key.DirectionLeft -> -KEY_STEP_MS
                                Key.DirectionRight -> KEY_STEP_MS
                                else -> return@onKeyEvent false
                            }
                            if (e.type == KeyEventType.KeyDown) seekTo(position() + step)
                            true
                        }
                        .focusable(),
                )
                .pointerInput(songKey, durationMs) {
                    detectTapGestures { o -> seekTo((o.x / size.width * durationMs).toLong()) }
                }
                .pointerInput(songKey, durationMs) {
                    if (durationMs <= 0) return@pointerInput
                    detectHorizontalDragGestures(
                        onDragStart = { o -> dragging = true; dragFrac = (o.x / size.width).coerceIn(0f, 1f) },
                        onDragEnd = { seekTo((dragFrac * durationMs).toLong()); dragging = false },
                        onDragCancel = { dragging = false },
                    ) { change, _ -> dragFrac = (change.position.x / size.width).coerceIn(0f, 1f) }
                },
            contentAlignment = Alignment.Center,
        ) {
            Canvas(Modifier.fillMaxWidth().height(24.dp).graphicsLayer()) {
                val frac = frac()
                val high = thickness.value.roundToPx().toFloat()
                val top = ((size.height - high) / 2).roundToInt().toFloat()
                val r = CornerRadius(high / 2)
                drawRoundRect(Color.White.copy(alpha = 0.22f), Offset(0f, top), Size(size.width, high), r)
                drawRoundRect(Color.White, Offset(0f, top), Size(size.width * frac, high), r)
                if (dragging) drawCircle(Color.White, high * 1.4f, Offset(size.width * frac, top + high / 2))
            }
        }
        Row(Modifier.fillMaxWidth().clearAndSetSemantics { }) {
            ElapsedText({ ((if (dragging) (dragFrac * durationMs).toLong() else pos.longValue) / 1000).toInt() }, Modifier.weight(1f))
            Text(formatDuration((durationMs / 1000).toInt()), style = MaterialTheme.typography.labelMedium, color = Cp.TextFaint)
        }
    }
}

private const val KEY_STEP_MS = 5_000L
private const val SPOKEN_STEP_MS = 15_000L

/** The elapsed time: recomposes (in its own small layer) only when the second changes. */
@Composable
private fun ElapsedText(seconds: () -> Int, modifier: Modifier = Modifier) {
    val current by rememberUpdatedState(seconds) // the next song's position is another state
    val secs by remember { derivedStateOf { current() } }
    Text(formatDuration(secs), style = MaterialTheme.typography.labelMedium, color = Cp.TextFaint, modifier = modifier.graphicsLayer())
}

/** Hairline progress for the mini player. */
@Composable
fun MiniProgress(position: () -> Long, durationMs: Long, playing: Boolean, songKey: Any?, modifier: Modifier = Modifier, timing: StateFlow<PlaybackTiming>? = null, shown: Boolean = true) {
    val pos = rememberPosition(position, playing, songKey, intervalMs = 1000, timing = timing, shown = shown)
    Canvas(modifier.fillMaxWidth().height(2.dp).graphicsLayer()) {
        val frac = if (durationMs > 0) (pos.value.toFloat() / durationMs).coerceIn(0f, 1f) else 0f
        drawRect(Color.White.copy(alpha = 0.12f))
        drawRect(Color.White.copy(alpha = 0.85f), size = Size(size.width * frac, size.height))
    }
}
