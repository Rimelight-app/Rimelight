package com.tonihk00.clearplay.live

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RenderNode
import android.graphics.SurfaceTexture
import android.os.Build
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.widget.FrameLayout
import androidx.annotation.RequiresApi
import androidx.media3.common.Player
import androidx.media3.common.VideoSize

/**
 * A place's live cover on screen. The stream's player draws into one of its places' views (the
 * output, LiveCovers.route); every other view of the stream draws that same picture once more (its
 * [followers]), so all places show the same decoded frame, like the desktop's captureStream().
 * Transparent until it has a picture: the still cover underneath shows through.
 */
class LiveCoverView(context: Context) : FrameLayout(context), TextureView.SurfaceTextureListener {
    private val texture = TextureView(context).apply { isOpaque = false }
    private val copy = CopyView(context)
    private var surface: Surface? = null
    /** The player drawing into this view (it is its stream's output), or null. */
    private var drawing: Player? = null

    /** The hold this view shows (LiveCovers.attach / detach). */
    internal var video: LiveVideo? = null
    /** The stream's other views, while this one is its output: they show this view's picture. */
    internal var followers: List<LiveCoverView> = emptyList()
        set(value) {
            val left = field - value.toSet()
            field = value
            left.forEach { it.leave(this) }
            value.forEach { it.follow(this) }
        }
    /** Its size changed: the output may move to the biggest view. */
    internal var onSizeChange: (() -> Unit)? = null

    var videoSize: VideoSize = VideoSize.UNKNOWN
        set(value) {
            if (field == value) return
            field = value
            centreCrop()
        }

    val area: Long get() = width.toLong() * height

    init {
        alpha = 0f
        texture.surfaceTextureListener = this
        addView(texture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        addView(copy, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        copy.visibility = View.INVISIBLE
        addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or, ob ->
            centreCrop()
            if (r - l != or - ol || b - t != ob - ot) onSizeChange?.invoke()
        }
    }

    /** The player draws here now. The copied picture stays on top until its own first frame lands. */
    internal fun startDrawing(player: Player) {
        drawing = player
        hasPicture = false
        surface?.let { OnTime.hurry(); player.setVideoSurface(it) }
    }

    internal fun stopDrawing(player: Player) {
        if (drawing !== player) return
        followers = emptyList()
        drawing = null
        surface?.let { OnTime.hurry(); player.clearVideoSurface(it) }
    }

    /** Shows [source]'s picture (its stream's output) from its first frame on; until then what it showed before stays. */
    private fun follow(source: LiveCoverView) {
        if (width <= 0 || height <= 0 || !source.texture.isAvailable || !source.hasPicture) return
        if (sharesPicture(source)) {
            if (copy.source === source.texture && copy.visibility == View.VISIBLE) return
            copy.source = source.texture
        } else {
            copy.source = null
            copy.read(source.texture, source.videoSize)
        }
        copy.visibility = View.VISIBLE
        copy.invalidate()
        // A picture that moves over from another place is there at once.
        animate().cancel()
        shown = true
        alpha = 1f
    }

    /**
     * The renderer can draw one texture in two places of a window: nothing is read back, and both
     * places change in the same frame. Before Android 10 (another renderer) the pixels are read.
     */
    private fun sharesPicture(source: LiveCoverView) =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && isAttachedToWindow && rootView === source.rootView

    /** [source] stops being the output. Its last frame stays here ([CopyView.shared]) until the next output has a picture. */
    private fun leave(source: LiveCoverView) {
        if (copy.source === source.texture) copy.source = null
    }

    /** A new frame for the texture: the places that show it too are drawn again in the same frame. */
    override fun onDescendantInvalidated(child: View, target: View) {
        super.onDescendantInvalidated(child, target)
        if (child === texture) followers.forEach { if (it.copy.source === texture) it.copy.invalidate() }
    }

    /** The output has drawn at least one frame since it became the output. */
    private var hasPicture = false

    override fun onSurfaceTextureAvailable(st: SurfaceTexture, width: Int, height: Int) {
        surface = Surface(st)
        OnTime.hurry()
        drawing?.setVideoSurface(surface)
    }

    override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, width: Int, height: Int) = centreCrop()

    override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean {
        OnTime.hurry()
        surface?.let { drawing?.clearVideoSurface(it) }
        surface?.release()
        surface = null
        hasPicture = false
        return true
    }

