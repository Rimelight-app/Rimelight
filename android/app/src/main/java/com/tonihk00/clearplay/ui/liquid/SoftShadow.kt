package com.tonihk00.clearplay.ui.liquid

import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Canvas
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.ImageBitmapConfig
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.CanvasDrawScope
import androidx.compose.ui.graphics.drawscope.ContentDrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.shadow.DropShadowPainter
import androidx.compose.ui.graphics.shadow.InnerShadowPainter
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.node.DrawModifierNode
import androidx.compose.ui.node.ModifierNodeElement
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import kotlin.math.abs
import kotlin.math.ceil

/**
 * [androidx.compose.ui.draw.dropShadow] and [androidx.compose.ui.draw.innerShadow] for a big
 * piece (the song menu sheet), drawn from a small image: Compose's own shadow painters build it
 * at 1/[scale] of the size and density, and it is scaled back up with bilinear filtering. A
 * shadow blurred over tens of dp has no detail at that scale, so it looks the same, while the
 * blur costs about 1/scale² as much. Full size, the sheet's three shadows took ~56 ms of the
 * menu's first frame on the Moto (Compose blurs them on the CPU, on the main thread).
 *
 * The images are kept per shape, size, density and shadow, so a menu opened again builds
 * nothing, and are immutable, so the GPU keeps their texture instead of uploading it each frame.
 */
internal fun Modifier.softDropShadow(shape: Shape, shadow: Shadow, scale: Int = 4): Modifier =
    this then SoftShadowElement(shape, shadow, scale, inner = false)

/** See [softDropShadow]. Scale 2: the glow's edge follows the shape's, under the rim. */
internal fun Modifier.softInnerShadow(shape: Shape, shadow: Shadow, scale: Int = 2): Modifier =
    this then SoftShadowElement(shape, shadow, scale, inner = true)

private data class SoftShadowElement(val shape: Shape, val shadow: Shadow, val scale: Int, val inner: Boolean) :
    ModifierNodeElement<SoftShadowNode>() {
    override fun create() = SoftShadowNode(shape, shadow, scale, inner)
    override fun update(node: SoftShadowNode) {
        node.shape = shape
        node.shadow = shadow
        node.scale = scale
        node.inner = inner
    }
}

private class SoftShadowNode(var shape: Shape, var shadow: Shadow, var scale: Int, var inner: Boolean) :
    Modifier.Node(), DrawModifierNode {
    override fun ContentDrawScope.draw() {
        if (size.width >= 1f && size.height >= 1f) {
            val image = SoftShadows.obtain(
                SoftShadows.Key(shape, shadow, size, density, layoutDirection, scale, inner),
            )
            if (inner) {
                scale(scale.toFloat(), pivot = Offset.Zero) {
                    drawImage(image.bitmap, topLeft = Offset(-image.pad, -image.pad))
                }
            } else {
                // Compose's full-size shadow image ends where its size, ceil(size + 2 radius + 2 spread),
                // ends; the small image rounds up at its own scale, so cut it at the same place.
                val r = shadow.radius.toPx()
                val sp = shadow.spread.toPx()
                val left = shadow.offset.x.toPx() - (r + sp)
                val top = shadow.offset.y.toPx() - (r + sp)
                clipRect(left, top, left + ceil(size.width + 2 * (r + sp)), top + ceil(size.height + 2 * (r + sp))) {
                    scale(scale.toFloat(), pivot = Offset.Zero) {
                        drawImage(image.bitmap, topLeft = Offset(-image.pad, -image.pad))
                    }
                }
            }
        }
        drawContent()
    }
}

/** Main thread only (draw). A few entries: one per sheet size in use. */
private object SoftShadows {
    data class Key(
        val shape: Shape, val shadow: Shadow, val size: Size, val density: Float,
        val direction: LayoutDirection, val scale: Int, val inner: Boolean,
    )

    class Image(val bitmap: ImageBitmap, val pad: Float)

    private val cache = object : LinkedHashMap<Key, Image>(8, .75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Key, Image>?) = size > 12
    }

    fun obtain(key: Key): Image = cache.getOrPut(key) {
        android.os.Trace.beginSection("Rimelight.shadow.build")
        try { build(key) } finally { android.os.Trace.endSection() }
    }

    private fun build(key: Key): Image {
        val small = Density(key.density / key.scale)
        val size = Size(key.size.width / key.scale, key.size.height / key.scale)
        // A drop shadow reaches its blur radius (plus spread and offset) past the piece.
        val pad = if (key.inner) 0f else with(small) {
            ceil(key.shadow.radius.toPx() + maxOf(0f, key.shadow.spread.toPx()) +
                maxOf(abs(key.shadow.offset.x.toPx()), abs(key.shadow.offset.y.toPx()))) + 2f
        }
        val bitmap = ImageBitmap(
            ceil(size.width + 2 * pad).toInt(), ceil(size.height + 2 * pad).toInt(), ImageBitmapConfig.Argb8888,
        )
        val painter = if (key.inner) InnerShadowPainter(key.shape, key.shadow) else DropShadowPainter(key.shape, key.shadow)
        CanvasDrawScope().draw(small, key.direction, Canvas(bitmap), Size(bitmap.width.toFloat(), bitmap.height.toFloat())) {
            translate(pad, pad) { with(painter) { draw(size) } }
        }
        // An immutable copy: HWUI keeps its texture (a mutable bitmap is uploaded at every draw).
        val image = bitmap.asAndroidBitmap().let { it.copy(it.config ?: android.graphics.Bitmap.Config.ARGB_8888, false) }.asImageBitmap()
        bitmap.asAndroidBitmap().recycle()
        image.prepareToDraw()
        return Image(image, pad)
    }
}
