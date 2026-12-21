package com.tonihk00.clearplay.live

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.SurfaceTexture
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.widget.FrameLayout
import androidx.media3.common.Player
import androidx.media3.common.VideoSize

/**
 * A place's live cover on screen. The stream's player draws into one of its places' views (the
 * output, LiveCovers.route); every other view of the stream copies that picture at each new frame,
 * so all places show the same decoded frame, like the desktop's captureStream(). Transparent until
 * it has a picture: the still cover underneath shows through.
 */
class LiveCoverView(context: Context) : FrameLayout(context), TextureView.SurfaceTextureListener {
    private val texture = TextureView(context).apply { isOpaque = false }
    private val copy = CopyView(context)
    private var surface: Surface? = null
    /** The player drawing into this view (it is its stream's output), or null. */
    private var drawing: Player? = null

    /** The hold this view shows (LiveCovers.attach / detach). */
    internal var video: LiveVideo? = null
    /** At each new frame while this view is the output: the other views copy it. */
    internal var onFrame: (() -> Unit)? = null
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
        surface?.let { player.setVideoSurface(it) }
    }

    internal fun stopDrawing(player: Player) {
        if (drawing !== player) return
        drawing = null
        onFrame = null
        surface?.let { player.clearVideoSurface(it) }
    }

    /** Copies [source]'s picture (its stream's output) into this view. */
    internal fun copyFrom(source: LiveCoverView) {
        if (width <= 0 || height <= 0 || !source.texture.isAvailable || !source.hasPicture) return
        val bmp = copy.bitmapFor(width, height, source.videoSize)
        source.texture.getBitmap(bmp)
        // Before Android 10, getBitmap(Bitmap) writes the pixels without telling the renderer, which then
        // keeps drawing the first upload of this bitmap (the copy froze on Android 8). setPixel marks the
        // pixels changed, so the new frame is uploaded.
        bmp.setPixel(0, 0, bmp.getPixel(0, 0))
        copy.visibility = View.VISIBLE
        copy.invalidate()
        // A picture that moves over from another place is there at once.
        animate().cancel()
        shown = true
        alpha = 1f
    }

    /** The output has drawn at least one frame since it became the output. */
    private var hasPicture = false

    override fun onSurfaceTextureAvailable(st: SurfaceTexture, width: Int, height: Int) {
        surface = Surface(st)
        drawing?.setVideoSurface(surface)
    }

    override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, width: Int, height: Int) = centreCrop()

    override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean {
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
        onFrame?.invoke()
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

    /** The copied picture: the whole frame at the clip's shape, drawn centre-cropped. */
    private class CopyView(context: Context) : View(context) {
        private var bitmap: Bitmap? = null
        private val paint = Paint(Paint.FILTER_BITMAP_FLAG)

        fun bitmapFor(w: Int, h: Int, size: VideoSize): Bitmap {
            val video = if (size.width > 0 && size.height > 0) size.width * size.pixelWidthHeightRatio / size.height else 1f
            // Cover the view: one side matches, the other overflows and is cropped when drawn.
            val (bw, bh) = if (video > w.toFloat() / h) (h * video).toInt().coerceAtLeast(1) to h else w to (w / video).toInt().coerceAtLeast(1)
            val b = bitmap
            if (b != null && b.width == bw && b.height == bh) return b
            b?.recycle()
            return Bitmap.createBitmap(bw, bh, Bitmap.Config.ARGB_8888).also { bitmap = it }
        }

        override fun onDraw(canvas: Canvas) {
            val b = bitmap ?: return
            canvas.drawBitmap(b, (width - b.width) / 2f, (height - b.height) / 2f, paint)
        }
    }
}
