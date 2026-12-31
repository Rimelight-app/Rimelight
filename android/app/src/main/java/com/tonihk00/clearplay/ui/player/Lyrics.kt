package com.tonihk00.clearplay.ui.player

import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.ui.Alignment
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.runtime.derivedStateOf
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.cueAt
import com.tonihk00.clearplay.data.api.inTimeOrder
import com.tonihk00.clearplay.data.api.shownLine
import com.tonihk00.clearplay.player.PlaybackTiming
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.FrameRateCategory
import androidx.compose.ui.preferredFrameRate
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.isActive

/** Soft fade at the top and bottom edges (the desktop's lyrics mask). */
fun Modifier.edgeFade(top: Float = 0.12f, bottom: Float = 0.18f) = this
    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
    .drawWithContent {
        drawContent()
        drawRect(
            Brush.verticalGradient(
                0f to Color.Transparent, top to Color.Black, (1f - bottom) to Color.Black, 1f to Color.Transparent,
            ),
            blendMode = BlendMode.DstIn,
        )
    }

@Composable
fun LyricsView(
    lyrics: Lyrics, position: () -> Long, playing: Boolean, onSeek: (Long) -> Unit, modifier: Modifier = Modifier,
    songKey: Any? = null, fixedPositionMs: Long? = null, timing: StateFlow<PlaybackTiming>? = null, live: Boolean = true,
    words: Boolean = true, delayMs: Int = 0,
) {
    if (lyrics.synced) {
        SyncedLyrics(lyrics.lines, position, playing, onSeek, modifier, songKey, fixedPositionMs, timing, live, words, delayMs)
    } else {
        Column(modifier.fillMaxSize().edgeFade().verticalScroll(rememberScrollState()).padding(vertical = 40.dp)) {
            lyrics.lines.forEach {
                Text(
                    it.text.ifBlank { " " },
                    style = MaterialTheme.typography.titleLarge.copy(fontSize = 21.sp, lineHeight = 30.sp),
                    color = Cp.TextSoft,
                )
            }
        }
    }
}

/**
 * Synced lyrics that glide, ported from the desktop SmoothLyrics, with its timing: a line changes
 * at its own timestamp, the column travels for as long as the time to the next line allows, and the
 * lines change size and brightness faster than that. Everything is read at draw time, so a line
 * change never recomposes or re-measures text; no offscreen mask either. Dragging lets you look
 * around; the next line, or 2.5 s, brings the column back.
 *
 * [timing]: the player's word on every seek, start, stop and speed change (a preview or test without
 * one follows [playing]). [live]: false while the lyrics are on their way out or covered: they keep
 * their last picture and nothing waits for the next line.
 *
 * Lines with word times (1.8.2) light up word by word while they are sung ([LyricWords]); [words] false:
 * every line as a whole. [delayMs]: the listener's correction, later when positive. It moves what is shown at a
 * position, and where a tap on a line seeks to, never the playback.
 */
