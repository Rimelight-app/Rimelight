package com.tonihk00.clearplay.data.library

import android.util.Log
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.api.SubsonicException
import kotlinx.coroutines.CancellationException

/** Whether [user] can change this playlist: a smart one chooses its songs itself, and somebody else's is theirs. */
fun Playlist.editableBy(user: String): Boolean = !readonly && validUntil == null && (owner == null || owner.equals(user, ignoreCase = true))

/**
 * Changes to playlists. They go to the server at once (nothing waits here, unlike likes), and after each the
 * playlists are read again and stored, so the phone shows what the server has. Every call throws when the server
 * didn't take the change.
 *
 * Navidrome counts songs whose file is missing in a playlist, but doesn't show them. Taking a song out by its
 * number could so take out another one; a changed list is sent whole instead, which drops the missing ones
 * ([Saved.Missing]: the user is asked first).
 */
class PlaylistEdits(
    private val client: () -> SubsonicClient,
    private val sync: LibrarySync,
    /** A request got no answer. */
    private val lost: () -> Unit = {},
    /** Something was changed. */
    private val changed: () -> Unit = {},
) {
    /**
     * A playlist as the server had it when this phone last looked. [count] also counts the songs it doesn't show.
     * Not [sure]: it was saved like this, but couldn't be read again, so [changed] isn't known.
     */
    data class Seen(val changed: String?, val ids: List<String>, val count: Int, val sure: Boolean = true) {
        val missing: Int get() = (count - ids.size).coerceAtLeast(0)
    }

    sealed interface Saved {
        /** The list is on the server like this now. */
        data class Done(val now: Seen) : Saved
        /** Nothing was saved: another device changed it to this. */
        data class ChangedElsewhere(val now: Seen) : Saved
        /** Nothing was saved: saving would remove so many songs that are missing on the server. */
        data class Missing(val count: Int) : Saved
    }

    /** A change made here, from one state of a list to the next, and the songs it added at the end. */
    private class Own(val from: String?, val to: String?, val added: List<String>)

    private val own = HashMap<String, ArrayDeque<Own>>()
    private fun ownWas(id: String, from: String?, to: String?, added: List<String> = emptyList()) {
        if (from == null || to == null) return
        own.getOrPut(id) { ArrayDeque() }.apply { addLast(Own(from, to, added)); if (size > 20) removeFirst() }
    }

    private suspend fun <T> work(block: suspend (SubsonicClient) -> T): T = try {
        sync.withLists { block(client()) }
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        if (e !is SubsonicException) lost()
        throw e
    }

    /** The playlists as they are now; null: they couldn't be read, or [id] is gone. What was changed is changed all the same. */
    private suspend fun readAgain(c: SubsonicClient, id: String?): Pair<Playlist, List<String>>? = try {
        sync.readLists(c, id)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.w(TAG, "the playlists couldn't be read again: $e")
        if (e !is SubsonicException && e !is android.database.SQLException) lost()
        null
    } finally {
        changed()
    }

    /**
     * [send]s a change. Without an answer it may have arrived all the same: [arrived] looks. Only then it counts as
     * failed, so nobody makes the same change twice.
     */
    private suspend fun <T> sure(arrived: suspend () -> T?, send: suspend () -> T): T = try {
        send()
    } catch (e: CancellationException) {
        throw e
    } catch (e: SubsonicException) {
        throw e
    } catch (e: Exception) {
        runCatching { arrived() }.getOrNull() ?: throw e
    }

    /** The list as it is now, stored; null: it is gone. */
    suspend fun look(id: String): Seen? = work { c -> sync.readLists(c, id)?.let(::seen).also { changed() } }

    private fun seen(now: Pair<Playlist, List<String>>) = Seen(now.first.changed, now.second, maxOf(now.first.songCount, now.second.size))

    private suspend fun SubsonicClient.idsOf(id: String) = playlist(id).entry.map { it.id }

    /** [id]: null where the server doesn't say it. [arrived]: so many of the songs are in the list; the server leaves out those it doesn't have. */
    class Made(val id: String?, val arrived: Int)

    /** [already]: so many of the songs were in the list before. */
    class Added(val arrived: Int, val already: Int)

    /** A new playlist of [songs]. */
    suspend fun create(name: String, songs: List<String>): Made = work { c ->
        val before = c.playlists().mapTo(HashSet()) { it.id }
        val first = songs.take(MAX_SONGS)
        val id = sure({ c.playlists().firstOrNull { it.id !in before && it.name == name }?.id }) {
            c.createPlaylist(name, first)?.id ?: c.playlists().firstOrNull { it.id !in before && it.name == name }?.id
        }
        if (id != null) for (more in songs.drop(MAX_SONGS).chunked(MAX_SONGS)) c.updatePlaylist(id, add = more)
        Made(id, readAgain(c, id)?.second?.size ?: songs.size)
    }

    /**
     * What adding [songs] would repeat: so many of them are in the list already ([there]), and so many more were chosen
     * more than once ([twice]). [new]: the others, each once, in the order they were chosen.
     */
    data class Repeats(val songs: List<String>, val there: Int, val twice: Int, val new: List<String>) {
        val any: Boolean get() = there + twice > 0

        companion object {
            fun of(songs: List<String>, list: Collection<String>): Repeats {
                val had = list.toHashSet()
                val (there, others) = songs.partition { it in had }
                val new = others.distinct()
                return Repeats(songs, there.size, others.size - new.size, new)
            }
        }
    }

    sealed interface Adding {
        class Done(val added: Added) : Adding
        /** Nothing was added: first somebody has to say what is to become of the repeats. */
        class Ask(val repeats: Repeats) : Adding
    }

    /**
     * Adds [songs] at the end, if that repeats nothing, or if the listener [agreed] to it: then all of them, or [onlyNew].
     * They agreed to what they saw; if the list has changed since, they are asked again.
     */
    suspend fun addOrAsk(id: String, songs: List<String>, agreed: Repeats? = null, onlyNew: Boolean = false): Adding = work { c ->
        val list = c.playlist(id)
        val now = Repeats.of(songs, list.entry.map { it.id })
        if (now.any && now != agreed) Adding.Ask(now)
        else Adding.Done(append(c, id, list, if (onlyNew) now.new else songs))
    }

    /** Adds [songs] at the end, whatever is there. */
    suspend fun add(id: String, songs: List<String>): Added = work { c -> append(c, id, c.playlist(id), songs) }

    private suspend fun append(c: SubsonicClient, id: String, before: Playlist, songs: List<String>): Added {
        var there = before.entry.map { it.id }
        val had = there.toHashSet()
        for (part in songs.chunked(MAX_SONGS)) {
            val then = there + part
            sure({ Unit.takeIf { c.idsOf(id) == then } }) { c.updatePlaylist(id, add = part) }
            there = then
        }
        val now = readAgain(c, id)
        if (now != null && now.second.size >= before.entry.size && now.second.subList(0, before.entry.size) == before.entry.map { it.id }) {
            ownWas(id, before.changed, now.first.changed, now.second.drop(before.entry.size))
        }
        return Added(now?.let { it.second.size - before.entry.size } ?: songs.size, songs.count { it in had })
    }

    /** Returns the name it had. */
    suspend fun rename(id: String, name: String): String = work { c ->
        val before = c.playlist(id)
        sure({ Unit.takeIf { c.playlist(id).name == name } }) { c.updatePlaylist(id, name = name) }
        val now = readAgain(c, id)
        if (now != null && now.second == before.entry.map { it.id }) ownWas(id, before.changed, now.first.changed)
        before.name
    }

    suspend fun delete(id: String): Unit = work { c ->
        try {
            sure({ Unit.takeIf { c.playlists().none { it.id == id } } }) { c.deletePlaylist(id) }
        } catch (e: SubsonicException) {
            if (e.code != NOT_FOUND) throw e // somebody else was quicker
        }
        readAgain(c, null)
    }

    /**
     * [wanted] becomes the list, if it still is as [seen]. [mayLose]: so many songs that are missing on the server
     * may be removed by that, as the user was asked.
     */
    suspend fun save(id: String, seen: Seen, wanted: List<String>, mayLose: Int): Saved = work { c ->
        val row = c.playlists().firstOrNull { it.id == id } ?: throw SubsonicException(NOT_FOUND, "Not found")
        val p = c.playlist(id)
        val ids = p.entry.map { it.id }
        val now = Seen(p.changed ?: row.changed, ids, maxOf(row.songCount, ids.size))
        // Renamed here, or songs added from the player's menu, since it was seen: that isn't another device.
        var from = seen
        var list = wanted
        for (o in own[id].orEmpty()) if (from.sure && o.from == from.changed) {
            from = from.copy(changed = o.to, ids = from.ids + o.added)
            list = list + o.added
        }
        val same = if (from.sure && from.changed != null) now.changed == from.changed else ids == from.ids
        // Nobody changed it, and still a song isn't there any more: its file went missing. The server would take it
        // back into the list and go on counting it.
        if (same && ids != from.ids) list = (from.ids - ids.toHashSet()).toHashSet().let { gone -> list.filter { it !in gone } }
        when {
            !same -> { readAgain(c, id); Saved.ChangedElsewhere(now) }
            list == ids -> Saved.Done(now)
            now.missing > mayLose -> Saved.Missing(now.missing)
            else -> {
                sure({ Unit.takeIf { c.idsOf(id) == list } }) {
                    // An empty list is ignored, so the last songs go by number: every number there is, also of the missing ones.
                    if (list.isEmpty()) c.updatePlaylist(id, remove = 0 until now.count) else c.replacePlaylist(id, list)
                }
                val then = readAgain(c, id)
                Saved.Done(if (then != null) seen(then) else Seen(null, list, list.size, sure = false))
            }
        }
    }

    companion object {
        private const val TAG = "RimelightLibrary"
        private const val NOT_FOUND = 70
        /** Navidrome takes at most 10,000 values in one request. A longer list can't be sent whole, so not be reordered. */
        const val MAX_SONGS = 9_900
    }
}
