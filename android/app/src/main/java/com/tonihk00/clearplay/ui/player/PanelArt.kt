package com.tonihk00.clearplay.ui.player

import android.graphics.Bitmap
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.MotionDurationScale
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.lerp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.drawText
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.theme.Cp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.min

/**
 * 1.8.2: the cover travels between the big cover's page and the small header above the lyrics and the queue. The
 * title and the artist go with it (beside the small one, under the big one), and the seek bar and the buttons glide to
 * their other place. As in [ArtFlight], the real ones stay laid out: covers and texts only skip their drawing while
 * [PanelArtOverlay] draws them over the player, so a frame of the flight lays out and composes nothing.
 * One number says where all of it is ([size]); turned round on its way, it goes on from there.
 */
@Stable
class PanelArt(private val scope: CoroutineScope) {
    /** The playing song's still cover as it is in memory, biggest first. [moving]: a live cover plays on the big one. */
    class Pictures(val images: List<Bitmap>, val moving: Boolean)

    /** Where one page has its pieces, and how its two lines were laid out. */
    class Place {
        var cover: LayoutCoordinates? = null
        var title: LayoutCoordinates? = null
        var second: LayoutCoordinates? = null
        var titleText: TextLayoutResult? = null
        var secondText: TextLayoutResult? = null
        internal fun rest(root: LayoutCoordinates): Rest? {
            val c = cover?.takeIf { it.isAttached } ?: return null
            val t = title?.takeIf { it.isAttached } ?: return null
            val s = second?.takeIf { it.isAttached } ?: return null
            return Rest(root.localBoundingBoxOf(c, false), root.localBoundingBoxOf(t, false).topLeft, root.localBoundingBoxOf(s, false).topLeft, titleText ?: return null, secondText ?: return null)
        }
    }

    /** The same as numbers: the page that goes is gone before the flight has ended. */
    internal class Rest(val cover: Rect, val title: Offset, val second: Offset, val titleText: TextLayoutResult, val secondText: TextLayoutResult)

    internal class Flight(val toBig: Boolean, val images: List<Bitmap>, val moving: Boolean, val from: Rest, val fromSize: Float)

    // While pages change, one that leaves may still be there beside the one that comes: the last one counts.
    private val small = mutableListOf<Place>()
    private val big = mutableListOf<Place>()
    internal fun add(place: Place, isBig: Boolean) { (if (isBig) big else small) += place }
    internal fun remove(place: Place, isBig: Boolean) { (if (isBig) big else small) -= place }
    private fun rest(ofBig: Boolean, r: LayoutCoordinates) = (if (ofBig) big else small).asReversed().firstNotNullOfOrNull { it.rest(r) }

    /** Where the seek bar and the buttons rest: under the lyrics and the queue ([BarSide] and [BarBelow] around them), and on the big cover's page. */
    private var smallBar: Rect? = null
    private var bigBar: Rect? = null

    internal var root: LayoutCoordinates? = null
    internal var flight by mutableStateOf<Flight?>(null)
        private set
    /** 0 = where it started, 1 = there. */
    private var progress by mutableFloatStateOf(1f)
    private var job: Job? = null

    val flying get() = flight != null

    /** 0 = the small header, 1 = the big cover. */
    private fun size(f: Flight) = f.fromSize + ((if (f.toBig) 1f else 0f) - f.fromSize) * progress

    /** The page changes now, to the big cover's or away from it. */
    fun go(toBig: Boolean, pictures: Pictures?) {
        val r = root?.takeIf { it.isAttached } ?: return stop()
        val before = flight
        val from = rest(!toBig, r) ?: before?.from?.takeIf { before.toBig == toBig } ?: return stop()
        val images = pictures?.images.orEmpty().takeIf { !from.cover.isEmpty }.orEmpty()
        flight = Flight(toBig, images, moving = !toBig && before == null && pictures?.moving == true, from, fromSize = before?.let(::size) ?: if (toBig) 0f else 1f)
        progress = 0f
        job?.cancel()
        job = scope.launch {
            val ms = MS * (currentCoroutineContext()[MotionDurationScale]?.scaleFactor ?: 1f)
            // The first frame makes the page that comes and takes longer: its lateness is not caught up with a jump.
            val first = withFrameNanos { it }
            var start = 0L
            while (ms > 0f) {
                val t = withFrameNanos { now -> if (start == 0L) start = now - min(now - first, FRAME); (now - start) / 1e6f / ms }
                if (t >= 1f) break
                progress = Ease.transform(t)
            }
            stop()
        }
    }

    /** Another song, another size of the screen: the real ones show at once. */
    fun stop() { job?.cancel(); job = null; flight = null; progress = 1f }

    internal fun hidesCover(ofBig: Boolean): Boolean {
        val f = flight ?: return false
        // (A live cover isn't cut off: it fades with its page while the still one comes in over it.)
        return f.images.isNotEmpty() && !(f.moving && ofBig)
    }

    /** The big cover's shadow: only while the cover is as good as there, else it would be an empty square's. */
    fun shadow(): Float {
        val f = flight ?: return 1f
        return if (f.images.isEmpty()) 1f else ((size(f) - LAND) / (1f - LAND)).coerceIn(0f, 1f)
    }