@Composable
fun SyncedLyrics(
    lines: List<LyricLine>,
    position: () -> Long,
    playing: Boolean,
    onSeek: (Long) -> Unit,
    modifier: Modifier = Modifier,
    songKey: Any? = null,
    fixedPositionMs: Long? = null,
    timing: StateFlow<PlaybackTiming>? = null,
    live: Boolean = true,
    words: Boolean = true,
    delayMs: Int = 0,
    /** False: only to look at, no finger moves it and a tap seeks nowhere. */
    browse: Boolean = true,
) {
    val reduce by rememberUpdatedState(LocalReduceMotion.current)
    val delay by rememberUpdatedState(delayMs.toLong())
    val byWord by rememberUpdatedState(words)
    val playerNow by rememberUpdatedState(position)
    val now = remember { { playerNow() - delay } }
    val seekTo by rememberUpdatedState(onSeek)
    fun seek(lineMs: Long) = seekTo((lineMs + delay).coerceAtLeast(0))
    val cues = remember(lines) { inTimeOrder(lines).map(::shownLine) }
    val n = cues.size
    val scope = rememberCoroutineScope()
    // The same lines whose words became known (the server's answer after the saved copy) stay where they are.
    val shape = remember(cues) { cues.map { it.timeMs to it.text } }
    val motion = remember(shape, songKey) {
        LyricMotion(n, scope).also { it.start(cueAt(cues, fixedPositionMs ?: (position() - delayMs)).index) }
    }
    val layouts = remember(motion) { arrayOfNulls<androidx.compose.ui.text.TextLayoutResult>(n) }
    // The same functions at every composition: a new one would have its text measured again.
    val onLayout = remember(motion) { List(n) { i -> { l: androidx.compose.ui.text.TextLayoutResult -> layouts[i] = l } } }
    val sung = remember(motion, cues) {
        LyricWords(cues, motion, layouts).also {
            motion.onLeave = it::leave
            motion.onSettled = it::settled
            it.on = words
            it.start(motion.active, fixedPositionMs ?: (position() - delayMs), still = fixedPositionMs != null || !(timing?.value?.progressing ?: playing))
        }
    }
    androidx.compose.runtime.SideEffect { sung.on = words }
    val view = androidx.compose.ui.platform.LocalView.current
    DisposableEffect(motion) { onDispose { motion.stop() } }
    // True shortly before a line change: frames start flowing early (see below).
    var warm by remember(motion) { mutableStateOf(false) }
    // The last line has glided in: nothing moves by itself any more.
    var over by remember(motion) { mutableStateOf(false) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val clock = timing ?: remember(playing) { MutableStateFlow(PlaybackTiming(progressing = playing)) }
    if (sung.any) LaunchedEffect(sung, live) { if (live) sung.frames(now) }
    LaunchedEffect(motion, sung, fixedPositionMs, clock, live, lifecycle) {
        if (fixedPositionMs != null || !live) return@LaunchedEffect
        var jumps = clock.value.jumps
        var late = delay
        // The system's own animation speed ("Animator duration scale"); a cue's time doesn't follow it.
        val pace = kotlin.coroutines.coroutineContext[androidx.compose.ui.MotionDurationScale]
        // Only while the app is on screen: in the background nothing waits or draws. Back on
        // screen the position is read at once.
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            var first = true
            try {
                // Another mode or correction is looked at like a word from the player.
                combine(clock, snapshotFlow { byWord to delay }) { t, _ -> t }.collectLatest { t ->
                    warm = false
                    over = false
                    // What changed while nobody looked isn't a step to glide through.
                    var jumped = first || t.jumps != jumps
                    var moved = jumped || delay != late
                    first = false
                    jumps = t.jumps
                    late = delay
                    sung.setPace(t.speed, if (reduce) 0f else pace?.scaleFactor ?: 1f, 1_000f / (view.display?.refreshRate?.takeIf { it > 0f } ?: 60f))
                    followLyrics(
                        t, { now() }, { cueAt(cues, it) },
                        onCue = { cue ->
                            warm = false
                            val move = if (reduce) LyricMove(0, 0) else LyricRules.move(cues, motion.active, cue, t.speed, jumped)
                            motion.to(cue.index, move, jumped)
                            jumped = false
                        },
                        warmUp = { cue ->
                            // One warm-up per glide, and only for a line that will glide.
                            val next = cue.nextMs?.let { cueAt(cues, it) }
                            val glides = !reduce && next != null && LyricRules.move(cues, cue.index, next, t.speed, false).travelMs > 0
                            if (glides) WARM_UP_MS else 0L
                        },
                        onWarm = {
                            warm = true
                            sung.prepare(motion.active + 1)
                        },
                        words = { cue, pos ->
                            sung.follow(cue.index, pos, cue.nextMs, t.progressing, moved).also { moved = false }
                        },
                        soon = { if (reduce) 0L else sung.lead(it) },
                        onSoon = sung::soon,
                    )
                    if (t.progressing) { kotlinx.coroutines.delay(LAST_GLIDE_MS); over = true }
                }
            } finally {
                warm = false
                sung.rest()
            }
        }
    }

    // Smoothness on phones with adaptive refresh rate (Samsung LTPO and others): while the
    // lyrics sit still, the only thing drawing is the seek bar, 4 times a second, so the screen
    // drops to a low refresh rate, and a glide that starts there stutters until it speeds up
    // again. A screen recording pins the rate, which is why it never showed in recordings.
    // So while synced lyrics are on screen and playing, the window asks for the screen's top
    // refresh rate (released when you leave the lyrics or pause).
    HighRefreshRate(playing && live && !over && fixedPositionMs == null && !LocalReduceMotion.current)
    // Second safeguard, for phones that don't honour that request: ~[WARM_UP_MS] before each
    // line change the lyrics draw every frame (the text moves by 0.02 px, invisible), so the
    // system's own "content is moving" detection has already sped the screen up when the glide
    // starts. preferredFrameRate below also votes for the high rate wherever that is supported.
    val tick = remember { mutableIntStateOf(0) }
    // Motion turned off, or the lyrics left, during a warm-up: it ends at once.
    val warming = warm && live && !LocalReduceMotion.current
    LaunchedEffect(warming) {
        if (warming) while (isActive) withFrameNanos { tick.intValue++ }
    }

    // The column's offset as last drawn (see the Column below); a plain holder, not state.
    val offsetNow = remember { FloatArray(1) }
    BoxWithConstraints(
        modifier.fillMaxSize().clipToBounds()
            .preferredFrameRate(FrameRateCategory.High)
            // A tap on a line seeks to it. Lines are found from their geometry and the current
            // offset (the glide is drawn, not placed, so the lines' own bounds don't move).
            .then(
                if (!browse) Modifier else Modifier.pointerInput(motion) {
                    detectTapGestures { p ->
                        val y = p.y - offsetNow[0]
                        for (i in 0 until n) {
                            if (y >= motion.tops[i] && y < motion.tops[i] + motion.heights[i]) { cues[i].timeMs?.let(::seek); break }
                        }
                    }
                }.draggable(
                    // The finger moves the column directly, in the same frame.
                    rememberDraggableState { d -> motion.drag(d) },
                    Orientation.Vertical,
                    onDragStarted = { motion.grab() },
                    onDragStopped = { motion.release(if (reduce) 0 else LyricRules.RETURN_MS) },
                ),
            ),
    ) {
        val boxH = with(LocalDensity.current) { maxHeight.toPx() }
        val anchor = boxH * 0.30f
        // The lines on screen (with a margin) at the current offset: only they follow the glide
        // frame by frame. The others sit off screen, where the edge fade has them at 0 anyway,
        // and their layers aren't touched until they come near (a change of this range).
        val visible by remember(motion, boxH) {
            derivedStateOf {
                @Suppress("UNUSED_VARIABLE") val g = motion.geometry
                val off = motion.offset(anchor)
                var first = n
                var last = -1
                for (i in 0 until n) {
                    val top = off + motion.tops[i]
                    if (top + motion.heights[i] >= -VISIBLE_MARGIN_PX && top <= boxH + VISIBLE_MARGIN_PX) {
                        if (i < first) first = i
                        last = i
                    }
                }
                if (last < 0) IntRange.EMPTY else first..last
            }.also { range -> motion.visible = { range.value } }
        }
        Column(
            // Unbounded: every line keeps its real height even far below the visible area.
            // The glide moves the column at draw time, in its own layer: moving it by placement
            // or by a layer translation made Compose re-track every line's position each frame
            // (most of the lyrics screen's main-thread time on a phone).
            Modifier.fillMaxWidth().wrapContentHeight(Alignment.Top, unbounded = true)
                .graphicsLayer()
                .drawWithContent {
                    @Suppress("UNUSED_VARIABLE") val g = motion.geometry
                    val nudge = if (tick.intValue % 2 == 0) 0f else 0.02f
                    val off = motion.offset(anchor)
                    offsetNow[0] = off
                    translate(top = off + nudge) { this@drawWithContent.drawContent() }
                },
        ) {
            cues.forEachIndexed { i, line ->
                Text(
                    line.text.ifBlank { "♪" },
                    style = MaterialTheme.typography.headlineSmall.copy(
                        fontSize = 27.sp, lineHeight = 33.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.02).em,
                    ),
                    color = Color.White,
                    // (Only for these: a line that nobody asks for its layout is a lighter kind of text.)
                    onTextLayout = if (line.spans.isEmpty()) null else onLayout[i],
                    modifier = Modifier
                        .fillMaxWidth()
                        .onPlaced { c ->
                            val y = c.positionInParent().y
                            val h = c.size.height.toFloat()
                            if (motion.tops[i] != y || motion.heights[i] != h) {
                                motion.tops[i] = y
                                motion.heights[i] = h
                                motion.geometry++
                            }
                        }
                        .semantics { line.timeMs?.let { t -> onClick { seek(t); true } } }
                        .padding(vertical = 12.dp)
                        .graphicsLayer {
                            if (i !in visible) { alpha = 0f; return@graphicsLayer }
                            @Suppress("UNUSED_VARIABLE") val g = motion.geometry
                            val s = motion.scaleOf(i)
                            scaleX = s; scaleY = s
                            transformOrigin = TransformOrigin(0f, 0.5f)
                            // While its words have a brightness of their own, the line has only the edges' fade.
                            var alphaNow = if (sung.own(i)) 1f else motion.alphaOf(i)
                            // Soft fade near the top and bottom edges (replaces the offscreen mask).
                            val y = motion.offset(anchor) + motion.tops[i] + motion.heights[i] / 2f
                            val top = boxH * 0.12f
                            val bottom = boxH * 0.82f
                            if (y < top) alphaNow *= (y / top).coerceIn(0f, 1f)
                            if (y > bottom) alphaNow *= ((boxH - y) / (boxH - bottom)).coerceIn(0f, 1f)
                            alpha = alphaNow
                        }
                        .then(
                            if (line.spans.isEmpty()) Modifier
                            else Modifier.drawWithContent { if (sung.own(i)) with(sung) { draw(i) } else drawContent() },
                        ),
                )
            }
            Spacer(Modifier.height(400.dp))
        }
    }
}

