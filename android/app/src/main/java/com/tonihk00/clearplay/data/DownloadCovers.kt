package com.tonihk00.clearplay.data

import android.graphics.BitmapFactory
import coil3.ImageLoader
import coil3.annotation.ExperimentalCoilApi
import coil3.decode.BlackholeDecoder
import coil3.request.CachePolicy
import coil3.request.ImageRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.security.MessageDigest

/**
 * The covers of downloaded songs, kept with the downloads (filesDir/download-covers): one file of [PX] per cover. The
 * image cache drops what wasn't seen for long, and "Clear cache" empties it; these files go only with the last
 * download that uses them. [com.tonihk00.clearplay.ui.components.coverRequest] looks here first, online too.
 *
 * A file's name is `<address>-<cover id>`, both hashed: no addresses or ids in the names.
 */
class DownloadCovers(
    private val dir: File,
    /** Other saved addresses of the same server (home, Tailscale): its covers are the same. */
    private val otherAddresses: (base: String) -> List<String> = { emptyList() },
) {
    /** What is there, so that a screen full of covers doesn't ask the file system; null until [open]. */
    @Volatile private var names: Set<String>? = null

    /** Reads what is there (off the main thread). */
    fun open(): Set<String> = synchronized(this) {
        names ?: dir.list().orEmpty().filterNot { it.endsWith(PART) }.toSet().also { names = it }
    }

    /** The kept file of the cover [art] of the server at [base], or null. */
    fun file(base: String, art: String): File? {
        val there = names
        if (there != null && there.isEmpty()) return null
        val id = hash(art)
        fun at(address: String) = "${hash(address)}-$id".takeIf { if (there != null) it in there else dir.resolve(it).exists() }?.let(dir::resolve)
        return at(base) ?: otherAddresses(base).firstNotNullOfOrNull(::at)
    }

    /**
     * Makes the files what the downloads need: [wanted] are the cover ids by server address. [load] gives a cover's
     * picture into a file, or says false when it can't be had now. Files that aren't wanted go, except those of
     * [unsure]: servers of whose downloads not every cover is known now (null: of any). Returns how many are still missing.
     */
    suspend fun keep(wanted: Map<String, Set<String>>, unsure: Set<String>?, load: suspend (base: String, art: String, into: File) -> Boolean): Int = withContext(Dispatchers.IO) {
        open()
        var missing = 0
        val names = HashSet<String>()
        for ((base, arts) in wanted) for (art in arts) {
            val name = "${hash(base)}-${hash(art)}"
            names += name
            if (name in this@DownloadCovers.names.orEmpty()) continue
            dir.mkdirs()
            val part = dir.resolve(name + PART)
            val there = try {
                load(base, art, part) && isPicture(part) && part.renameTo(dir.resolve(name))
            } catch (e: IOException) {
                false // no space left: the image cache has to do
            } finally {
                part.delete()
            }
            if (there) change { it + name } else missing++
        }
        val notSure = (unsure ?: return@withContext missing).map(::hash)
        val gone = open().filter { it !in names && it.substringBefore('-') !in notSure }
        if (gone.isNotEmpty()) {
            change { it - gone.toSet() } // first: nobody is sent to a file that is about to go
            gone.forEach { dir.resolve(it).delete() }
        }
        missing
    }

    private fun change(how: (Set<String>) -> Set<String>) = synchronized(this) { names = how(names.orEmpty()) }

    companion object {
        /** The largest of the sizes the app shows; the smaller ones are made from it. */
        const val PX = 600
        private const val PART = ".part"

        private fun hash(s: String) = shortHash(s)
    }
}

/** A short one-way name. */
internal fun shortHash(s: String): String {
    val b = MessageDigest.getInstance("SHA-256").digest(s.toByteArray())
    return buildString(24) { for (i in 0 until 12) { append(HEX[b[i].toInt() shr 4 and 15]); append(HEX[b[i].toInt() and 15]) } }
}

private const val HEX = "0123456789abcdef"

/** Whether [file] can be shown: a server's error answer comes as "200 OK" too. */
internal fun isPicture(file: File): Boolean =
    BitmapFactory.Options().apply { inJustDecodeBounds = true }.also { BitmapFactory.decodeFile(file.path, it) }.outWidth > 0

/**
 * Loads a cover into the image cache's files and nothing else: no picture in memory. False when it didn't come,
 * or when what came is no picture (that isn't kept).
 */
@OptIn(ExperimentalCoilApi::class)
internal suspend fun ImageLoader.toDisk(request: ImageRequest): Boolean {
    val cache = diskCache ?: return false
    val key = request.diskCacheKey ?: return false
    fun there() = cache.openSnapshot(key)?.use { isPicture(it.data.toFile()) }
    withContext(Dispatchers.IO) { there() }?.let { if (it) return true }
    execute(request.newBuilder().memoryCachePolicy(CachePolicy.DISABLED).decoderFactory(BlackholeDecoder.Factory()).build())
    return withContext(Dispatchers.IO) { there().also { if (it == false) cache.remove(key) } == true }
}
