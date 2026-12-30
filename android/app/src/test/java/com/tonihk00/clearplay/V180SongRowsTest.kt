package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.Playable
import com.tonihk00.clearplay.data.PlaybackSource
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.library.PageSongs
import com.tonihk00.clearplay.ui.library.SongList
import com.tonihk00.clearplay.ui.library.SongRows
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 1.8.0 (D3, D5): long lists in blocks, what a tap queues, and what plays. No Android. */
class V180SongRowsTest {
    private fun song(i: Int) = Song(id = "s$i", title = "Song $i", albumId = "al${i / 10}")
    private fun songs(r: IntRange) = r.map(::song)

    // ---- blocks ----

    /** The list of all songs, 450 of them; [read] says which blocks were read. */
    private inner class All(var total: Int = 450, var name: String = "Song") {
        val read = ArrayList<IntRange>()
        var gate = CompletableDeferred(Unit)
        val rows = SongRows(SongList(total, null, songs(0 until 100), 1)) { _, from, to ->
            read += from until to
            gate.await()
            (from until to).map { song(it).copy(title = "$name $it") }
        }
    }

    @Test fun theListHasItsFullLengthAndOnlyReadsWhatIsShown() = runBlocking {
        val l = All()
        assertEquals(450, l.rows.size)
        assertEquals("Song 99", l.rows[99]!!.title)
        assertNull("not read yet: an empty row in its place", l.rows[300])
        assertEquals("without a song the row still has a key", 300, l.rows.key(300))
        l.rows.show(300, 310)
        assertEquals("its block first, then its neighbours", listOf(300 until 400, 400 until 450, 200 until 300), l.read)
        assertEquals("Song 305", l.rows[305]!!.title)
        assertNull(l.rows[150])
        l.rows.show(300, 310)
        assertEquals("nothing twice", 3, l.read.size)
        assertEquals("every key once", 450 - 100, (0 until 450).filter { it !in 100 until 200 }.map(l.rows::key).toSet().size)
    }

    @Test fun aChangedLibraryReplacesTheRowsOnScreenInOneGo() = runBlocking(Dispatchers.Unconfined) {
        val l = All()
        l.rows.show(250, 260)
        l.read.clear(); l.name = "New"; l.gate = CompletableDeferred()
        val fresh = SongList(449, null, songs(0 until 100), 2)
        val done = async { l.rows.become(fresh) }
        assertEquals("the old rows stay until the new ones are read", "Song 255" to 450, l.rows[255]!!.title to l.rows.size)
        l.gate.complete(Unit); done.await()
        assertEquals("New 255" to 449, l.rows[255]!!.title to l.rows.size)
        assertEquals("the blocks around the screen only", listOf(100 until 200, 200 until 300, 300 until 400), l.read.sortedBy { it.first })
    }

    /** 1.8.2: a fling, a row every 5 ms, over a phone that needs 30 ms for a block. Every row change began the read again. */
    @Test fun aFlingReadsEachBlockOnceAndHasItInTime() = kotlinx.coroutines.test.runTest {
        var begun = 0; var done = 0
        val rows = SongRows(SongList(5_000, null, songs(0 until 100), 1)) { _, from, to -> begun++; kotlinx.coroutines.delay(30); done++; (from until to).map(::song) }
        val top = kotlinx.coroutines.flow.MutableStateFlow(0)
        val reader = launch { top.map { rows.seen(it, it + 11) }.distinctUntilChanged().filterNotNull().collectLatest { rows.show(it, this@runTest) } }
        var empty = 0
        for (row in 0..1_500) { top.value = row; kotlinx.coroutines.delay(5); for (i in row..row + 11) if (rows[i] == null) empty++ }
        println("FLING begun $begun done $done empty $empty")
        assertEquals("never an empty row", 0, empty)
        assertEquals("nothing twice, nothing stopped", begun, done)
        assertEquals("the blocks passed and the next one", 16, begun)
        reader.cancel()
    }

    @Test fun aReadThatIsStillWantedGoesOnAndTheOthersStop() {
        val gates = HashMap<Int, CompletableDeferred<Unit>>(); val stopped = ArrayList<Int>()
        val rows = SongRows(SongList(2_000, null, songs(0 until 100), 1)) { _, from, to ->
            try { CompletableDeferred<Unit>().also { gates[from / 100] = it }.await() } catch (e: kotlinx.coroutines.CancellationException) { stopped += from / 100; throw e }
            (from until to).map(::song)
        }
        val scope = kotlinx.coroutines.CoroutineScope(Dispatchers.Unconfined)
        var show = scope.launch { rows.show(rows.seen(310, 320)!!, scope) }
        assertEquals(setOf(3), gates.keys)
        show.cancel(); show = scope.launch { rows.show(rows.seen(395, 405)!!, scope) }
        assertEquals("block 3 goes on", emptyList<Int>() to setOf(3), stopped.toList() to gates.keys.toSet())
        gates[3]!!.complete(Unit)
        assertEquals("s310", rows[310]!!.id)
        assertEquals("then block 4", setOf(3, 4), gates.keys)
        show.cancel(); scope.launch { rows.show(rows.seen(1_510, 1_520)!!, scope) }
        assertEquals("far away now", listOf(4), stopped)
        gates[15]!!.complete(Unit)
        assertEquals("s1510", rows[1_510]!!.id)
        scope.cancel()
    }

