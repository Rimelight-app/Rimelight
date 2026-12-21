package com.tonihk00.clearplay.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.os.Build
import android.util.Size
import androidx.core.graphics.scale
import coil3.ImageLoader
import coil3.asImage
import coil3.decode.DataSource
import coil3.fetch.FetchResult
import coil3.fetch.Fetcher
import coil3.fetch.ImageFetchResult
import coil3.request.Options

/** Cover of a song on the phone: the art embedded in the file. */
data class PhoneArt(val songId: String, val size: Int)

class PhoneArtFetcher(private val context: Context, private val data: PhoneArt) : Fetcher {
    override suspend fun fetch(): FetchResult? {
        val uri = PhoneMusic.uriOf(data.songId)
        if (data.size > 600) embedded(uri, data.size)?.let { return result(it) }
        val px = data.size.coerceIn(96, 800)
        val bmp: Bitmap? = if (Build.VERSION.SDK_INT >= 29) {
            runCatching { context.contentResolver.loadThumbnail(uri, Size(px, px), null) }.getOrNull()
        } else {
            null
        } ?: embedded(uri, px, exact = false)
        return bmp?.let(::result)
    }

    private fun result(bmp: Bitmap) = ImageFetchResult(bmp.asImage(), isSampled = true, dataSource = DataSource.DISK)

    /**
     * The picture in the file, null without one. [exact]: at most [px] on its longer side; else the
     * nearest power-of-two reduction that isn't smaller.
     */
    private fun embedded(uri: android.net.Uri, px: Int, exact: Boolean = true): Bitmap? =
        runCatching {
            // Not `use {}`: MediaMetadataRetriever is AutoCloseable only from Android 10, so on
            // Android 8 and 9 that failed (and phone songs had no cover); release() is on all.
            val r = MediaMetadataRetriever()
            try {
                r.setDataSource(context, uri)
                r.embeddedPicture?.let { bytes ->
                    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
                    var sample = 1
                    while (opts.outWidth / (sample * 2) >= px) sample *= 2
                    val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
                    val long = maxOf(bmp?.width ?: 0, bmp?.height ?: 0)
                    if (!exact || bmp == null || long <= px) bmp
                    else bmp.scale((bmp.width * px / long).coerceAtLeast(1), (bmp.height * px / long).coerceAtLeast(1))
                }
            } finally {
                r.release()
            }
        }.getOrNull()

    class Factory(private val context: Context) : Fetcher.Factory<PhoneArt> {
        override fun create(data: PhoneArt, options: Options, imageLoader: ImageLoader): Fetcher = PhoneArtFetcher(context, data)
    }
}