/**
 * While [on], asks for the display's highest-refresh-rate mode (same resolution) and, on
 * Android 15+, tells the system not to lower the rate to save power for this window.
 */
@Composable
fun HighRefreshRate(on: Boolean) {
    val view = androidx.compose.ui.platform.LocalView.current
    androidx.compose.runtime.DisposableEffect(on, view) {
        val window = view.context.findActivity()?.window
        val display = view.display
        if (!on || window == null || display == null) return@DisposableEffect onDispose {}
        val now = display.mode
        val top = display.supportedModes
            .filter { it.physicalWidth == now.physicalWidth && it.physicalHeight == now.physicalHeight }
            .maxByOrNull { it.refreshRate } ?: now
        // Put back as they were: another part of the window may have asked for something.
        val modeBefore = window.attributes.preferredDisplayModeId
        val rateBefore = window.attributes.preferredRefreshRate
        val balancedBefore = android.os.Build.VERSION.SDK_INT < 35 || window.attributes.isFrameRatePowerSavingsBalanced
        window.attributes = window.attributes.apply {
            preferredDisplayModeId = top.modeId
            preferredRefreshRate = top.refreshRate
            if (android.os.Build.VERSION.SDK_INT >= 35) setFrameRatePowerSavingsBalanced(false)
        }
        onDispose {
            window.attributes = window.attributes.apply {
                preferredDisplayModeId = modeBefore
                preferredRefreshRate = rateBefore
                if (android.os.Build.VERSION.SDK_INT >= 35) setFrameRatePowerSavingsBalanced(balancedBefore)
            }
        }
    }
}