    @Test fun ofAVeryLongListOnlyThePartAroundTheScreenIsKept() = runBlocking {
        val read = ArrayList<Int>()
        val rows = SongRows(SongList(20_000, null, songs(0 until 100), 1)) { _, from, to -> read += from / 100; (from until to).map(::song) }
        for (row in 0 until 20_000 step 50) rows.show(row, row + 11)
        val there = (0 until 200).filter { rows[it * 100] != null }
        println("KEPT ${there.size} blocks of 200, read ${read.size}")
        assertEquals((200 - SongRows.KEEP until 200).toList(), there)
        assertEquals("each once on the way", 199, read.size)
        // Turning round: what was passed last is still there.
        read.clear()
        for (row in 19_900 downTo 17_000 step 50) rows.show(row, row + 11)
        assertEquals("nothing is read again", emptyList<Int>(), read)
        rows.show(10_010, 10_020)
        assertEquals("s10010", rows[10_010]!!.id)
    }

    @Test fun anAnswerForTheListBeforeIsNotPutIntoTheNewOne() = runBlocking(Dispatchers.Unconfined) {
        val l = All()
        l.gate = CompletableDeferred()
        val old = async { l.rows.show(400, 440) }
        val gate = l.gate
        l.gate = CompletableDeferred(Unit)
        l.rows.become(SongList(120, null, songs(0 until 100), 2))
        gate.complete(Unit); old.await()
        assertEquals(120, l.rows.size)
        assertNull(l.rows[410])
    }

    @Test fun aSongThatIsInTwoBlocksForAMomentHasTwoKeys() = runBlocking {
        val rows = SongRows(SongList(200, null, songs(0 until 100), 1)) { _, from, to -> (from until to).map { song(it - 1) } } // one song came in above
        rows.show(0, 120)
        assertEquals("the same song", rows[99]!!.id, rows[100]!!.id)
        assertTrue(rows.key(99) != rows.key(100))
    }

    @Test fun aPlaylistsRowsKeepTheirSongsWhereverTheyMove() = runBlocking {
        val by = (0 until 300).associate { "s$it" to song(it) }
        val gone = HashSet<String>()
        val read: suspend (SongList, Int, Int) -> List<Song> = { l, from, to -> l.ids!!.subList(from, to).filter { it !in gone }.map(by::getValue) }
        val ids = (0 until 300).map { "s$it" }
        val rows = SongRows(SongList(300, ids, songs(0 until 100)), read)
        rows.show(120, 130)
        val key = rows.key(125)
        rows.become(SongList(299, ids - "s7", songs(0 until 100) - song(7) + song(100), 2))
        assertEquals("one row up, the same row", key, rows.key(124))
        assertEquals("s125", rows[124]!!.id)
        // The library has lost one of its songs: an empty row, and the others in their places.
        gone += "s150"
        val again = SongRows(SongList(300, ids, songs(0 until 100)), read)
        again.show(140, 160)
        assertNull(again[150])
        assertEquals("s151", again[151]!!.id)
        // The same song three times: three rows.
        val twice = SongRows(SongList.of(listOf(song(1), song(2), song(1), song(1)))) { _, _, _ -> error("all of it is there") }
        assertEquals(listOf<Any>("s1", "s2", "s1#2", "s1#3"), (0..3).map(twice::key))
    }

    // ---- what a tap queues ----

    @Test fun aLongListQueuesAThousandAroundTheTappedSong() {
        fun q(size: Int, tapped: Int) = SongRows.queue(size, tapped, 1_000).let { (rows, at) -> Triple(rows.first(), rows.last(), at) }
        assertEquals("a short list whole", Triple(0, 599, 300), q(600, 300))
        assertEquals("near its start", Triple(0, 999, 40), q(50_000, 40))
        assertEquals("100 before it", Triple(9_900, 10_899, 100), q(50_000, 10_000))
        assertEquals("near its end", Triple(49_899, 49_999, 100), q(50_000, 49_999))
    }

