package com.tonihk00.clearplay.ui.player

import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.animation.core.AnimationVector
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.TwoWayConverter
import androidx.compose.animation.core.VectorizedFiniteAnimationSpec
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.lerp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.BackMotion
import com.tonihk00.clearplay.ui.theme.Cp

/**
 * 1.7.2 (M1): one still cover travels between the mini player and the full player while the
 * player opens, closes or is pulled down. It is drawn at the root, over the player and under the
 * sheets, by [ArtFlightOverlay]; the two real covers stay laid out and only skip their drawing
 * while it flies. Position, size and corners come from one progress: 0 the mini player's cover, 1
 * the full player's, taken from the player's own opening and closing and how far it is pulled.
 * Whatever isn't sure (a live cover, no picture in memory, lyrics showing, another song, a turned
 * screen, reduced motion) leaves the ordinary covers and the ordinary motion.
 */
@Stable
class ArtFlight {
    class Art(val song: String, val root: IntSize, val images: List<Bitmap>, val best: Boolean)

    /** What flies, looked up when a flight starts; null = the ordinary covers. */
    var art by mutableStateOf<Art?>(null)
        private set

    // The two ends and the surfaces they are measured in (layout results, read while drawing).
    var mini by mutableStateOf<LayoutCoordinates?>(null)
    var full by mutableStateOf<LayoutCoordinates?>(null)
    /** Inside the player's pull and slide, so [full] measured in it is where the cover rests. */
    var sheet by mutableStateOf<LayoutCoordinates?>(null)
    var root by mutableStateOf<LayoutCoordinates?>(null)
    var rootSize by mutableStateOf(IntSize.Zero)

    /** The player's opening (0 closed, 1 open); null while it isn't there. */
    var shown by mutableStateOf<State<Float>?>(null)
    var pull by mutableStateOf<() -> Float>({ 0f })
    /** The playing song (and its cover): a flight belongs to one. */
    var song by mutableStateOf<String?>(null)
    /** The player shows its cover, not the lyrics or the queue. */
    var coverPanel by mutableStateOf(true)
    /** ... and has finished changing to it. */
    var coverSettled = false
    /** ... and nothing is on its way between its pages ([PanelArt]). */
    var panelMoves: () -> Boolean = { false }
    var miniRadius: Dp = 12.dp

    /** How long the player takes to close: less after a pull, by the part already done. */
    var closeMs = BackMotion.MS
        private set

    private fun pulled() = if (rootSize.height == 0) 0f else (pull() / rootSize.height).coerceIn(0f, 1f)

    /** 0 = at the mini player, 1 = at the full player. */
    val progress: Float get() = (shown?.value ?: 0f) * (1f - pulled())

    /** The travelling cover shows, and the two real ones don't. */
    val flying by derivedStateOf {
        val a = art
        a != null && a.song == song && a.root == rootSize && coverPanel && root != null && sheet != null &&
            mini != null && full != null && progress > 0f && progress < 1f
    }

    /**
     * The playing song's cover as it is in memory now, biggest first; empty = don't fly. [best]:
     * the largest there will be is among them (however small the original), so there is nothing to wait for.
     */
    class Covers(val song: String?, val images: List<Bitmap>, val best: Boolean)

    /** The mini player was tapped. */
    fun opening(images: () -> Covers) {
        if (flying) return // turned round on its way down: goes on from where it is
        art = null
        if (shown == null && mini != null) start(images())
    }

    /** The player starts closing or being pulled down. */
    fun closing(images: () -> Covers) {
        if (!flying) {
            // Only from a player at rest with its cover showing; anything else closes as it always did.
            if (shown?.value == 1f && coverPanel && coverSettled && !panelMoves() && full != null && mini != null) start(images()) else art = null
        }
    }

    /** The player closes now: the pulled part of the way counts as done. */
    fun closed() { closeMs = if (art != null) (BackMotion.MS * (1f - pulled())).toInt().coerceAtLeast(1) else BackMotion.MS }

    /** Takes [now] for the flight under way: the same song's cover, and only a sharper one. */
    fun upgrade(now: Covers) {
        val a = art ?: return
        if (!flying || now.song != a.song) return
        val sharper = (now.images.firstOrNull()?.width ?: 0) > a.images.first().width
        if (sharper || now.best && !a.best) art = Art(a.song, a.root, if (sharper) now.images else a.images, now.best)
    }

    private fun start(c: Covers) {
        val s = song
        art = if (c.images.isEmpty() || s == null || c.song != s || rootSize == IntSize.Zero) null else Art(s, rootSize, c.images, c.best)
    }

    fun end() { art = null }

    /** Where the mini player's cover is now, and where the full player's rests. */
    fun ends(): Pair<Rect, Rect>? {
        val r = root?.takeIf { it.isAttached } ?: return null
        val m = mini?.takeIf { it.isAttached } ?: return null
        val s = sheet?.takeIf { it.isAttached } ?: return null
        val f = full?.takeIf { it.isAttached } ?: return null
        return r.localBoundingBoxOf(m, false) to s.localBoundingBoxOf(f, false)
    }

    /** The closing's timing, read when it starts ([closeMs]): AnimatedVisibility keeps the spec it was given. */
    fun <T> closeSpec(ms: Int, easing: androidx.compose.animation.core.Easing): FiniteAnimationSpec<T> = object : FiniteAnimationSpec<T> {
        override fun <V : AnimationVector> vectorize(converter: TwoWayConverter<T, V>): VectorizedFiniteAnimationSpec<V> =
            tween<T>(ms * closeMs / BackMotion.MS, easing = easing).vectorize(converter)
    }
}

