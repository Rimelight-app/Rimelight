package com.tonihk00.clearplay

import com.tonihk00.clearplay.player.QueueTitle
import com.tonihk00.clearplay.ui.library.PlaylistEditor
import com.tonihk00.clearplay.ui.library.PlaylistEditor.Companion.CHANGED
import com.tonihk00.clearplay.ui.library.PlaylistEditor.Companion.FAILED
import com.tonihk00.clearplay.ui.library.SongRows
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.job
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 1.8.0 F2: a playlist while it is edited, on the tests' own server and on a real Navidrome ([V180PlaylistEditorRigTest]). */
abstract class V180PlaylistEditorCases(host: ListHost) : V180ListCases(host) {
    private val said = ArrayList<String>()

    /** [block] edits the list [id] as its page does: on one thread, in a scope that outlives the page. */
    protected fun edits(id: suspend () -> String, block: suspend Edit.() -> Unit) = runBlocking {
        val work = Job(coroutineContext.job)
        val list = id()
        val e = PlaylistEditor(list, seen(list), edits, CoroutineScope(coroutineContext + work)) { said += it }
        try { Edit(list, e).block() } finally { work.cancelAndJoin() }
    }

    protected inner class Edit(val id: String, val e: PlaylistEditor) {
        val said get() = this@V180PlaylistEditorCases.said
        suspend fun saved(what: String = "saved") { withTimeoutOrNull(20_000) { while (e.busy) delay(10) } ?: throw AssertionError("$what: still busy. $said") }
        fun key(place: Int) = e.rows[place].key
        fun remove(place: Int) = e.remove(key(place), "T$place")
        fun move(from: Int, to: Int) = e.move(key(from), to)
        fun shows(vararg n: Int) = assertEquals(ids(*n), e.ids)
        /** On screen, on the server and on the phone. */
        suspend fun all(vararg n: Int, count: Int = n.size) { shows(*n); hasBoth(id, ids(*n), count) }
    }

    @Test fun movesAndRemovalsAreSavedTogetherASecondLater() = edits({ list(0, 1, 2, 3) }) {
        val time = other.playlist(id).changed
        val began = System.nanoTime()
        move(3, 0); assertTrue("not saved yet", e.busy)
        delay(600)
        remove(1); shows(3, 1, 2)
        delay(600)
        assertEquals("nothing sent for a second after the last one", time, other.playlist(id).changed)
        assertEquals(ids(0, 1, 2, 3), other.playlist(id).entry.map { it.id })
        saved()
        assertTrue(System.nanoTime() - began > 1_600_000_000)
        all(3, 1, 2)
        assertEquals(emptyList<String>(), said)
    }

    @Test fun leavingSavesAtOnce() = edits({ list(0, 1, 2) }) {
        move(0, 2)
        val began = System.nanoTime()
        e.leave(); assertFalse(e.editing)
        saved()
        assertTrue("without the wait", System.nanoTime() - began < 900_000_000)
        all(1, 2, 0)
        // The page is closed at once, the app goes to the background: the same.
        e.edit(); move(0, 1); e.close(); saved(); all(2, 1, 0)
        e.edit(); move(0, 1); e.saveNow(); saved(); all(1, 2, 0)
    }

    @Test fun undoBeforeAndAfterSaving() = edits({ list(0, 1, 0, 2) }) {
        val time = other.playlist(id).changed
        remove(2); shows(0, 1, 2)
        val r = e.removed!!
        assertEquals("T2", r.title)
        e.undo(r); shows(0, 1, 0, 2); assertNull(e.removed)
        saved(); delay(1_200)
        assertEquals("nothing was changed, nothing is sent", time, other.playlist(id).changed)
        e.undo(r); shows(0, 1, 0, 2) // once only

        val keys = e.rows.map { it.key }
        remove(0); saved(); all(1, 0, 2)
        e.undo(e.removed!!); shows(0, 1, 0, 2)
        assertEquals("the same rows", keys, e.rows.map { it.key })
        saved(); all(0, 1, 0, 2)

        // Also after leaving, and with another song gone meanwhile above it.
        remove(3); e.leave(); saved(); all(0, 1, 0)
        e.undo(e.removed!!); saved(); all(0, 1, 0, 2)
        remove(1); val first = e.removed!!
        remove(1); assertFalse("one at a time", e.removed == first)
        e.undo(first); shows(0, 2)
        e.dismissUndo(); assertNull(e.removed)
        saved(); all(0, 2)
        assertEquals(emptyList<String>(), said)
    }

    @Test fun theSameSongTwiceMovesByItself() = edits({ list(1, 1, 2, 1) }) {
        assertEquals("told apart, as on the page", SongRows.keysOf(ids(1, 1, 2, 1)), e.rows.map { it.key })
        val last = key(3)
        move(3, 0); assertEquals(last, key(0))
        remove(2); saved(); all(1, 1, 2)
        assertEquals(last, key(0))
    }

