package com.tonihk00.clearplay.player

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.ExifInterface
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import java.io.File
import java.util.concurrent.CopyOnWriteArrayList

/**
 * The playing song's cover as a file for the system's media card (lock screen, notification shade).
 *
 * Android's media controls read a session's artwork *URI* before its bitmap, so the 300 px URI
 * every queue item carries ([CoverUris.BROWSE_BUCKET]) could win over the sharp bitmap
 * [CoverBitmapLoader] hands over. The playing song alone gets a second URI,
 * `content://<app>.covers/now/<token>`, which opens the very image the bitmap was made from. Lists,
 * the queue and the car's rows keep their small covers.
 *
 * A token is a one-way name (cover, account, quality) and only means something while it is in
 * [files]: whatever else is asked for is refused, also after the process was gone.
 */
object ActiveArt {
    const val DIR = "now-covers"
    private const val SEGMENT = "now"
    /** The playing cover, and the ones just before it that a slow reader may still be opening. */
    private const val KEEP = 3
    /** Larger originals (huge PNG scans) are encoded again instead of handed over as they are. */
    private const val MAX_ORIGINAL_BYTES = 6L * 1024 * 1024

    class Entry(val file: File, val mime: String)

    private val files = LinkedHashMap<String, Entry>()
    private val TOKEN = Regex("[0-9a-f]{64}")

    fun uri(packageName: String, token: String): Uri =
        Uri.Builder().scheme("content").authority(CoverUris.authority(packageName)).appendPath(SEGMENT).appendPath(token).build()

    /** Null for anything but the playing song's cover (or one just before it). */
    fun find(uri: Uri, packageName: String): Entry? {
        if (uri.scheme != "content" || uri.authority != CoverUris.authority(packageName)) return null
        val s = uri.pathSegments
        if (s.size != 2 || s[0] != SEGMENT || !TOKEN.matches(s[1])) return null
        return synchronized(files) { files[s[1]] }?.takeIf { it.file.exists() }
    }

    /**
     * Keeps [original] (the untouched file, if it is small enough to show as it is) or [bitmap] under
     * a new name and returns its URI; null when it can't be saved. Not on the main thread.
     */
    fun publish(context: Context, key: String, bitmap: Bitmap, original: File?, max: Int): Uri? = runCatching {
        val token = CoverProvider.sha256(key)
        val dir = File(context.cacheDir, DIR).apply { mkdirs() }
        val uri = uri(context.packageName, token)
        synchronized(files) {
            files.remove(token)?.takeIf { it.file.exists() }?.let { files[token] = it; return@runCatching uri }
        }
        val mime = original?.let { asIs(it, max) }
        val tmp = File.createTempFile("now", ".tmp", dir)
        try {
            if (mime != null) original.copyTo(tmp, overwrite = true)
            else check(tmp.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 95, it) })
            val out = File(dir, token)
            check(tmp.renameTo(out))
            synchronized(files) {
                files[token] = Entry(out, mime ?: "image/jpeg")
                while (files.size > KEEP) files.remove(files.keys.first())
                val kept = files.values.mapTo(HashSet()) { it.file.name }
                dir.listFiles()?.forEach { if (it.name !in kept && !it.name.endsWith(".tmp")) it.delete() }
            }
        } finally {
            tmp.delete()
        }
        uri
    }.getOrNull()

    /** Another account, or the service is gone. */
    fun clear(context: Context) {
        synchronized(files) {
            files.clear()
            File(context.cacheDir, DIR).listFiles()?.forEach { it.delete() }
        }
    }

    /** [file]'s type when every reader shows it as the app does: a common format, no larger than [max], not turned by EXIF. */
    private fun asIs(file: File, max: Int): String? {
        if (file.length() !in 1..MAX_ORIGINAL_BYTES) return null
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, o)
        if (o.outWidth <= 0 || maxOf(o.outWidth, o.outHeight) > max) return null
        val mime = o.outMimeType?.takeIf { it == "image/jpeg" || it == "image/png" || it == "image/webp" } ?: return null
        val turned = runCatching { ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 0) }.getOrDefault(0)
        return mime.takeIf { turned <= ExifInterface.ORIENTATION_NORMAL }
    }
}

/**
 * [raw] as the media session sees it: the same player, but the playing song's published artwork URI
 * is the sharp one once it is ready ([show]), and while it plays the position is this moment's
 * ([played]). The queue's items, the timeline and playback are untouched. Main thread, like the player.
 */
@OptIn(UnstableApi::class)
class ActiveArtPlayer(val raw: Player, private val played: PlayedPosition = PlayedPosition()) : ForwardingPlayer(raw) {
    private val listeners = CopyOnWriteArrayList<Player.Listener>()
    private var from: Uri? = null
    private var to: Uri? = null
    private var last: Pair<MediaMetadata, MediaMetadata>? = null

    init {
        // Before the session's own listener, which reads the position when these come.
        raw.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) = played.settled()
            override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) = played.settled()
        })
    }

    override fun getCurrentPosition(): Long = now(super.getCurrentPosition())

    override fun getContentPosition(): Long = now(super.getContentPosition())

    private fun now(position: Long): Long =
        if (raw.isPlaying) played.of(position, raw.playbackParameters.speed, raw.duration) else position

    override fun addListener(listener: Player.Listener) {
        listeners.addIfAbsent(listener)
        super.addListener(listener)
    }

    override fun removeListener(listener: Player.Listener) {
        listeners.remove(listener)
        super.removeListener(listener)
    }

    override fun getMediaMetadata(): MediaMetadata {
        val m = super.getMediaMetadata()
        val sharp = to
        if (sharp == null || m.artworkUri != from) return m
        last?.let { (of, made) -> if (of === m && made.artworkUri == sharp) return made }
        return m.buildUpon().setArtworkUri(sharp).build().also { last = m to it }
    }

    /** The song whose own artwork is [queueUri] is shown with [sharp] from now on (null: its own again). */
    fun show(queueUri: Uri?, sharp: Uri?) {
        if (from == queueUri && to == sharp) return
        val before = mediaMetadata
        from = queueUri
        to = sharp
        last = null
        val now = mediaMetadata
        if (before != now) listeners.forEach { it.onMediaMetadataChanged(now) }
    }
}
