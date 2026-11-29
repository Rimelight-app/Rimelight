package com.tonihk00.clearplay.player

import android.net.Uri
import com.tonihk00.clearplay.data.api.Song
import java.security.MessageDigest

/**
 * Cover URIs for Android Auto and the media notification:
 * `content://<applicationId>.covers/<bucket>/<key>`, served by [CoverProvider].
 *
 * The key is one percent-encoded path segment (Uri.Builder.appendPath, read back with
 * lastPathSegment), so the `/` and `:` in download and phone covers are fine. It never holds the
 * server address, a token or a password:
 * - a server cover id as it is (the signed-in server's);
 * - a download's `srv:<base>|<id>`: the id alone when `<base>` is the signed-in server, else
 *   `srv#<hash of base>|<id>` (the base is found again among the known servers);
 * - a phone song's `local:<id>` as it is.
 * The provider also takes `srv:<base>|<id>`, but only for a base it knows (never fetches a URL
 * another app wrote into a URI).
 */
object CoverUris {
    /** Covers for browse lists and queue items (Cover.kt's middle size). */
    const val BROWSE_BUCKET = 300
    private val BUCKETS = setOf(150, 300, 600)

    /** A server cover id: what Navidrome and other Subsonic servers use, nothing that could be a path or URL. */
    private val SERVER_ID = Regex("[A-Za-z0-9._-]{1,128}")
    private val LOCAL = Regex("${Song.LOCAL_PREFIX}[0-9]{1,19}")
    private val HASH = Regex("[0-9a-f]{16}")

    fun authority(packageName: String) = "$packageName.covers"

    /** Short, one-way name for a server address. */
    fun hashOf(base: String): String =
        MessageDigest.getInstance("SHA-256").digest(base.toByteArray()).joinToString("") { "%02x".format(it) }.take(16)

    /** What goes into the URI for [coverArt] (see the class comment). */
    fun keyOf(coverArt: String, currentBase: String?): String {
        if (!coverArt.startsWith("srv:")) return coverArt
        val base = coverArt.removePrefix("srv:").substringBefore('|')
        val id = coverArt.substringAfter('|')
        return if (base == currentBase) id else "srv#${hashOf(base)}|$id"
    }

    fun uri(packageName: String, coverArt: String, currentBase: String?, bucket: Int = BROWSE_BUCKET): Uri =
        Uri.Builder().scheme("content").authority(authority(packageName))
            .appendPath(bucket.toString())
            .appendPath(keyOf(coverArt, currentBase))
            .build()

    /** A checked request: the cover as the app's own screens name it ([Cover.kt] coverRequest) and the size. */
    data class Request(val coverArt: String, val bucket: Int)

    /**
     * Reads [uri] back, or null when it isn't one of ours or names something this app wouldn't
     * show: another authority, an unknown size, `..`, a server id while signed out, a download
     * server that is neither [currentBase] nor in [downloadBases].
     */
    fun parse(uri: Uri, packageName: String, currentBase: String?, downloadBases: Set<String>): Request? {
        if (uri.scheme != "content" || uri.authority != authority(packageName)) return null
        val segments = uri.pathSegments
        if (segments.size != 2) return null
        val bucket = segments[0].toIntOrNull()?.takeIf { it in BUCKETS } ?: return null
        val key = uri.lastPathSegment ?: return null
        if (key.contains("..")) return null
        val known = downloadBases + listOfNotNull(currentBase)
        val coverArt = when {
            key.startsWith(Song.LOCAL_PREFIX) -> key.takeIf { LOCAL.matches(it) }
            key.startsWith("srv:") -> {
                val base = key.removePrefix("srv:").substringBefore('|', missingDelimiterValue = "")
                val id = key.substringAfter('|', missingDelimiterValue = "")
                if (base in known && SERVER_ID.matches(id)) "srv:$base|$id" else null
            }
            key.startsWith("srv#") -> {
                val hash = key.removePrefix("srv#").substringBefore('|', missingDelimiterValue = "")
                val id = key.substringAfter('|', missingDelimiterValue = "")
                val base = known.firstOrNull { hashOf(it) == hash }
                if (HASH.matches(hash) && base != null && SERVER_ID.matches(id)) "srv:$base|$id" else null
            }
            else -> key.takeIf { currentBase != null && SERVER_ID.matches(it) }
        } ?: return null
        return Request(coverArt, bucket)
    }
}
