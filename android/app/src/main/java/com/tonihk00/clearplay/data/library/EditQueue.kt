package com.tonihk00.clearplay.data.library

import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.api.SubsonicException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import java.io.File
import java.time.Instant

/** A like and/or rating that the server doesn't have yet. Only the last of each counts. */
@Serializable
data class WaitingEdit(
    val id: String,
    val liked: Boolean? = null,
    val rating: Int? = null,
    /** When the last of them was made. */
    val timeMs: Long = 0,
    /** What the server has, as far as known: put back if it refuses. */
    val serverStarred: String? = null,
    val serverRating: Int = 0,
    /** Server address and account it was made under. */
    val server: String? = null,
    val user: String? = null,
) {
    val change get() = SyncRules.Change(liked, rating)

    /** Same address, or the same account name: one server is often saved under several addresses (as [com.tonihk00.clearplay.data.PendingScrobble.belongsTo]). */
    fun belongsTo(s: ServerConfig) = server == s.baseUrl || (user != null && user == s.user)
}

/**
 * Likes and ratings made here: shown at once everywhere, kept in a file until the server has them (also
 * over a restart), and sent as soon as it answers. The last change of a song wins.
 *
 * [shown] is what every place that shows a song lays over it ([apply]): songs in the queue, in the
 * player and in the widget were loaded earlier and don't follow the library.
 */
class EditQueue(private val file: File?, private val now: () -> Long = System::currentTimeMillis) {
    /** What a song shows, whatever it was loaded with. */
    data class Shown(val starred: String?, val rating: Int, val timeMs: Long)

    private val lock = Any()
    private val waiting = LinkedHashMap<String, WaitingEdit>()
    private val fileLock = Mutex()
    private val sending = Mutex()
    private var account: ServerConfig? = null

    private val _shown = MutableStateFlow<Map<String, Shown>>(emptyMap())
    val shown: StateFlow<Map<String, Shown>> = _shown

    init {
        for (e in load()) waiting[key(e)] = e
    }

    private fun key(e: WaitingEdit) = key(e.id, e.server, e.user)
    /** One server under two addresses is one account, by its user name; without a name the address tells. */
    private fun key(id: String, server: String?, user: String?) = "$id|${user ?: server}"

    val size: Int get() = synchronized(lock) { waiting.size }

    fun waitingFor(server: ServerConfig): List<WaitingEdit> = synchronized(lock) { waiting.values.filter { it.belongsTo(server) } }

    /** Another account is in use (null: none): its waiting likes are shown, the other's aren't. */
    fun use(server: ServerConfig?) = synchronized(lock) {
        val same = account != null && server != null && (account!!.baseUrl == server.baseUrl || account!!.user == server.user)
        account = server
        if (same) return@synchronized
        _shown.value = if (server == null) emptyMap() else waiting.values.filter { it.belongsTo(server) }.associate { it.id to shownOf(it, null) }
    }

    private fun shownOf(e: WaitingEdit, before: Shown?): Shown = Shown(
        starred = when (e.liked) {
            null -> if (before != null) before.starred else e.serverStarred
            true -> before?.starred ?: Instant.ofEpochMilli(e.timeMs).toString()
            false -> null
        },
        rating = e.rating ?: before?.rating ?: e.serverRating,
        timeMs = e.timeMs,
    )

    fun apply(song: Song, map: Map<String, Shown> = _shown.value): Song {
        val s = map[song.id] ?: return song
        return if (song.starred == s.starred && song.userRating == s.rating) song else song.copy(starred = s.starred, userRating = s.rating)
    }

    /** Likes [song], or takes the like back. Shown at once; [save] and [flush] do the rest. Returns what it shows now. */
    fun toggleLike(song: Song): Shown? = change(song) { SyncRules.Change(liked = it.starred == null) }

    /** Tapping the rating a song already has takes it away, as on the desktop. */
    fun rate(song: Song, stars: Int): Shown? = change(song) { SyncRules.Change(rating = if (stars == it.userRating) 0 else stars) }

    private fun change(song: Song, what: (Song) -> SyncRules.Change): Shown? = synchronized(lock) {
        val server = account ?: return null
        val seen = apply(song)
        val change = what(seen)
        val k = key(song.id, server.baseUrl, server.user)
        val had = waiting[k]
        val merged = (had?.change ?: SyncRules.Change()).then(change)
        val e = WaitingEdit(
            id = song.id, liked = merged.liked, rating = merged.rating, timeMs = now(),
            serverStarred = if (had != null) had.serverStarred else seen.starred, serverRating = had?.serverRating ?: seen.userRating,
            server = server.baseUrl, user = server.user,
        )
        waiting[k] = e
        while (waiting.size > MAX_ITEMS) waiting.remove(waiting.keys.first())
        val s = Shown(
            starred = when (change.liked) { null -> seen.starred; true -> Instant.ofEpochMilli(e.timeMs).toString(); false -> null },
            rating = change.rating ?: seen.userRating, timeMs = e.timeMs,
        )
        _shown.value += song.id to s
        s
    }

    /** What the server refused, and what the song shows again. */
    data class Undone(val id: String, val like: Boolean, val starred: String?, val rating: Int)

    /** How a change gets to the server. */
    interface Sender {
        suspend fun like(id: String, on: Boolean)
        suspend fun rate(id: String, rating: Int)
    }

    /**
     * Sends what waits for [server], oldest first, each like and rating exactly once. Without an answer it
     * stops and everything left goes on waiting. Returns what the server refused.
     */
    suspend fun flush(server: ServerConfig, sender: Sender): List<Undone> = sending.withLock {
        val undone = ArrayList<Undone>()
        for (e in waitingFor(server)) {
            if (!send(e.id, key(e), server, like = true, sender, undone)) break
            if (!send(e.id, key(e), server, like = false, sender, undone)) break
        }
        undone
    }

