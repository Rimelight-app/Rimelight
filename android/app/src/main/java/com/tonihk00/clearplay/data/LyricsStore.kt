package com.tonihk00.clearplay.data

import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.api.withWords
import java.io.File

/**
 * The lyrics saved with downloads. Each file is written whole next to it and renamed over it
 * (QueueStore's pattern), so a reader never sees half a file; nothing is written when the saved copy is
 * already the same.
 *
 * Since 1.8.2 a file belongs to a song of one server: its name has both ("<song id>~<their hash>.json"), so
 * the same id on two servers, or two ids with the same letters, never share one. Files from before
 * ("<song id>.json") are still read, for callers that know where the download with that id came from, unless
 * two ids could have written it ([sharedName]); the next answer that differs replaces them.
 *
 * Answers can come late: [ask] gives a request its place, and a save or delete of an older request, or of one
 * from before the download was removed, does nothing.
 */
class LyricsStore(private val dir: File, private val sharedName: (id: String) -> Boolean = { false }) {
    private val lock = Any()
    private var clock = 0L
    /** The last request that decided about a song; everything before [emptied] is over. */
    private val decided = HashMap<String, Long>()
    private var emptied = 0L

    private fun plain(id: String) = id.replace(Regex("[^A-Za-z0-9_-]"), "_")

    /** The file of [id] on [server]; without a server the one that versions before 1.8.2 wrote. */
    fun file(id: String, server: String? = null) =
        File(dir, plain(id).take(80) + (server?.let { "~" + hash("$it\n$id") } ?: plain(id).drop(80)) + ".json")

    private fun read(f: File): Lyrics? = runCatching {
        withWords(checked(SubsonicClient.json.decodeFromString(Lyrics.serializer(), f.readText())))
    }.getOrNull()

    /** Words whose places aren't in their line (a damaged file) are left out, their line stays. */
    private fun checked(l: Lyrics) = if (!l.wordSynced) l else Lyrics(
        l.lines.map { line -> if (line.spans.all { it.from in 0 until it.to && it.to <= line.text.length }) line else line.copy(spans = emptyList()) },
    )

    private fun old(id: String) = file(id).takeIf { !sharedName(id) && it.exists() }

    fun load(id: String, server: String? = null): Lyrics? = synchronized(lock) {
        if (server == null) read(file(id)) else file(id, server).let { if (it.exists()) read(it) else old(id)?.let(::read) }
    }

    fun has(id: String, server: String? = null): Boolean = file(id, server).exists() || server != null && old(id) != null

    /** A request for lyrics starts now. */
    fun ask(): Long = synchronized(lock) { ++clock }

    private fun decides(id: String, asked: Long?): Boolean {
        val at = asked ?: ++clock
        if (at < emptied || at < (decided[id] ?: 0)) return false
        decided[id] = at
        return true
    }

    /** Saves [lyrics] for [id]; false (nothing written) when the saved copy is the same, on an error, or when [asked] came too late. */
    fun save(id: String, lyrics: Lyrics, server: String? = null, asked: Long? = null): Boolean = synchronized(lock) {
        if (!decides(id, asked) || load(id, server) == lyrics) return false
        val saved = writeWhole(file(id, server), SubsonicClient.json.encodeToString(Lyrics.serializer(), lyrics))
        if (saved && server != null) old(id)?.delete()
        saved
    }

    /** Deletes the saved copy of [id]; true when there was one. */
    fun delete(id: String, server: String? = null, asked: Long? = null): Boolean = synchronized(lock) {
        if (!decides(id, asked)) return false
        val now = file(id, server).delete()
        (server != null && old(id)?.delete() == true) || now
    }

    /** The download of [id] goes, and its lyrics with it. [server]: where it came from; null: not known, so whatever is there for that id. */
    fun remove(id: String, server: String? = null) = synchronized(lock) {
        decides(id, null)
        if (server != null) file(id, server).delete()
        else if (!sharedName(id)) {
            val name = plain(id).take(80) + "~"
            dir.listFiles { f -> f.name.startsWith(name) }?.forEach { it.delete() }
        }
        old(id)?.delete()
        Unit
    }

    fun deleteAll() = synchronized(lock) { emptied = ++clock; dir.listFiles()?.forEach { it.delete() }; Unit }
}

/** 16 hex digits: enough that no two names on one phone meet. */
internal fun hash(text: String): String =
    java.security.MessageDigest.getInstance("SHA-256").digest(text.toByteArray()).take(8).joinToString("") { "%02x".format(it) }

/** [text] in [target], whole or not at all. */
internal fun writeWhole(target: File, text: String): Boolean = runCatching {
    target.parentFile?.mkdirs()
    val tmp = File(target.parentFile, target.name + ".tmp")
    tmp.writeText(text)
    if (!tmp.renameTo(target)) {
        target.delete()
        if (!tmp.renameTo(target)) error("rename failed")
    }
    true
}.getOrDefault(false)
