package com.tonihk00.clearplay.ui.library

import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.tonihk00.clearplay.data.api.SubsonicException
import com.tonihk00.clearplay.data.library.PlaylistEdits
import com.tonihk00.clearplay.data.library.PlaylistEdits.Saved
import com.tonihk00.clearplay.data.library.PlaylistEdits.Seen
import com.tonihk00.clearplay.data.library.timeKey
import com.tonihk00.clearplay.player.QueueTitle
import com.tonihk00.clearplay.ui.attempt
import com.tonihk00.clearplay.ui.player.moved
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * A playlist while it is being edited. Moves and removals show at once and are saved together, [WAIT_MS] after the
 * last one and when leaving. What the server doesn't take is undone: the list goes back to the server's.
 * Main thread only. [scope] outlives the page, so what was done just before leaving is saved too.
 */
@Stable
class PlaylistEditor(
    val id: String,
    /** The list on the server, as far as it is known here. */
    private var seen: Seen,
    private val edits: PlaylistEdits,
    private val scope: CoroutineScope,
    private val say: (String) -> Unit,
) {
    /** [key] stays the same while it moves; a song may be in the list several times. */
    data class Row(val key: String, val id: String)

    /** For Undo. [after]: the row above it (null: it was the first). */
    data class Removed(val row: Row, val after: String?, val index: Int, val title: String)

    var rows by mutableStateOf(rowsOf(seen.ids))
        private set
    /** The page shows its editing side. */
    var editing by mutableStateOf(true)
        private set
    var removed by mutableStateOf<Removed?>(null)
        private set
    /** Saving would remove so many songs that are missing on the server: may it? */
    var question by mutableStateOf<Int?>(null)
        private set
    /** Something isn't saved yet. */
    var busy by mutableStateOf(false)
        private set

    /** As it was before the change that led to the [question]. */
    private var before = rows
    private var mayLose = 0
    private var closed = false
    private var timer: Job? = null
    private val saving = Mutex()
    /** The newest state of the list that is known here, by its time. */
    private var newest = timeKey(seen.changed)

    val ids: List<String> by derivedStateOf { rows.map { it.id } }
    /** Too long to be sent whole: only its name can be changed. */
    val tooLong: Boolean get() = rows.size > PlaylistEdits.MAX_SONGS

    // ---- what the user does ----

    /** The row by its key: its place may be another one's by now. */
    fun move(key: String, to: Int) {
        val from = rows.indexOfFirst { it.key == key }
        if (from >= 0) change(rows.moved(from, to.coerceIn(rows.indices)))
    }

    fun remove(key: String, title: String) {
        val i = rows.indexOfFirst { it.key == key }
        if (i < 0) return
        val r = Removed(rows[i], rows.getOrNull(i - 1)?.key, i, title)
        change(rows.filterIndexed { n, _ -> n != i })
        removed = r
    }

    fun undo(r: Removed) {
        if (removed != r) return
        val above = rows.indexOfFirst { it.key == r.after }
        val at = if (r.after == null) 0 else if (above >= 0) above + 1 else r.index.coerceAtMost(rows.size)
        change(rows.toMutableList().apply { add(at, r.row) })
    }

    fun dismissUndo() { removed = null }

    private fun change(to: List<Row>) {
        if (to == rows) return
        before = rows
        rows = to
        removed = null
        if (ids != seen.ids && seen.missing > mayLose) { busy = true; question = seen.missing } else save(WAIT_MS)
    }

    /** Save: the missing songs may go. */
    fun agree() {
        mayLose = question ?: return
        question = null
        save(if (editing) WAIT_MS else 0)
    }

    /** Cancel: as it was before. */
    fun disagree() {
        if (question == null) return
        question = null
        removed = null
        rows = before
        save(WAIT_MS)
    }

    /** Edit, again: the page hadn't let go of this yet. */
    fun edit() { editing = true }

    /** Done, Back: what isn't saved yet is saved now. */
    fun leave() {
        editing = false
        save(0)
    }

    /** The page is gone: nobody can answer a question any more. */
    fun close() {
        closed = true
        disagree()
        leave()
    }

    /** The app goes to the background. */
    fun saveNow() = save(0)

    /** Gives the list another name; false: that didn't work. */
    suspend fun rename(name: String): Boolean = attempt { QueueTitle.renamed(edits.rename(id, name), name) }.isSuccess

    /** Deletes it; false: that didn't work. */
    suspend fun delete(): Boolean {
        timer?.cancel()
        timer = null
        return attempt { saving.withLock { edits.delete(id); rows = rowsOf(seen.ids); busy = false } }.isSuccess.also { if (!it) save(WAIT_MS) }
    }

    // ---- what the server says ----

    /** Asks the server for the list: it may have been changed elsewhere since the page read it. */
    fun look() { scope.launch { attempt { edits.look(id) }.getOrNull()?.let(::follow) } }

    /** The list was read again. A newer one is taken over, unless something here isn't saved yet: saving finds out by itself. */
    fun follow(now: Seen) {
        if (busy) return
        if (now.changed == seen.changed && now.ids == seen.ids) { seen = now.copy(count = maxOf(now.count, seen.count)); return }
        if ((timeKey(now.changed) ?: return) > (newest ?: return)) show(now)
    }

    private fun know(now: Seen) {
        seen = now
        timeKey(now.changed)?.let { newest = it }
    }

    private fun show(now: Seen) {
        know(now)
        if (ids != now.ids) { rows = rowsOf(now.ids); removed = null }
    }

    private fun save(ms: Long) {
        timer?.cancel()
        timer = null
        if (question != null) return
        busy = saving.isLocked || ids != seen.ids
        if (ids == seen.ids) return // (one on its way looks again when it is done)
        // The wait can be cancelled; a save that is on its way never: nobody would know whether it arrived.
        if (ms == 0L) scope.launch { send() } else timer = scope.launch { delay(ms); timer = null; scope.launch { send() } }
    }

    private suspend fun send() {
        saving.withLock {
            val sent = ids
            if (question != null || sent == seen.ids) return@withLock
            attempt { edits.save(id, seen, sent, mayLose) }.fold({ r ->
                when (r) {
                    is Saved.Done -> if (ids == sent) show(r.now) else {
                        // More was changed meanwhile. Songs added from the player's menu are at the end of the saved list.
                        know(r.now)
                        val n = r.now.ids.size
                        if (n > sent.size && r.now.ids.subList(0, sent.size) == sent) rows = rows + added(r.now.ids.subList(sent.size, n))
                    }
                    is Saved.ChangedElsewhere -> { show(r.now); say(CHANGED) }
                    is Saved.Missing -> if (closed) { show(seen); say(FAILED) } else {
                        // Its files went missing only now, or nobody knew: asked before anything is saved.
                        know(seen.copy(count = seen.ids.size + r.count))
                        before = rowsOf(seen.ids)
                        question = r.count
                    }
                }
            }, { e ->
                show(seen)
                say(FAILED)
                if (e is SubsonicException) look()
            })
        }
        if (timer == null) save(if (editing) WAIT_MS else 0)
    }

    /** Rows for songs that came to the end, with keys nobody has (nor a removed row that can come back). */
    private fun added(ids: List<String>): List<Row> {
        val taken = rows.mapTo(HashSet()) { it.key }.apply { removed?.let { add(it.row.key) } }
        return ids.map { id -> Row(generateSequence(1) { it + 1 }.map { if (it == 1) id else "$id#$it" }.first { taken.add(it) }, id) }
    }

    companion object {
        const val WAIT_MS = 1_000L
        const val CHANGED = "This playlist changed on another device."
        const val FAILED = "Couldn't save the playlist"
        const val OFFLINE = "Editing playlists needs your server."

        /** The same keys as the page's own rows ([SongRows]), so the list stays where it is. */
        private fun rowsOf(ids: List<String>): List<Row> = SongRows.keysOf(ids).mapIndexed { i, k -> Row(k, ids[i]) }
    }
}