private tailrec fun android.content.Context.findActivity(): android.app.Activity? = when (this) {
    is android.app.Activity -> this
    is android.content.ContextWrapper -> baseContext.findActivity()
    else -> null
}

/** Lines this far outside the box still follow the glide (they may be fading in). */
private const val VISIBLE_MARGIN_PX = 200f

/** How long before a line change the lyrics start drawing every frame (see SyncedLyrics). */
private const val WARM_UP_MS = 350L

/** Longer than any glide: after the last line the screen may slow down again. */
private const val LAST_GLIDE_MS = 1_500L

/** In place of lyrics: nothing while [loading]; that there are none; or that nobody could say ([failed]), and [onRetry]. */
@Composable
fun NoLyrics(modifier: Modifier = Modifier, loading: Boolean, failed: Boolean = false, onRetry: (() -> Unit)? = null) {
    Column(modifier.fillMaxSize().padding(24.dp)) {
        Text(
            if (loading) "" else if (failed) "Couldn't load lyrics" else "No lyrics for this song",
            style = MaterialTheme.typography.titleMedium,
            color = if (failed) Cp.TextSoft else Cp.TextFaint,
        )
        if (failed && onRetry != null) com.tonihk00.clearplay.ui.components.SheetButton("Retry", onRetry, Modifier.padding(top = 14.dp).widthIn(min = 112.dp))
    }
}