    internal fun bar(ofBig: Boolean, at: LayoutCoordinates) {
        val r = root?.takeIf { it.isAttached && at.isAttached } ?: return
        if (at.size.height > 0) r.localBoundingBoxOf(at, false).let { if (ofBig) bigBar = it else smallBar = it }
    }

    /** How far from its rest the seek bar of this page is now. (On its side the two have different widths: they fade.) */
    internal fun barShift(ofBig: Boolean, density: Density): Float = with(density) {
        val f = flight ?: return 0f
        // (Read first: in the flight's first frame the page that comes isn't laid out yet, and this must be asked again.)
        val size = size(f)
        val s = smallBar ?: return 0f; val b = bigBar ?: return 0f
        if (abs(s.width - 2 * BarSide.toPx() - b.width) > 2f) return 0f
        (b.bottom - (s.bottom - BarBelow.toPx())) * if (ofBig) size - 1f else size
    }

    internal fun draw(scope: DrawScope, painter: ArtPainter, title: Color) = with(scope) {
        val f = flight ?: return painter.clear()
        val r = root?.takeIf { it.isAttached } ?: return
        val to = rest(f.toBig, r)
        val s = if (f.toBig) f.from else to
        val b = if (f.toBig) to else f.from
        val size = size(f)
        // (Without room for a big cover the small one stays where it is.)
        val cover = if (s == null || b == null || b.cover.isEmpty) f.from.cover else lerp(s.cover, b.cover, size)
        val rtl = layoutDirection == LayoutDirection.Rtl
        if (s != null) lines(s, if (rtl) Offset(cover.left - s.cover.left, cover.center.y - s.cover.center.y) else Offset(cover.right - s.cover.right, cover.center.y - s.cover.center.y), title, 1f - size / .35f)
        if (b != null) lines(b, if (rtl) Offset(cover.right - b.cover.right, cover.bottom - b.cover.bottom) else Offset(cover.left - b.cover.left, cover.bottom - b.cover.bottom), title, (size - .45f) / .45f)
        if (f.images.isNotEmpty() && !cover.isEmpty) drawIntoCanvas {
            val alpha = if (f.moving) (progress / .3f).coerceAtMost(1f) else 1f
            painter.draw(it.nativeCanvas, f.images, cover, (SMALL + (BIG - SMALL) * size).dp.toPx(), 1.dp.toPx(), alpha)
        }
    }

    private fun DrawScope.lines(at: Rest, by: Offset, title: Color, alpha: Float) {
        if (alpha <= 0f) return
        val a = alpha.coerceAtMost(1f)
        drawText(at.titleText, title, at.title + by, a)
        drawText(at.secondText, Cp.TextSoft, at.second + by, a)
    }

    companion object {
        const val MS = 420
        val BarSide = 24.dp
        val BarBelow = 12.dp
        private const val FRAME = 17_000_000L
        private const val LAND = .97f
        private const val SMALL = 12f
        private const val BIG = 24f
        /** Off at once, and a long, soft landing. */
        private val Ease = CubicBezierEasing(.32f, .72f, 0f, 1f)
    }
}

/** A page's place for its pieces, known to [art] as long as the page is there. */
@Composable
internal fun rememberPlace(art: PanelArt?, big: Boolean): PanelArt.Place {
    val place = remember { PanelArt.Place() }
    DisposableEffect(art, place) {
        art?.add(place, big)
        onDispose { art?.remove(place, big) }
    }
    return place
}

internal fun Modifier.panelCover(art: PanelArt?, place: PanelArt.Place, big: Boolean) = if (art == null) this
    else onGloballyPositioned { place.cover = it }.drawWithContent { if (!art.hidesCover(big)) drawContent() }

internal fun Modifier.panelTitle(art: PanelArt?, place: PanelArt.Place) = if (art == null) this
    else onGloballyPositioned { place.title = it }.drawWithContent { if (!art.flying) drawContent() }

internal fun Modifier.panelSecond(art: PanelArt?, place: PanelArt.Place) = if (art == null) this
    else onGloballyPositioned { place.second = it }.drawWithContent { if (!art.flying) drawContent() }

/** The seek bar and the buttons: both pages' lie on each other all the way, so the change from one to the other isn't seen. */
internal fun Modifier.panelBar(art: PanelArt?, big: Boolean) = if (art == null) this
    else onGloballyPositioned { art.bar(big, it) }.graphicsLayer { translationY = art.barShift(big, this) }

/** Draws what travels: a rounded picture and two lines of text beside or under it. */
@Composable
internal fun PanelArtOverlay(art: PanelArt) {
    // As Text does it: the style's own colour (both titles have the same), else the content's.
    val title = MaterialTheme.typography.titleLarge.color.takeOrElse { LocalContentColor.current }
    val painter = remember { ArtPainter() }
    DisposableEffect(art) { onDispose { art.root = null } }
    Spacer(Modifier.fillMaxSize().onSizeChanged { art.stop() }.onGloballyPositioned { art.root = it }.drawBehind { art.draw(this, painter, title) })
}
