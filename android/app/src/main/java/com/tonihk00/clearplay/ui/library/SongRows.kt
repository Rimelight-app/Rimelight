package com.tonihk00.clearplay.ui.library

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.snapshots.Snapshot
import com.tonihk00.clearplay.data.Playable
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.screenCache
import kotlinx.coroutines.flow.collectLatest

/**
 * A list of songs as a page gets it. [ids]: every row at once, in order; null for the list of all songs,
 * whose rows are read by their place. [first]: the songs of the first rows, or all of them. [version]
 * changes with the library, so rows that are on screen are read again.
 */
data class SongList(val size: Int, val ids: List<String>?, val first: List<Song>, val version: Any? = null) {
    val complete get() = first.size == size

    companion object {
        fun of(songs: List<Song>) = SongList(songs.size, songs.map { it.id }, songs)
    }
}

/**
 * The rows of a list that can be very long (all songs, a genre, a playlist of 10,000), read from the phone
 * in blocks of [BLOCK] around what is on screen. Every row has its place from the start, so the list has
 * its full length at once and never grows under the finger. Main thread only; [read] isn't.
 */
class SongRows(list: SongList, private val read: suspend (SongList, from: Int, to: Int) -> List<Song>) {
    private class Now(val list: SongList, val keys: List<String>?)

    private var now by mutableStateOf(Now(list, keysOf(list)))
    private var blocks = HashMap<Int, MutableState<List<Song?>?>>()
    /** The blocks on screen last: what a change of the library reads again at once. */
    private var near = 0..0

    init { fill(list) }

    val list: SongList get() = now.list
    val size: Int get() = now.list.size

    private fun fill(l: SongList) {
        for (n in 0..(l.first.size - 1) / BLOCK) {
            val end = minOf(l.size, (n + 1) * BLOCK)
            if (l.first.size >= end && end > n * BLOCK) block(n).value = l.first.subList(n * BLOCK, end)
        }
    }

    private fun block(n: Int) = blocks.getOrPut(n) { mutableStateOf(null) }

    /** The song in row [i]; null while it is being read. */
    operator fun get(i: Int): Song? = block(i / BLOCK).value?.getOrNull(i % BLOCK)

    /**
     * The same for a song wherever it moves to, so a list that changed stays where it is. Of the list of all
     * songs, each block is read by itself: while the library changes, a song could be in two of them for a
     * moment, so its key says which.
     */
    fun key(i: Int): Any = now.keys?.get(i) ?: get(i)?.let { "${it.id}@${i / BLOCK}" } ?: i

    private suspend fun songs(l: SongList, n: Int): List<Song?> {
        val from = n * BLOCK
        val to = minOf(l.size, from + BLOCK)
        val songs = read(l, from, to)
        val ids = l.ids ?: return songs
        if (songs.size == to - from) return songs
        // One the library has lost since: its row stays empty until the list is read again.
        val by = songs.associateBy { it.id }
        return ids.subList(from, to).map { by[it] }
    }

    /** Reads what rows [from]..[to] show, then the blocks next to them. */
    suspend fun show(from: Int, to: Int) {
        val l = list
        if (l.size == 0) return
        val last = (l.size - 1) / BLOCK
        val seen = (from.coerceAtLeast(0) / BLOCK).coerceAtMost(last)..(to.coerceAtLeast(0) / BLOCK).coerceAtMost(last)
        near = seen
        for (n in seen.toList() + (seen.last + 1) + (seen.first - 1)) if (n in 0..last) {
            val b = block(n)
            if (b.value != null) continue
            val songs = songs(l, n)
            if (list === l) b.value = songs
        }
    }