    /** 1.8.2: the window is worked out, not cut from a list of every row. The same rows as before. */
    @Test fun theWindowIsTheSameAsBefore() {
        fun before(size: Int, tapped: Int, max: Int): Pair<List<Int>, Int> {
            val rows = (0 until size).toList()
            if (rows.size <= max) return rows to tapped
            val from = (tapped - 100).coerceAtLeast(0)
            return rows.subList(from, minOf(rows.size, from + max)) to tapped - from
        }
        for (max in listOf(50, 1_000, Int.MAX_VALUE)) for (size in listOf(1, 99, 100, 101, 999, 1_000, 1_001, 1_350)) for (at in 0 until size step 7) assertEquals("$size/$at/$max", before(size, at, max), SongRows.queue(size, at, max))
        assertEquals(emptyList<Int>() to 0, SongRows.queue(0, 0, 1_000))
    }

    @Test fun offlineOnlyWhatPlaysIsQueued() {
        val even: (Int) -> Boolean = { it % 2 == 0 }
        assertEquals(listOf(0, 2, 4, 6, 8) to 2, SongRows.queue(10, 4, play = even))
        assertEquals("the next one that plays", listOf(0, 2, 4, 6, 8) to 3, SongRows.queue(10, 5, play = even))
        assertEquals("none after it: from the start", listOf(0, 2, 4, 6, 8) to 0, SongRows.queue(10, 9, play = even))
        assertEquals(emptyList<Int>() to 0, SongRows.queue(10, 3) { false })
    }

    @Test fun thePagesButtonsReadOnlyWhatTheyNeed() = runBlocking {
        val asked = ArrayList<Int>()
        val ids = (0 until 5_000).map { "s$it" }
        val page = PageSongs(ids, null, max = 1_000) { asked += it.size; it.map { id -> song(id.drop(1).toInt()) } }
        assertEquals(5_000, page.size)
        assertTrue(page.anyOfServer)
        assertEquals(songs(0 until 1_000), page.toPlay(Playable()))
        assertEquals("any 1,000 of all", true, page.toPlay(Playable(), shuffle = true).let { it.size == 1_000 && it.any { s -> s.id.drop(1).toInt() >= 1_000 } })
        assertEquals("s4000" to 100, page.from(4_000, Playable()).let { (l, at) -> l[at].id to at })
        val offline = Playable(false, setOf("s10", "s4000", "s4001"), setOf("al1", "al400"))
        assertEquals(listOf("s10", "s4000", "s4001"), page.toPlay(offline).map { it.id })
        assertEquals("s4001" to 2, page.from(4_001, offline).let { (l, at) -> l[at].id to at })
        assertEquals("never more than it queues", 1_000, asked.max())
        assertEquals(5_000, page.all().size)
        assertFalse(PageSongs(listOf(Song(id = "local:1", title = "x"))).anyOfServer)
    }

    // ---- what plays ----

    private val downloads = listOf(song(1), song(2), song(35))
    private val phone = Song(id = "local:7", title = "On the phone", albumId = "local-album:1")

    @Test fun whatPlaysForEveryPlaybackSource() {
        for (source in PlaybackSource.entries) {
            val online = Playable.of(hasServer = true, online = true, source, downloads)
            assertTrue("$source, the server answers", online.song("s99") && online.album("al9") && online.song(phone) && online.some)
            val local = Playable.of(hasServer = false, online = false, source, downloads)
            assertTrue("$source, music on this phone", local.song(phone) && local.album("local-album:1") && local.some)

            val offline = Playable.of(hasServer = true, online = false, source, downloads)
            val downloadsPlay = source != PlaybackSource.Server
            assertEquals("$source, offline, a download", downloadsPlay, offline.song("s1"))
            assertEquals("$source, offline, its album", downloadsPlay, offline.album("al0"))
            assertEquals("$source, offline, shuffle library", downloadsPlay, offline.some)
            assertFalse("$source, offline, not downloaded", offline.song("s99") || offline.album("al9"))
            assertTrue("$source, offline, phone music", offline.song(phone) && offline.album("local-album:1"))
        }
        assertFalse("no downloads", Playable.of(true, false, PlaybackSource.Downloads, emptyList()).some)
    }

    @Test fun aListIsCutDownToWhatPlays() {
        val offline = Playable(false, setOf("s1", "s3"), setOf("al0"))
        assertEquals(songs(0..4) to 2, Playable().of(songs(0..4), 2))
        assertEquals(listOf(song(1), song(3)) to 1, offline.of(songs(0..4), 3))
        assertEquals("a grey one: the next that plays", listOf(song(1), song(3)) to 1, offline.of(songs(0..4), 2))
        assertEquals("none after it", listOf(song(1), song(3)) to 0, offline.of(songs(0..4), 4))
        assertEquals(emptyList<Song>() to 0, offline.of(songs(5..9), 2))
        assertFalse(offline.any(listOf("s2", "s4")))
        assertTrue(offline.any(listOf("s2", "s3")))
    }
}
