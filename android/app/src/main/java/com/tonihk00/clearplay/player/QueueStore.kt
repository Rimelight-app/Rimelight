package com.tonihk00.clearplay.player

import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import java.io.File

/**
 * The queue as it was last left on this phone: which account it belongs to, the songs (at most
 * [QueueStore.MAX_SONGS], around the current one), where in them, and the play modes. Stream URLs
 * are never saved (they carry the login token and the bitrate of the time); the items are built
 * again from [songs] when the queue is restored.
 */
@Serializable
data class SavedPlayback(
    /** [QueueStore.keyOf] the server account, or [QueueStore.LOCAL] for "music on this phone". */
    val server: String,
    val songs: List<Song>,
    val index: Int,
    val positionMs: Long,
    val shuffle: Boolean = false,
    /** Player.REPEAT_MODE_*. */
    val repeat: Int = 0,
    /** Shuffle library: random songs keep being added as the queue runs out. */
    val endless: Boolean = false,
    /** Keep playing similar music: the song its last refill was asked for (asked once per song, also after a restart). */
    val similarFor: String? = null,
    /** The name every song was queued under (a playlist, Favourite songs; [QueueTitle]), or null. */
    val queueName: String? = null,
    /** This phone's clock when it was written (only to say how old it is). */
    val savedAt: Long = 0,
)

/** Where in the saved queue playback is, and its modes: what changes while the songs stay the same. */
@Serializable
data class SavedPosition(
    /** Counts within the songs that [QueueStore.save] was given (its window of the queue). */
    val index: Int,
    val positionMs: Long,
    val shuffle: Boolean = false,
    val repeat: Int = 0,
    val endless: Boolean = false,
    val similarFor: String? = null,
    val savedAt: Long = 0,
)

/**
 * filesDir/queue.json and, next to it, position.json, written by the player service (same pattern as
 * ScrobbleQueue): a file is written whole next to its old version and renamed over it, so a crash
 * mid-write never leaves half a queue. Read when the app restarts playback after Android killed it
 * (Media3 playback resumption, the media button, the Resume shortcut, the widget).
 *
 * queue.json holds the songs, and where playback was when they were written. It is written only when
 * the songs change. position.json holds what changes meanwhile ([SavedPosition]) and is a few bytes
 * long. Both carry the same stamp. Without a stamp (a queue.json from before 1.8.0, or written by
 * 1.7.3 after going back to it), or with different ones (killed between the two writes), queue.json's
 * own values count: a position never lands on another queue's songs.
 */
class QueueStore(private val file: File) {
    private val lock = Any()
    private val position = File(file.parentFile, "position.json")

    /** The stamp of the queue.json that this process wrote last. */
    private var written: String? = null

    /** Writes the songs. [stamp]: what [savePosition] names them by. False when they couldn't be written. */
    fun save(p: SavedPlayback, stamp: String = newStamp()): Boolean = synchronized(lock) {
        val root = json.encodeToJsonElement(SavedPlayback.serializer(), p) as JsonObject
        write(file, JsonObject(root + (STAMP to JsonPrimitive(stamp)))).also { written = if (it) stamp else null }
    }

    /** Writes only the position in the songs saved under [stamp]. False when those aren't what queue.json holds: then the songs are to be written again. */
    fun savePosition(p: SavedPosition, stamp: String): Boolean = synchronized(lock) {
        if (written != stamp) return false
        val root = json.encodeToJsonElement(SavedPosition.serializer(), p) as JsonObject
        write(position, JsonObject(root + (STAMP to JsonPrimitive(stamp))))
    }

    private fun write(to: File, what: JsonObject): Boolean = runCatching {
        to.parentFile?.mkdirs()
        val tmp = File(to.parentFile, to.name + ".tmp")
        tmp.writeText(what.toString())
        tmp.renameTo(to) || (to.delete() && tmp.renameTo(to))
    }.getOrDefault(false)

    private fun read(from: File): JsonObject? = runCatching { json.parseToJsonElement(from.readText()).jsonObject }.getOrNull()

    /**
     * The saved queue, or null if there is none or it can't be read. A song entry that can't be
     * read (an old or broken entry) is dropped on its own; the rest of the queue is kept, and the
     * index follows the songs that remain.
     */
    fun load(): SavedPlayback? = synchronized(lock) {
        val root = read(file) ?: return null
        val server = root.str("server") ?: return null
        // Where playback was: from position.json if it belongs to these songs, else as queue.json has it.
        val at = root.str(STAMP)?.let { stamp -> read(position)?.takeIf { it.str(STAMP) == stamp } } ?: root
        val savedIndex = at.str("index")?.toIntOrNull() ?: 0
        val songs = ArrayList<Song>()
        var index = -1
        var currentKept = false
        (root["songs"] as? JsonArray ?: JsonArray(emptyList())).forEachIndexed { i, el ->
            val song = runCatching { json.decodeFromJsonElement<Song>(el) }.getOrNull()?.takeIf { it.id.isNotBlank() }
                ?: return@forEachIndexed
            if (i == savedIndex) { index = songs.size; currentKept = true }
            // The saved current song is gone: start at the next one that is still there.
            if (index < 0 && i > savedIndex) index = songs.size
            songs += song
        }
        if (songs.isEmpty()) return null
        return SavedPlayback(
            server = server,
            songs = songs,
            index = (if (index < 0) songs.size - 1 else index).coerceIn(0, songs.size - 1),
            positionMs = if (currentKept) (at.str("positionMs")?.toLongOrNull() ?: 0L).coerceAtLeast(0) else 0L,
            shuffle = at.str("shuffle")?.toBooleanStrictOrNull() ?: false,
            repeat = at.str("repeat")?.toIntOrNull() ?: 0,
            endless = at.str("endless")?.toBooleanStrictOrNull() ?: false,
            similarFor = at.str("similarFor"),
            queueName = root.str("queueName"),
            savedAt = at.str("savedAt")?.toLongOrNull() ?: 0L,
        )
    }

    private fun JsonObject.str(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull

    /** Drops the saved queue (sign-out). */
    fun clear() = synchronized(lock) {
        written = null
        file.delete()
        position.delete()
        Unit
    }

    companion object {
        const val LOCAL = "local"
        private const val STAMP = "stamp"

        /** Names one written queue.json; never the same twice, also after a restart. */
        fun newStamp(): String = java.util.UUID.randomUUID().toString()

        /** At most this many songs are kept: up to 100 before the current one, the rest after. */
        const val MAX_SONGS = 1000
        private const val MAX_BEFORE = 100

        private val json = Json {
            ignoreUnknownKeys = true
            coerceInputValues = true
            isLenient = true
            encodeDefaults = true
        }

        /** Same account = same address and user name. */
        fun keyOf(server: ServerConfig) = "${server.user}@${server.baseUrl}"

        fun keyOf(client: SubsonicClient?) = client?.let { keyOf(it.server) } ?: LOCAL

        /** At most [MAX_SONGS] songs around [index], and where [index] lands in them. */
        fun window(songs: List<Song>, index: Int): Pair<List<Song>, Int> {
            val keep = windowOf(songs.size, index)
            return if (keep.count() == songs.size) songs to index else songs.subList(keep.first, keep.last + 1).toList() to index - keep.first
        }

        /** Which of [size] songs [window] keeps. */
        fun windowOf(size: Int, index: Int): IntRange {
            if (size <= MAX_SONGS || index !in 0 until size) return 0 until size
            val start = index - minOf(index, MAX_BEFORE)
            return start until minOf(size, start + MAX_SONGS)
        }
    }
}