    @Test fun missingSongsAreAskedAboutFirst() = edits({ list(0, 1, 2, 3).also { missing(songs[1]); read() } }) {
        shows(0, 2, 3)
        move(0, 2)
        assertEquals("asked before anything is saved", 1, e.question)
        shows(2, 3, 0) // under the question: what it is about
        delay(1_200)
        assertEquals("nothing is sent meanwhile", 4, other.playlists().first { it.id == id }.songCount)
        e.disagree(); assertNull(e.question); shows(0, 2, 3); assertFalse(e.busy)

        remove(1); assertEquals(1, e.question)
        assertEquals("the pill waits for the answer", "T1", e.removed!!.title)
        e.disagree(); assertNull("nothing to undo", e.removed); shows(0, 2, 3)

        e.close(); remove(0); e.close() // the page is gone, with the question
        assertNull(e.question); assertFalse(e.busy); shows(0, 2, 3)
        delay(300); all(0, 2, 3, count = 4)
    }

    @Test fun afterSaveTheMissingOnesAreGoneAndNotAskedAgain() = edits({ list(0, 1, 2, 3).also { missing(songs[1]); read() } }) {
        remove(1); e.agree(); saved(); all(0, 3)
        e.undo(e.removed!!); assertNull(e.question); saved(); all(0, 2, 3)
        missing(null)
        all(0, 2, 3) // the file is back, the list had to let it go
        assertEquals(emptyList<String>(), said)
    }

    /** The phone doesn't know yet that a file went missing: the server says so just before it is saved. */
    @Test fun aFileThatGoesMissingWhileEditing() = edits({ list(0, 1, 2, 3) }) {
        missing(songs[1])
        suspend fun asked() = withTimeoutOrNull(10_000) { while (e.question == null) delay(10); e.question } ?: throw AssertionError("not asked: $said")
        move(3, 0); assertNull(e.question)
        assertEquals(1, asked()); shows(3, 0, 1, 2)
        e.disagree(); saved(); shows(0, 1, 2, 3)
        assertEquals("nothing is lost", 4, other.playlists().first { it.id == id }.songCount)
        move(3, 0); assertEquals("known by now", 1, e.question)
        e.agree(); saved(); all(3, 0, 2)
        assertEquals(emptyList<String>(), said)
    }

    @Test fun changedElsewhereBeforeEditingShowsTheNewList() = edits({ list(0, 1, 2) }) {
        other.updatePlaylist(id, add = ids(4))
        e.look()
        withTimeoutOrNull(5_000) { while (e.ids.size == 3) delay(10) }
        all(0, 1, 2, 4)
        move(3, 0); saved(); all(4, 0, 1, 2)
        assertEquals(emptyList<String>(), said)
    }

    @Test fun changedElsewhereWhileEditingWins() = edits({ list(0, 1, 2) }) {
        remove(0)
        other.updatePlaylist(id, add = ids(4))
        saved()
        assertEquals(listOf(CHANGED), said)
        all(0, 1, 2, 4)
        assertNull("nothing of ours is left to undo", e.removed)
        remove(3); saved(); all(0, 1, 2)
        other.updatePlaylist(id, name = "Renamed elsewhere")
        move(0, 1); saved()
        assertEquals("a new name is a change too, and nothing is lost by asking again", listOf(CHANGED, CHANGED), said)
        move(0, 1); saved(); all(1, 0, 2)
    }

    /** The library is read again while something isn't saved yet: it stays on screen until the server answers for it. */
    @Test fun aNewerListDoesntCoverWhatIsntSaved() = edits({ list(0, 1, 2) }) {
        remove(0)
        other.updatePlaylist(id, add = ids(4))
        e.follow(edits.look(id)!!)
        shows(1, 2); assertEquals("T0", e.removed?.title)
        saved()
        assertEquals("and then it is said that it gave way", listOf(CHANGED), said)
        all(0, 1, 2, 4)
    }

    /** From the player's song menu, while the list lies under it. */
    @Test fun songsAddedFromThePlayerWhileEditing() = edits({ list(0, 1, 2) }) {
        move(0, 2)
        edits.add(id, ids(4, 1))
        saved()
        all(1, 2, 0, 4, 1)
        assertEquals("rows of their own", 5, e.rows.map { it.key }.toSet().size)
        assertEquals("Mix", edits.rename(id, "Mixed"))
        move(0, 1); saved(); all(2, 1, 0, 4, 1)
        assertEquals(emptyList<String>(), said)
    }

    @Test fun anEmptiedListAndUndo() = edits({ list(0, 1) }) {
        remove(0); remove(0); shows(); saved(); all()
        e.undo(e.removed!!); saved(); all(1)
    }

    @Test fun withoutAnswerItGoesBackToTheServersList() = edits({ list(0, 1, 2) }) {
        host.cut(null)
        remove(0); shows(1, 2); saved()
        assertEquals(listOf(FAILED), said); shows(0, 1, 2); assertNull(e.removed)
        host.mend()
        for (endpoint in listOf("getPlaylists", "getPlaylist", "createPlaylist")) {
            host.cut(endpoint)
            move(0, 2); saved(endpoint); shows(0, 1, 2)
            host.mend()
            assertEquals(endpoint, ids(0, 1, 2), other.playlist(id).entry.map { it.id })
        }
        assertEquals(List(4) { FAILED }, said)
        // Done, but nobody said so: looked up, so it counts.
        host.cut("createPlaylist", done = true)
        move(0, 2); saved(); shows(1, 2, 0)
        host.mend()
        assertEquals(4, said.size); assertEquals(ids(1, 2, 0), other.playlist(id).entry.map { it.id })
        move(0, 2); saved(); all(2, 0, 1)
    }

