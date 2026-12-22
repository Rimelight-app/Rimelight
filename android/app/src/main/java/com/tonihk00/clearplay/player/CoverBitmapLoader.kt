package com.tonihk00.clearplay.player

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.BitmapLoader
import androidx.media3.common.util.UnstableApi
import coil3.SingletonImageLoader
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.SettableFuture
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.ui.components.coverRequest
import coil3.ImageLoader
import coil3.request.CachePolicy
import coil3.request.ImageRequest
import android.net.ConnectivityManager
import androidx.media3.session.MediaSession
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import com.tonihk00.clearplay.ui.components.fullCoverRequest
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * Notification, lock-screen and car artwork through the app's own cover cache (Coil),
 * so it shows offline, for downloads and for music on the phone.
 */
@UnstableApi
class CoverBitmapLoader(
    private val context: Context,
    private val scope: CoroutineScope,
    /** The longer side of the playing song's cover, at most. */
    private val max: Int = maxPx(context),
    /** The playing song's own artwork URI and the sharp one for the system ([ActiveArt]); before the bitmap is handed over. */
    private val onSharp: (Uri, Uri) -> Unit = { _, _ -> },
    private val metered: () -> Boolean = { context.getSystemService(ConnectivityManager::class.java)?.isActiveNetworkMetered != false },
) : BitmapLoader {
    override fun supportsMimeType(mimeType: String) = mimeType.startsWith("image/")

    override fun decodeBitmap(data: ByteArray): ListenableFuture<Bitmap> =
        BitmapFactory.decodeByteArray(data, 0, data.size)?.let { Futures.immediateFuture(it) }
            ?: Futures.immediateFailedFuture(IllegalArgumentException("Not an image"))

    /** The cover a URI names, as the app's screens name it, with the size it asks for. */
    private fun parse(uri: Uri): CoverUris.Request? {
        val app = ClearPlayApp.instance
        // content://<this app>.covers/… (queue items since 1.6.2, CoverUris) or the older clearplay-cover://<coverArt>.
        return when (uri.scheme) {
            "clearplay-cover" -> CoverUris.Request(uri.toString().removePrefix("clearplay-cover://"), 300)
            "content" -> CoverUris.parse(uri, context.packageName, app.client?.server?.baseUrl, CoverProvider.knownDownloadBases(app))
            else -> null
        }
    }

    private suspend fun load(loader: ImageLoader, request: ImageRequest?): Bitmap? =
        (request?.let { loader.execute(it.newBuilder().allowHardware(false).build()) } as? SuccessResult)?.image?.toBitmap()

    private suspend fun thumbnail(art: String, size: Int) =
        load(SingletonImageLoader.get(context), coverRequest(context, ClearPlayApp.instance.client, art, size))

    override fun loadBitmap(uri: Uri): ListenableFuture<Bitmap> =
        playing?.takeIf { it.sharp == uri }?.future ?: start { parse(uri)?.let { thumbnail(it.coverArt, it.bucket) } }.second

    /**
     * The playing song's cover (Media3 asks for it here for the platform session, which the lock
     * screen shows, and for the notification: the same answer for both). Lists, the queue, the
     * widget and the car's rows go other ways and keep their small covers.
     */
    override fun loadBitmapFromMetadata(metadata: MediaMetadata): ListenableFuture<Bitmap>? {
        metadata.artworkData?.let { return decodeBitmap(it) }
        val uri = metadata.artworkUri ?: return null
        val account = account()
        playing?.let {
            // The same cover id on another server is another cover.
            val same = it.account == account && (it.of == uri || it.sharp == uri)
            if (same && !(it.future.isDone && runCatching { it.future.get() }.isFailure)) return it.future
            it.job.cancel() // skipped: the last song's cover isn't needed any more
        }
        return begin(uri, account)
    }

    private fun account() = ClearPlayApp.instance.client?.server?.baseUrl

    private fun begin(uri: Uri, account: String?, before: Uri? = null): ListenableFuture<Bitmap> {
        val now = Playing(uri, account, before)
        var sharp: Uri? = null
        playing = now
        val (job, future) = start {
            val art = parse(uri)?.coverArt ?: return@start null
            val found = best(art) ?: return@start null
            now.quality = found.quality
            val key = listOf(account, art, found.quality, max, found.bitmap.width, found.bitmap.height).joinToString("|")
            sharp = withContext(Dispatchers.IO) {
                val saved = found.saved?.let { runCatching { ClearPlayApp.instance.fullCovers.diskCache?.openSnapshot(it) }.getOrNull() }
                saved.use { ActiveArt.publish(context, key, found.bitmap, it?.data?.toFile(), max) }
            }
            found.bitmap
        }
        now.job = job
        now.future = future
        // First of the listeners, with the bitmap there: the session publishes both at once.
        future.addListener({
            val ready = sharp
            if (ready != null && playing === now && account == account()) {
                now.sharp = ready
                onSharp(uri, ready)
            }
        }, Runnable::run)
        return future
    }

    /** The server is back: the playing song's cover, if it could only be had small, once more. */
    fun retrySmall() {
        val old = playing?.takeIf { it.future.isDone && it.quality != Quality.Full && !it.retried } ?: return
        begin(old.of, account(), old.sharp)
        playing?.retried = true
    }

    private class Playing(val of: Uri, val account: String?, var sharp: Uri?) {
        lateinit var job: Job
        lateinit var future: ListenableFuture<Bitmap>
        var quality: Quality? = null
        var retried = false
    }

    private var playing: Playing? = null

    private enum class Quality { Full, Small }

    /** [saved]: the disk cache key of the file [bitmap] was read from. */
    private class Found(val bitmap: Bitmap, val quality: Quality, val saved: String?)

    /**
     * The sharpest cover there is: the original (saved, or from the server), else the largest of
     * the app's own sizes. A slow server gets [FULL_MS], so there is a cover soon in any case.
     */
    private suspend fun best(art: String): Found? {
        val app = ClearPlayApp.instance
        val original = fullCoverRequest(context, app.client, art, max)
        load(app.fullCovers, original?.newBuilder()?.networkCachePolicy(CachePolicy.DISABLED)?.build())
            ?.let { return Found(it, Quality.Full, original?.diskCacheKey) }
        if (app.connection.online.value) {
            val request = fullCoverRequest(context, app.client, art, max, resized = metered())
            withTimeoutOrNull(FULL_MS) { load(app.fullCovers, request) }?.let { return Found(it, Quality.Full, request?.diskCacheKey) }
        }
        return (thumbnail(art, 600) ?: thumbnail(art, 300) ?: thumbnail(art, 150))?.let { Found(it, Quality.Small, null) }
    }

    /** On [scope] (the service's, main thread); decoding is Coil's, off it. */
    private fun start(load: suspend () -> Bitmap?): Pair<Job, ListenableFuture<Bitmap>> {
        val future = SettableFuture.create<Bitmap>()
        val job = scope.launch {
            val bitmap = load()
            if (bitmap != null) future.set(bitmap) else future.setException(IllegalStateException("No cover"))
        }
        // Cancelled, also with the service: nobody waits for ever.
        job.invokeOnCompletion { e -> if (e != null) future.setException(e) }
        return job to future
    }

    companion object {
        private const val FULL_MS = 5_000L

        /** What Android keeps of a session's cover (it scales larger ones down), within a sane range. */
        fun maxPx(context: Context): Int = MediaSession.getBitmapDimensionLimit(context).coerceIn(600, 1600)
    }
}
