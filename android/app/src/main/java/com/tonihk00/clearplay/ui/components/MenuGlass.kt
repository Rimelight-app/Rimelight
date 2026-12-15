package com.tonihk00.clearplay.ui.components

import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.toPixelMap
import com.tonihk00.clearplay.data.Backdrop
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * The song menu's glass (1.6.7 §3): no navy layer, and only as much black as its text needs over
 * what is behind it, from [MIN] (about 70 % of the cover's colour gets through) to [MAX], never
 * more; in landscape (the sheet fills the window, its title at the very top, where the page's wash
 * is lightest) up to [MAX_LANDSCAPE], and above [MAX] only as far as the title needs for 4.4:1. Behind every page and behind the full player lies the playing song's blurred cover
 * (rememberBlurredCover, drawn ContentScale.Crop at 1.12x) under the page's dark wash for the
 * Background mode (BackdropLayer; the full player adds its 0.05). So the black is worked out from
 * that cover, not from pixels on screen: once per cover ([Cover.of], off the main thread), then
 * for where the sheet sits ([pick]).
 * Readability, against the glass over the brightest part behind the sheet: the title and the rows
 * (TextStrong) at least 4.5:1 (4.4:1 accepted at [MAX]), the faint artist/album line at least 3:1.
 * Where [MAX] leaves the faint line under 3:1 it uses TextSoft instead of TextFaint (and needs 3:1).
 */
object MenuGlass {
    const val MIN = 0.30f
    const val MAX = 0.45f
    const val MAX_LANDSCAPE = 0.50f
    private const val STEP = 0.005f
    private const val FILL = 0.055f // Cp.GlassFill: white
    private const val TITLE = 0.96f // Cp.TextStrong
    private const val FAINT = 0.48f // Cp.TextFaint
    private const val SOFT = 0.72f // Cp.TextSoft

    /** A blurred cover's pixels (sRGB 0..1, row by row), [size] × [size]. */
    class Cover(val size: Int, val rgb: FloatArray) {
        companion object {
            /** Reads [bmp] (a blurred cover, 48 × 48): do it off the main thread, once per cover. */
            fun of(bmp: ImageBitmap): Cover {
                val map = bmp.toPixelMap()
                val n = min(map.width, map.height)
                val rgb = FloatArray(n * n * 3)
                for (y in 0 until n) for (x in 0 until n) {
                    val c = map[x, y]
                    val i = (y * n + x) * 3
                    rgb[i] = c.red; rgb[i + 1] = c.green; rgb[i + 2] = c.blue
                }
                return Cover(n, rgb)
            }

            /** One colour all over (tests). */
            fun plain(r: Float, g: Float, b: Float, size: Int = 48) =
                Cover(size, FloatArray(size * size * 3) { i -> when (i % 3) { 0 -> r; 1 -> g; else -> b } })
        }
    }

    /** The black under the glass and whether the faint line uses TextSoft; the contrasts it gives. */
    data class Pick(val dim: Float, val softFaint: Boolean, val title: Float, val faint: Float)

    /**
     * The page's dark wash at the top, middle and bottom (BackdropLayer). Over the full player the
     * sheet blurs only what lies under the player (the page and the dock: liveGlass belowFullPlayer),
     * so the page's wash holds there too.
     */
    fun wash(mode: Backdrop): FloatArray = when (mode) {
        Backdrop.Vivid -> floatArrayOf(0.15f, 0.25f, 0.50f)
        Backdrop.Dim -> floatArrayOf(0.55f, 0.65f, 0.80f)
        else -> floatArrayOf(0.35f, 0.45f, 0.65f)
    }

    private fun washAt(w: FloatArray, f: Float): Float {
        val y = f.coerceIn(0f, 1f)
        return if (y <= 0.5f) w[0] + (w[1] - w[0]) * y / 0.5f else w[1] + (w[2] - w[1]) * (y - 0.5f) / 0.5f
    }

    /**
     * The brightest colour behind a sheet whose top is at [sheetTop] (px) in a [width] × [height]
     * window, [margin] px above it included (the blur reaches that far). Null cover (nothing
     * playing, or Background off): the page's base with its faint corner light.
     */
    fun brightest(cover: Cover?, mode: Backdrop, width: Float, height: Float, sheetTop: Float, margin: Float): FloatArray {
        val w = wash(mode)
        val top = max(0f, sheetTop - margin)
        val shown = if (mode == Backdrop.Off) null else cover
        if (shown == null) {
            // Cp.Base (11,11,14) under the corner light (70,70,90) at 0.35, at its brightest.
            val k = 1f - washAt(w, top / height)
            return floatArrayOf((11 + (70 - 11) * 0.35f) / 255f * k, (11 + (70 - 11) * 0.35f) / 255f * k, (14 + (90 - 14) * 0.35f) / 255f * k)
        }
        val n = shown.size
        // ContentScale.Crop of a square into the window, then 1.12x about the centre.
        val s = max(width, height) / n * 1.12f
        var best = floatArrayOf(0f, 0f, 0f)
        var bestL = -1f
        for (r in 0 until n) {
            val y0 = (r - n / 2f) * s + height / 2f
            val y1 = y0 + s
            if (y1 < top || y0 > height) continue
            val k = 1f - washAt(w, max(y0, top) / height) // the lightest wash this row gets behind the sheet
            for (c in 0 until n) {
                val x0 = (c - n / 2f) * s + width / 2f
                if (x0 + s < 0f || x0 > width) continue
                val i = (r * n + c) * 3
                val px = floatArrayOf(shown.rgb[i] * k, shown.rgb[i + 1] * k, shown.rgb[i + 2] * k)
                val l = luminance(px)
                if (l > bestL) { bestL = l; best = px }
            }
        }
        return best
    }

    /** The black for a sheet over [behind] (the brightest colour behind it); [landscape]: up to [MAX_LANDSCAPE]. */
    fun pick(behind: FloatArray, landscape: Boolean = false): Pick {
        // The faint line: TextFaint if the cap lets it reach 3:1, else TextSoft (which then needs 3:1).
        val soft = faintAt(FAINT, behind, MAX) < 3f
        val faintWhite = if (soft) SOFT else FAINT
        val steps = ((MAX - MIN) / STEP).roundToInt()
        for (i in 0..steps) {
            val d = MIN + i * STEP
            if (titleAt(behind, d) >= 4.5f && faintAt(faintWhite, behind, d) >= 3f) return result(behind, d, soft)
        }
        if (!landscape || titleAt(behind, MAX) >= 4.4f) return result(behind, MAX, soft)
        val more = ((MAX_LANDSCAPE - MAX) / STEP).roundToInt()
        for (i in 1..more) {
            val d = MAX + i * STEP
            if (titleAt(behind, d) >= 4.4f) return result(behind, d, soft)
        }
        return result(behind, MAX_LANDSCAPE, soft)
    }

    private fun titleAt(behind: FloatArray, d: Float): Float { val g = glass(behind, d); return contrast(over(TITLE, g), g) }

    private fun faintAt(white: Float, behind: FloatArray, d: Float): Float { val g = glass(behind, d); return contrast(over(white, g), g) }

    private fun result(behind: FloatArray, d: Float, soft: Boolean): Pick =
        Pick(d, soft, titleAt(behind, d), faintAt(if (soft) SOFT else FAINT, behind, d))

    /** The last cover read ([Cover.of]) and the bitmap it came from: one read per cover. */
    @Volatile private var last: Pair<ImageBitmap, Cover>? = null

    /** [Cover.of], kept for the next sheet over the same cover. Off the main thread. */
    fun coverOf(bmp: ImageBitmap): Cover {
        last?.let { (b, c) -> if (b === bmp) return c }
        return Cover.of(bmp).also { last = bmp to it }
    }

    /** The glass's colour: the white fill over the black [d] over [behind] (the blur adds nothing brighter). */
    fun glass(behind: FloatArray, d: Float): FloatArray =
        FloatArray(3) { i -> FILL + (1f - FILL) * (1f - d) * behind[i] }

    private fun over(white: Float, g: FloatArray) = FloatArray(3) { i -> white + (1f - white) * g[i] }

    private fun lin(c: Float): Float = if (c <= 0.03928f) c / 12.92f else ((c + 0.055f) / 1.055f).toDouble().pow(2.4).toFloat()

    /** WCAG relative luminance of an sRGB colour (0..1). */
    fun luminance(c: FloatArray): Float = 0.2126f * lin(c[0]) + 0.7152f * lin(c[1]) + 0.0722f * lin(c[2])

    /** WCAG contrast ratio. */
    fun contrast(a: FloatArray, b: FloatArray): Float {
        val la = luminance(a); val lb = luminance(b)
        return (max(la, lb) + 0.05f) / (min(la, lb) + 0.05f)
    }
}