    @Test fun deletedElsewhere() = edits({ list(0, 1, 2) }) {
        other.deletePlaylist(id)
        move(0, 1); saved()
        assertEquals(listOf(FAILED), said); shows(0, 1, 2)
        assertTrue("gone is gone", e.delete())
        assertFalse(e.rename("Too late"))
        delay(1_300)
        assertTrue(other.playlists().none { it.id == id })
    }

    @Test fun aRenamedListRenamesItsQueue() = edits({ list(0, 1, 2, name = "Sunday") }) {
        move(0, 1)
        assertTrue(e.rename("Monday"))
        assertEquals("Monday", QueueTitle.nowCalled("Sunday"))
        saved(); all(1, 0, 2)
        assertEquals("Monday", lib.playlist(id).name)
        host.cut("updatePlaylist"); assertFalse(e.rename("Tuesday")); host.mend()
        assertEquals("Monday", QueueTitle.nowCalled("Sunday"))
        assertEquals("Monday", other.playlist(id).name)
        assertTrue(e.rename("Sunday")); assertEquals("Sunday", QueueTitle.nowCalled("Sunday"))
        QueueTitle.renames.value = emptyMap()
    }

    @Test fun aThousandSongs() = edits({ (0 until 1_000).map { songs[it % songs.size].id }.let { l -> edits.create("Thousand", l).id!!.also { made += it } } }) {
        val want = e.ids.toMutableList()
        move(999, 0); want.add(0, want.removeAt(999))
        move(0, 500); want.add(500, want.removeAt(0))
        remove(250); want.removeAt(250)
        saved()
        assertEquals(want, e.ids); hasBoth(id, want)
        assertEquals(999, e.rows.map { it.key }.toSet().size)
        assertFalse(e.tooLong)
    }

    /** More is changed while the first save is on its way. */
    @Test fun changesDuringASave() = edits({ list(0, 1, 2, 3) }) {
        move(0, 3); e.saveNow()
        repeat(3) { delay(5); move(0, 1) }
        e.leave(); saved(); all(2, 1, 3, 0)
        assertEquals(emptyList<String>(), said)
    }
}

class V180PlaylistEditorTest : V180PlaylistEditorCases(TestHost()) {
    private val server = (host as TestHost).server
    private fun saves() = server.log.count { it.startsWith("createPlaylist") }

    @Test fun oneRequestForManyMoves() = edits({ list(0, 1, 2, 3) }) {
        repeat(6) { move(0, 3); delay(100) }
        saved()
        assertEquals(1, saves())
    }

    /** Leaving while a save waits for its answer: the later change goes after it, never before or instead. */
    @Test fun aSlowSaveAndMoreChanges() = edits({ list(0, 1, 2) }) {
        val go = CompletableDeferred<Unit>()
        val asked = CompletableDeferred<Unit>()
        server.before = { e, _ -> if (e == "createPlaylist" && asked.complete(Unit)) go.await(); null }
        move(0, 2); e.saveNow(); asked.await()
        shows(1, 2, 0)
        remove(0); e.leave(); delay(200)
        assertTrue(e.busy)
        go.complete(Unit); saved()
        all(2, 0)
        assertEquals(2, saves())
        assertEquals(emptyList<String>(), said)
    }

    /** The answer to the editor's own look comes after a change was made here: the change stays. */
    @Test fun aSlowLook() = edits({ list(0, 1, 2) }) {
        val go = CompletableDeferred<Unit>()
        server.before = { e, _ -> if (e == "getPlaylists") go.await(); null }
        e.look(); delay(50)
        move(0, 2)
        go.complete(Unit); delay(200); shows(1, 2, 0)
        server.before = { _, _ -> null }
        saved(); all(1, 2, 0)
    }

    /** Leaving while the question shows (the connection went): not agreed, so nothing is saved. */
    @Test fun leavingWithTheQuestionOpen() = edits({ list(0, 1, 2).also { missing(songs[1]); read() } }) {
        remove(0); assertEquals(1, e.question)
        e.leave(); delay(100)
        assertEquals("still asked", 1, e.question); assertEquals(0, saves())
        e.agree(); saved(); all(2)
    }

    @Test fun aListTooLongToSendWhole() {
        val long = List(9_901) { "s$it" }
        val e = PlaylistEditor("p", com.tonihk00.clearplay.data.library.PlaylistEdits.Seen("t", long, long.size), edits, scope) {}
        assertTrue(e.tooLong)
    }
}

/** The same against a real Navidrome ([RigHost]). */
class V180PlaylistEditorRigTest : V180PlaylistEditorCases(RigHost())
