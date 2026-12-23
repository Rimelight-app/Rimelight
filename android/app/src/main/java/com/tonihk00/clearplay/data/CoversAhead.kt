package com.tonihk00.clearplay.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ConcurrentLinkedQueue

/**
 * Loads the albums' covers into the image cache before anybody scrolls to them, so that the grid shows covers
 * instead of empty tiles. Only files, no pictures in memory; [AT_ONCE] at a time; every cover once: [file] remembers
 * them, so one the cache dropped again is loaded when it is shown and not over and over. When: [ClearPlayApp].
 */
internal class CoversAhead(private val file: File, private val load: suspend (art: String) -> Boolean) {
    private val done = ConcurrentHashMap.newKeySet<String>()
    private var read = false

    /** Loads those of [covers] (of the server [base]) that weren't loaded yet. Cancelling it stops it between two covers. */
    suspend fun run(base: String, covers: List<String>) = withContext(Dispatchers.IO) {
        if (covers.isEmpty() || covers.size > MAX) return@withContext
        if (!read) { runCatching { file.readLines() }.getOrNull()?.let(done::addAll); read = true }
        val todo = ConcurrentLinkedQueue(covers.distinct().filter { name(base, it) !in done })
        if (todo.isEmpty()) return@withContext
        file.parentFile?.mkdirs()
        coroutineScope {
            repeat(AT_ONCE) {
                launch {
                    while (true) {
                        val art = todo.poll() ?: break
                        if (load(art)) remember(name(base, art))
                    }
                }
            }
        }
    }

    private fun remember(name: String) {
        if (done.add(name)) synchronized(file) { runCatching { file.appendText(name + "\n") } }
    }

    /** "Clear cache": they may be loaded ahead again. */
    fun forget() {
        done.clear()
        synchronized(file) { file.delete() }
    }

    private fun name(base: String, art: String) = shortHash("$base|$art")

    companion object {
        const val AT_ONCE = 2
        /** Not for bigger libraries: their covers wouldn't fit the image cache. */
        const val MAX = 1_000
        /** What the Albums grid shows. */
        const val PX = 300
    }
}