    /** The library changed: the rows on screen are replaced in one go, the others are read when they come on screen. */
    suspend fun become(l: SongList) {
        if (l === list) return
        val keys = if (l.ids == list.ids) now.keys else kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) { keysOf(l) }
        val fresh = if (l.complete) emptyMap() else ((near.first - 1).coerceAtLeast(0)..(near.last + 1)).filter { it * BLOCK < l.size }.associateWith { songs(l, it) }
        Snapshot.withMutableSnapshot {
            val old = blocks
            blocks = HashMap()
            for (n in fresh.keys) old[n]?.let { blocks[n] = it }
            now = Now(l, keys)
            if (l.complete) for ((n, b) in old) if (n * BLOCK < l.size) blocks[n] = b
            fill(l)
            for ((n, songs) in fresh) block(n).value = songs
        }
    }

    companion object {
        const val BLOCK = 100
        /** So many songs are queued at most from the list of all songs and from a genre, and so many of them before the tapped one. */
        const val QUEUE = 1_000
        const val BEFORE = 100

        /** A playlist may hold a song several times; its rows are told apart. */
        private fun keysOf(l: SongList): List<String>? = l.ids?.let(::keysOf)

        fun keysOf(ids: List<String>): List<String> {
            val seen = HashMap<String, Int>(ids.size * 2)
            return ids.map { id -> val n = seen.merge(id, 1, Int::plus)!!; if (n == 1) id else "$id#$n" }
        }

        /**
         * Which rows of a list of [size] go into the queue when row [tapped] is played, and where in them it is:
         * those that [play], at most [max], [BEFORE] of them before it. A row that doesn't play: the next that does.
         */
        fun queue(size: Int, tapped: Int, max: Int = Int.MAX_VALUE, play: ((Int) -> Boolean)? = null): Pair<List<Int>, Int> {
            val rows: List<Int> = if (play == null) (0 until size).toList() else (0 until size).filter(play)
            val at = if (play == null) tapped else rows.binarySearch(tapped).let { if (it >= 0) it else (-it - 1).takeIf { n -> n < rows.size } ?: 0 }
            if (rows.size <= max) return rows to at
            val from = (at - BEFORE).coerceAtLeast(0)
            return rows.subList(from, minOf(rows.size, from + max)) to at - from
        }
    }
}

/** [list]'s rows, kept while the page is in the back stack: coming back shows them at once, wherever it was scrolled to. */
@Composable
fun rememberRows(name: String, list: SongList): SongRows {
    val library = LocalLibrary.current
    val cache = screenCache()
    val rows = remember(library, name) {
        cache.map.getOrPut("rows@$name@${System.identityHashCode(library)}") {
            SongRows(list) { l, from, to ->
                if (l.complete) l.first.subList(from, to)
                else if (l.ids != null) (library as? AppLibrary)?.songsWithIds(l.ids.subList(from, to)).orEmpty()
                else library?.songs(to - from, from).orEmpty()
            }
        } as SongRows
    }
    LaunchedEffect(rows, list) { rows.become(list) }
    return rows
}

/** Reads the blocks of [rows] that [state] shows. [before]: items above the first song. */
@Composable
fun ReadRows(rows: SongRows, state: LazyListState, before: Int = 1) {
    LaunchedEffect(rows, state) {
        snapshotFlow {
            val seen = state.layoutInfo.visibleItemsInfo
            Triple((seen.firstOrNull()?.index ?: 0) - before, (seen.lastOrNull()?.index ?: 0) - before, rows.list)
        }.collectLatest { (from, to) -> rows.show(from, to) }
    }
}

/**
 * The songs a page's buttons are about. Which ones they are is known at once; the songs themselves are read
 * when a button is tapped. At most [max] are queued.
 */
class PageSongs(val ids: List<String>, private val songs: List<Song>?, private val max: Int = Int.MAX_VALUE, private val read: suspend (List<String>) -> List<Song>) {
    constructor(songs: List<Song>) : this(songs.map { it.id }, songs, read = { songs })

    val size get() = ids.size
    /** Songs of a server: they can be downloaded. */
    val anyOfServer by lazy(LazyThreadSafetyMode.NONE) { ids.any { !it.startsWith(Song.LOCAL_PREFIX) } }

    private suspend fun at(rows: List<Int>): List<Song> = songs?.let { s -> rows.map { s[it] } } ?: read(rows.map { ids[it] })

    /** What Play, Play next and Add to queue take: the first ones that play. For Shuffle any of them. */
    suspend fun toPlay(now: Playable, shuffle: Boolean = false): List<Song> {
        val rows = if (now.everything) ids.indices.toList() else ids.indices.filter { now.song(ids[it]) }
        return at(if (shuffle && rows.size > max) rows.shuffled().take(max) else rows.take(max))
    }

    /** What a tap on row [tapped] queues, and where in it that song is. */
    suspend fun from(tapped: Int, now: Playable): Pair<List<Song>, Int> {
        val (rows, at) = SongRows.queue(ids.size, tapped, max, if (now.everything) null else { i -> now.song(ids[i]) })
        return at(rows) to at
    }

    suspend fun all(): List<Song> = at(ids.indices.toList())
}