    /** One part of a waiting change; false: no answer, stop. */
    private suspend fun send(id: String, key: String, server: ServerConfig, like: Boolean, sender: Sender, undone: MutableList<Undone>): Boolean {
        while (true) {
            val e = synchronized(lock) { waiting[key] } ?: return true
            if ((if (like) e.liked else e.rating) == null) return true
            val answer = try {
                if (like) sender.like(id, e.liked!!) else sender.rate(id, e.rating!!)
                SyncRules.Answer.ok
            } catch (x: CancellationException) {
                throw x
            } catch (x: Exception) {
                answerOf(x)
            }
            // The same account name on another server: that one's song isn't known here. It waits for its own.
            if (answer == SyncRules.Answer.refused && e.server != server.baseUrl) return true
            val newer = synchronized(lock) {
                val n = waiting[key] ?: return true
                val changed = if (like) n.liked != e.liked else n.rating != e.rating
                when (SyncRules.sent(answer, changed)) {
                    SyncRules.Sent.keep -> return false
                    SyncRules.Sent.sendNewer -> {
                        if (answer == SyncRules.Answer.ok) waiting[key] = n.withServer(e, like)
                        true
                    }
                    SyncRules.Sent.done -> {
                        settle(key, n.withServer(e, like), like)
                        false
                    }
                    SyncRules.Sent.undo -> {
                        settle(key, n, like)
                        val s = _shown.value[id]
                        val back = Shown(
                            starred = if (like) n.serverStarred else s?.starred ?: n.serverStarred,
                            rating = if (like) s?.rating ?: n.serverRating else n.serverRating, timeMs = now(),
                        )
                        if (s != null) _shown.value += id to back
                        undone += Undone(id, like, back.starred, back.rating)
                        false
                    }
                }
            }
            save()
            if (!newer) return true
        }
    }

    private fun WaitingEdit.withServer(sent: WaitingEdit, like: Boolean) =
        if (like) copy(serverStarred = if (sent.liked == true) serverStarred ?: Instant.ofEpochMilli(sent.timeMs).toString() else null)
        else copy(serverRating = sent.rating ?: serverRating)

    /** One part is no longer waiting. */
    private fun settle(key: String, e: WaitingEdit, like: Boolean) {
        val left = if (like) e.copy(liked = null) else e.copy(rating = null)
        if (left.change.isEmpty) waiting.remove(key) else waiting[key] = left
    }

    /**
     * A read that began at [since] is stored: what the server says about songs changed here before it (and
     * not waiting any more) is what they show now, so a like taken back on another device doesn't stick here.
     */
    suspend fun refreshed(since: Long, read: suspend (List<String>) -> List<Liked>) {
        val ids = synchronized(lock) { _shown.value.filter { (id, s) -> s.timeMs < since && !isWaiting(id) }.keys.toList() }
        if (ids.isEmpty()) return
        val server = read(ids)
        synchronized(lock) {
            var map = _shown.value
            for (l in server) {
                val s = map[l.id] ?: continue
                if (s.timeMs >= since || isWaiting(l.id)) continue
                map = map + (l.id to s.copy(starred = l.starred, rating = l.userRating))
            }
            _shown.value = map
        }
    }

    private fun isWaiting(id: String) = account?.let { waiting.containsKey(key(id, it.baseUrl, it.user)) } == true

    /** Changes a read begun at [since] may not know: those that wait, and those sent since. */
    fun editedSince(since: Long): List<EditedSong> = synchronized(lock) {
        val server = account ?: return emptyList()
        val waits = waitingFor(server).associateBy { it.id }
        _shown.value.filter { (id, s) -> id in waits || s.timeMs >= since }.map { (id, s) ->
            val w = waits[id]
            // Sent meanwhile: both parts as shown. Still waiting: only what waits, the rest is the server's.
            if (w == null || s.timeMs >= since) EditedSong(id, s.starred != null, s.starred, s.rating)
            else EditedSong(id, w.liked, s.starred, w.rating)
        }
    }

    /** Writes the file (off the main thread); the last call wins. */
    suspend fun save() = fileLock.withLock {
        val f = file ?: return@withLock
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO + kotlinx.coroutines.NonCancellable) {
            val all = synchronized(lock) { waiting.values.toList() }
            runCatching {
                val tmp = File(f.parentFile, f.name + ".tmp")
                tmp.writeText(SubsonicClient.json.encodeToString(ListSerializer(WaitingEdit.serializer()), all))
                tmp.renameTo(f)
            }
        }
        Unit
    }

    private fun load(): List<WaitingEdit> = runCatching {
        SubsonicClient.json.decodeFromString(ListSerializer(WaitingEdit.serializer()), file!!.readText())
            .filter { !it.change.isEmpty && now() - it.timeMs < MAX_AGE_MS }
    }.getOrDefault(emptyList())

    companion object {
        private const val MAX_ITEMS = 5_000
        private const val MAX_AGE_MS = 60L * 24 * 3600 * 1000

        /** What a failed request means for the change it carried. */
        fun answerOf(e: Throwable): SyncRules.Answer = when {
            e !is SubsonicException -> SyncRules.Answer.none
            // Wrong or expired login (40, 41 …44): not about this song.
            e.code in 40..44 -> SyncRules.Answer.loginRefused
            // Not the server's own error (another program answered).
            e.code < 0 -> SyncRules.Answer.none
            else -> SyncRules.Answer.refused
        }
    }
}
