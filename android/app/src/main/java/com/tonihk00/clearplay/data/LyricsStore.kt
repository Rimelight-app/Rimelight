package com.tonihk00.clearplay.data

import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.SubsonicClient
import java.io.File

/**
 * The lyrics saved with downloads: [dir]/<song id>.json (1.6.6 §1.6). Each file is written whole next
 * to it and renamed over it (QueueStore's pattern), so a reader never sees half a file; nothing is
 * written when the saved copy is already the same.
 */
class LyricsStore(private val dir: File) {
    private val lock = Any()

    fun file(id: String) = File(dir, id.replace(Regex("[^A-Za-z0-9_-]"), "_") + ".json")

    fun load(id: String): Lyrics? = synchronized(lock) {
        runCatching { SubsonicClient.json.decodeFromString(Lyrics.serializer(), file(id).readText()) }.getOrNull()
    }

    fun has(id: String): Boolean = file(id).exists()

    /** Saves [lyrics] for [id]; false (nothing written) when the saved copy is the same, or on an error. */
    fun save(id: String, lyrics: Lyrics): Boolean = synchronized(lock) {
        if (load(id) == lyrics) return false
        runCatching {
            dir.mkdirs()
            val target = file(id)
            val tmp = File(dir, target.name + ".tmp")
            tmp.writeText(SubsonicClient.json.encodeToString(Lyrics.serializer(), lyrics))
            if (!tmp.renameTo(target)) {
                target.delete()
                if (!tmp.renameTo(target)) error("rename failed")
            }
            true
        }.getOrDefault(false)
    }

    /** Deletes the saved copy of [id]; true when there was one. */
    fun delete(id: String): Boolean = synchronized(lock) { file(id).delete() }

    fun deleteAll() = synchronized(lock) { dir.listFiles()?.forEach { it.delete() }; Unit }
}
