package com.tonihk00.clearplay.player

import com.tonihk00.clearplay.data.api.Song
import java.util.concurrent.ConcurrentHashMap

/**
 * The songs of the queue, in memory, by id and server. A queue item only carries those two (and the
 * plain metadata that the notification, Bluetooth and the car show); [toSong] looks the song up here.
 * Before 1.8.0 every item carried its song as JSON, which was decoded again at each song change, for
 * the whole queue and on the main thread.
 *
 * One per process: the player service and the app's screens run in the same one. Any thread.
 */
object SongBook {
    private data class Key(val id: String, val server: String?)

    private class Entry(val song: Song, val at: Long) {
        /** It has been in the queue: once it isn't any more, it can go. */
        @Volatile var queued = false
    }

    private val songs = ConcurrentHashMap<Key, Entry>()

    /** Items are built before they reach the queue (off the main thread, and across to the session): that long a new song is kept. */
    private const val ON_ITS_WAY_MS = 60_000L

    /** Tests: the clock (time since boot). */
    @androidx.annotation.VisibleForTesting
    @Volatile var clock: () -> Long = { System.nanoTime() / 1_000_000 }

    val size: Int get() = songs.size

    fun put(song: Song) { songs[Key(song.id, song.server)] = Entry(song, clock()) }

    fun get(id: String, server: String?): Song? = songs[Key(id, server)]?.song

    /**
     * The queue is now these songs (id and server): every other one is let go, except those still on
     * their way into it. The Undo entry and the widget keep their songs themselves.
     */
    fun queueIs(items: List<Pair<String, String?>>) {
        val now = clock()
        val keep = HashSet<Key>(items.size * 2)
        for ((id, server) in items) {
            val key = Key(id, server)
            if (keep.add(key)) songs[key]?.queued = true
        }
        songs.entries.removeAll { (key, entry) -> key !in keep && (entry.queued || now - entry.at > ON_ITS_WAY_MS) }
    }

    @androidx.annotation.VisibleForTesting
    fun clear() = songs.clear()
}