val LocalArtFlight = staticCompositionLocalOf<ArtFlight?> { null }

/** The mini player's cover: where a flight starts or lands. */
@Composable
fun Modifier.miniArt(flight: ArtFlight?, radius: Dp): Modifier {
    if (flight == null) return this
    flight.miniRadius = radius
    DisposableEffect(flight) { onDispose { flight.mini = null } }
    return onGloballyPositioned { flight.mini = it }.drawWithContent { if (!flight.flying) drawContent() }
}

/** The full player's cover with its [elevation] shadow, which comes in as the flight lands; [shadow]: the same for a [PanelArt]'s. */
@Composable
fun Modifier.fullArt(flight: ArtFlight, elevation: Dp, shadow: () -> Float = { 1f }): Modifier {
    DisposableEffect(flight) { onDispose { flight.full = null } }
    return graphicsLayer {
        val near = if (flight.flying) ((flight.progress - LAND) / (1f - LAND)).coerceIn(0f, 1f) else 1f
        shadowElevation = elevation.toPx() * near * shadow()
        shape = Cp.BigCoverShape
        clip = true
        ambientShadowColor = Color.Black
        spotShadowColor = Color.Black
    }.onGloballyPositioned { flight.full = it }.drawWithContent { if (!flight.flying) drawContent() }
}

private const val LAND = 0.97f
private val FullRadius = 24.dp

/** Draws the travelling cover: one rounded picture, no layout and no layer of its own. */
@Composable
fun ArtFlightOverlay(flight: ArtFlight, images: () -> ArtFlight.Covers) {
    // The effect below outlives many songs: it must ask for the one playing now, not the one that
    // played when it started (a cover of that one in a larger size replaced the right one).
    val covers by rememberUpdatedState(images)
    DisposableEffect(flight) { onDispose { flight.end(); flight.root = null } }
    LaunchedEffect(flight) { snapshotFlow { flight.progress >= 1f }.collect { if (it) flight.end() } }
    // Opened before the big picture was loaded (the first time): take it as soon as the player has it.
    LaunchedEffect(flight) {
        snapshotFlow { flight.flying }.collect { flying ->
            while (flying && flight.flying && flight.art?.best == false) {
                withFrameNanos { }
                flight.upgrade(covers())
            }
        }
    }
    val painter = remember { ArtPainter() }
    Spacer(
        Modifier.fillMaxSize().onSizeChanged { flight.rootSize = it }.onGloballyPositioned { flight.root = it }.drawBehind {
            if (!flight.flying) { painter.clear(); return@drawBehind }
            val art = flight.art ?: return@drawBehind
            val (from, to) = flight.ends() ?: return@drawBehind
            val p = flight.progress
            val radius = flight.miniRadius.toPx() + (FullRadius.toPx() - flight.miniRadius.toPx()) * p
            drawIntoCanvas { painter.draw(it.nativeCanvas, art.images, lerp(from, to, p), radius, 1.dp.toPx()) }
        },
    )
}

/** Paints a cropped, rounded, outlined cover, like Cover does. Makes nothing new per frame. */
class ArtPainter {
    private var images: List<Bitmap> = emptyList()
    private var shaders: List<BitmapShader> = emptyList()
    private val matrix = Matrix()
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val card = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Cp.Card.toArgb() }
    private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; color = Cp.GlassStroke.toArgb() }

    private companion object {
        val CARD = Cp.Card.toArgb() ushr 24
        val LINE = Cp.GlassStroke.toArgb() ushr 24
    }

    fun clear() { if (images.isNotEmpty()) { images = emptyList(); shaders = emptyList(); fill.shader = null } }

    fun draw(canvas: android.graphics.Canvas, pictures: List<Bitmap>, r: Rect, radius: Float, stroke: Float, alpha: Float = 1f) {
        if (pictures !== images) {
            images = pictures
            shaders = pictures.map { BitmapShader(it, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP) }
        }
        // The smallest copy that isn't enlarged (the mini player's own once it is that small): a big
        // picture shrunk to a thumbnail without mipmaps would shimmer and change look on landing.
        val i = images.indexOfLast { minOf(it.width, it.height) >= r.width }.coerceAtLeast(0)
        val b = images[i]
        val scale = maxOf(r.width / b.width, r.height / b.height)
        matrix.setScale(scale, scale)
        matrix.postTranslate(r.left + (r.width - b.width * scale) / 2f, r.top + (r.height - b.height * scale) / 2f)
        shaders[i].setLocalMatrix(matrix)
        fill.shader = shaders[i]
        // (Setting a paint's colour would lose these two their own alpha.)
        fill.alpha = (255 * alpha).toInt(); card.alpha = (CARD * alpha).toInt(); line.alpha = (LINE * alpha).toInt()
        if (b.hasAlpha()) canvas.drawRoundRect(r.left, r.top, r.right, r.bottom, radius, radius, card)
        canvas.drawRoundRect(r.left, r.top, r.right, r.bottom, radius, radius, fill)
        val h = stroke / 2f
        line.strokeWidth = stroke
        canvas.drawRoundRect(r.left + h, r.top + h, r.right - h, r.bottom - h, radius - h, radius - h, line)
    }
}