    override fun onSurfaceTextureUpdated(st: SurfaceTexture) {
        if (drawing == null) return
        hasPicture = true
        copy.visibility = View.INVISIBLE
        reveal()
        followers.forEach { it.follow(this) }
    }

    /** The first frame this view ever shows fades in over the still cover; every later one is just drawn (M9). */
    private var shown = false

    private fun reveal() {
        if (shown) return
        shown = true
        // With animations off in the system this ends at once.
        animate().alpha(1f).setDuration(150).setInterpolator(android.view.animation.LinearInterpolator()).start()
    }

    override fun onDetachedFromWindow() {
        animate().cancel()
        if (shown) alpha = 1f
        super.onDetachedFromWindow()
    }

    /** Fills the view like the still cover (ContentScale.Crop) whatever the clip's shape. */
    private fun centreCrop() {
        val s = videoSize
        val w = texture.width.toFloat()
        val h = texture.height.toFloat()
        if (s.width <= 0 || s.height <= 0 || w <= 0f || h <= 0f) return
        val video = s.width * s.pixelWidthHeightRatio / s.height
        val view = w / h
        val m = Matrix()
        if (video > view) m.setScale(video / view, 1f, w / 2, h / 2) else m.setScale(1f, view / video, w / 2, h / 2)
        texture.setTransform(m)
    }

    /** The output's picture in another place: its texture drawn again ([source]) or, before Android 10, a copy of it; centre-cropped. */
    private class CopyView(context: Context) : View(context) {
        /** The output's texture, while there is one in this window. */
        var source: TextureView? = null
        /** Its picture in a layer of its own: the renderer keeps that when the texture is gone, so the last frame stays. */
        private var shared: RenderNode? = null
        private var bitmap: Bitmap? = null
        private val paint = Paint(Paint.FILTER_BITMAP_FLAG)

        /** One frame of [from], read back (slow: the main thread waits for the renderer). */
        fun read(from: TextureView, size: VideoSize) {
            if (width <= 0 || height <= 0) return
            shared = null
            val bmp = bitmapFor(width, height, size)
            from.getBitmap(bmp)
            // Before Android 10, getBitmap(Bitmap) writes the pixels without telling the renderer, which then
            // keeps drawing the first upload of this bitmap (the copy froze on Android 8). setPixel marks the
            // pixels changed, so the new frame is uploaded.
            bmp.setPixel(0, 0, bmp.getPixel(0, 0))
        }

        private fun bitmapFor(w: Int, h: Int, size: VideoSize): Bitmap {
            val video = if (size.width > 0 && size.height > 0) size.width * size.pixelWidthHeightRatio / size.height else 1f
            // Cover the view: one side matches, the other overflows and is cropped when drawn.
            val (bw, bh) = if (video > w.toFloat() / h) (h * video).toInt().coerceAtLeast(1) to h else w to (w / video).toInt().coerceAtLeast(1)
            val b = bitmap
            if (b != null && b.width == bw && b.height == bh) return b
            b?.recycle()
            return Bitmap.createBitmap(bw, bh, Bitmap.Config.ARGB_8888).also { bitmap = it }
        }

        override fun onDraw(canvas: Canvas) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && canvas.isHardwareAccelerated && drawShared(canvas)) return
            val b = bitmap ?: return
            canvas.drawBitmap(b, (width - b.width) / 2f, (height - b.height) / 2f, paint)
        }

        @RequiresApi(Build.VERSION_CODES.Q)
        private fun drawShared(canvas: Canvas): Boolean {
            val live = source
            if (live != null && live.isAvailable && live.width > 0 && live.height > 0) {
                val node = shared ?: RenderNode("live cover").also { it.setUseCompositingLayer(true, null); shared = it }
                node.setPosition(0, 0, width, height)
                val into = node.beginRecording()
                try {
                    val scale = maxOf(width.toFloat() / live.width, height.toFloat() / live.height)
                    into.translate((width - live.width * scale) / 2f, (height - live.height * scale) / 2f)
                    into.scale(scale, scale)
                    live.draw(into)
                } finally {
                    node.endRecording()
                }
            }
            val node = shared ?: return false
            canvas.drawRenderNode(node)
            return true
        }
    }
}
