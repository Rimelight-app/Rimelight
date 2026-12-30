package com.tonihk00.clearplay

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.player.QueueTitle
import com.tonihk00.clearplay.ui.library.PlaylistEditor.Companion.CHANGED
import com.tonihk00.clearplay.ui.library.PlaylistEditor.Companion.FAILED
import com.tonihk00.clearplay.ui.library.PlaylistEditor.Companion.OFFLINE
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.0 (F2, F3): playlists are made, filled and edited in the whole app, on the tests' own server. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h1600dp-xhdpi")
class V180PlaylistScreenTest : V180App(V180Server(V180Server.big(40))) {
    private val t = nd.songs.map { it.title }
    private fun list(id: String, name: String, songs: List<Int>, day: Int, owner: String = "toni", readonly: Boolean = false) = nd.songs.let { all ->
        val s = songs.map { all[it % all.size] }
        Playlist(id, name, songCount = s.size, duration = s.sumOf { it.duration }, owner = owner, changed = "2026-11-%02dT10:00:00Z".format(day), readonly = readonly, entry = s)
    }

    private fun open(vararg lists: Playlist = arrayOf(list("a", "Evening walk", (0..11).toList(), 20)), page: String? = "Evening walk") {
        nd.playlists = lists.toList()
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        libraryTab("Playlists")
        if (page != null) { tap(page); await("the page") { seesIcon("Back") }; settle() }
    }

    private fun edit() { tapIcon("Edit playlist"); await("editing") { sees("Done") }; settle() }
    private fun remove(title: String) = tapIcon("Remove $title")
    private fun onServer(id: String = "a") = nd.playlists.first { it.id == id }.entry.map { it.title }
    private fun said(text: String) = await("\"$text\" is said") { texts().keys.any { it == text } }
    private fun saves() = nd.log.count { it.startsWith("createPlaylist") }

    /** The songs' rows on screen, from the top. */
    private fun rows(): List<String> = texts().filterKeys { it in t }.entries.sortedBy { it.value }.map { it.key }
    private fun button(text: String) = rule.onAllNodes(hasText(text) and hasClickAction()).onLast()
    private fun field() = rule.onNode(hasSetTextAction())
    private fun menuOf(title: String) {
        rule.runOnUiThread { rule.onAllNodes(hasText(title) and SemanticsMatcher.keyIsDefined(SemanticsActions.OnLongClick)).fetchSemanticsNodes().first().config[SemanticsActions.OnLongClick].action!!() }
        await("the menu") { sees("Go to album") }; settle()
    }
    private fun back() { rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }; settle() }

    @Test fun aNewPlaylist() {
        open(page = null)
        assertTrue("the first row", texts().getValue("New playlist") < texts().getValue("Evening walk"))
        tap("New playlist")
        button("Save").assertIsNotEnabled()
        field().performTextInput("   "); settle()
        button("Save").assertIsNotEnabled()
        // It doesn't work: the name stays, to try again.
        nd.before = { e, _ -> if (e == "createPlaylist") throw java.io.IOException("gone") else null }
        field().performTextReplacement("  Road trip "); settle()
        button("Save").assertIsEnabled()
        tap("Save")
        said(FAILED)
        assertTrue("still open, with the name", sees("Cancel") && texts().keys.any { "Road trip" in it } || field().fetchSemanticsNode().config[SemanticsProperties.EditableText].text == "  Road trip ")
        nd.before = { _, _ -> null }
        tap("Save")
        said("Created Road trip")
        await("closed") { !sees("Cancel") }
        assertEquals("trimmed", listOf("Evening walk", "Road trip"), nd.playlists.map { it.name })
        await("in the tab") { sees("Road trip") }
        tap("Road trip"); await("its page") { texts().keys.any { it.startsWith("No songs yet") } }
        assertTrue(seesIcon("Edit playlist")); assertTrue(sees("0 songs"))
    }

    @Test fun addedFromTheSongMenu() {
        open(
            list("a", "Evening walk", listOf(0, 1), 20), list("b", "Long drive", listOf(5), 22), list("c", "Kitchen", listOf(2, 3), 10),
            list("d", "Most played", listOf(1), 23, readonly = true), list("e", "Somebody's", listOf(1), 24, owner = "guest"), page = null,
        )
        libraryTab("Songs")
        val song = rows().first { it != t[0] }
        menuOf(song); tapIcon("Add to playlist")
        await("the sheet") { sees("Kitchen") }; settle()
        val tops = texts()
        assertEquals("changed last on top, only what can be filled", listOf("New playlist", "Long drive", "Evening walk", "Kitchen"),
            listOf("New playlist", "Long drive", "Evening walk", "Kitchen", "Most played", "Somebody's").filter { it in tops }.sortedBy { tops[it] })
        tap("Kitchen"); said("Added to Kitchen")
        assertEquals(listOf(t[2], t[3], song), onServer("c"))
        settle(4_000)
        menuOf(song); tapIcon("Add to playlist"); await("the sheet") { sees("Kitchen") }; settle()
        assertTrue("now the first", texts().getValue("Kitchen") < texts().getValue("Long drive"))
        
        // 1.8.2: it is there, so it is asked first; Cancel adds nothing.
        tap("Kitchen"); await("the question") { sees("This song is already in this playlist.") }; settle()
        tap("Cancel"); settle(); assertEquals(3, onServer("c").size); assertEquals(1, updates())
        menuOf(song); tapIcon("Add to playlist"); await("the sheet") { sees("Kitchen") }; settle()
        tap("Kitchen"); await("the question") { sees("Add anyway") }; settle()
        tap("Add anyway"); said("Added to Kitchen. It was there already.")
        assertEquals(2, updates())
        assertEquals(listOf(t[2], t[3], song, song), onServer("c"))
        settle(4_000)
        // Into a new one.
        menuOf(song); tapIcon("Add to playlist"); await("the sheet") { sees("Kitchen") }; settle()
        tap("New playlist"); field().performTextInput("Fresh"); settle(); tap("Save")
        said("Added to Fresh")
        assertEquals(listOf(song), nd.playlists.first { it.name == "Fresh" }.entry.map { it.title })
        // It doesn't work.
        settle(4_000)
        nd.before = { e, _ -> if (e == "updatePlaylist") FAILS else null }
        menuOf(song); tapIcon("Add to playlist"); await("the sheet") { sees("Kitchen") }; settle(); tap("Long drive")
        said(FAILED); assertEquals(1, onServer("b").size)
        settle(4_000)
        // The same from the question: it says so and stays, to try again.
        menuOf(song); tapIcon("Add to playlist"); await("the sheet") { sees("Kitchen") }; settle(); tap("Kitchen")
        await("the question") { sees("Add anyway") }; settle()
        tap("Add anyway"); await("why not") { sees(FAILED) }; assertEquals(4, onServer("c").size); assertTrue(sees("Add anyway"))
        nd.before = { _, _ -> null }
        tap("Add anyway"); await("added") { onServer("c").size == 5 }; await("closed") { !sees("Add anyway") }
    }

    @Test fun albumsAreAdded() {
        open(list("a", "Evening walk", listOf(0, 1, 9), 20), page = null)
        libraryTab("Albums"); tap("Album 00000"); await("the album") { seesIcon("Start radio") || seesIcon("Add to playlist") }; settle()
        tapIcon("Add to playlist"); await("the sheet") { sees("Evening walk") }; settle()
        assertTrue("${texts().keys}", sees("10 songs"))
        tap("Evening walk"); await("the question") { sees("3 of 10 songs are already in this playlist.") }; settle()
        assertTrue(sees("Add 7 new") && sees("Add all 10") && sees("Cancel")); assertEquals(0, updates())
        // One of them comes from another device meanwhile: asked again with what is there now.
        nd.playlists.single().let { l -> kotlinx.coroutines.runBlocking { nd.otherDevice().updatePlaylist(l.id, add = listOf(album0[2])) } }
        val before = updates()
        tap("Add 7 new"); await("asked again") { sees("4 of 10 songs are already in this playlist.") }; settle(); assertEquals(before, updates())
        tap("Add 6 new"); said("Added 6 songs to Evening walk")
        assertEquals(listOf(t[0], t[1], t[9], t[2]) + t.subList(3, 9), onServer())
        settle(4_000); tapIcon("Back")
        val tile = rule.onAllNodes(hasText("Album 00001"), useUnmergedTree = true).fetchSemanticsNodes().first().boundsInRoot.center
        rule.onRoot().performTouchInput { down(tile) }; settle(700); rule.onRoot().performTouchInput { up() }
        settle(); tap("Album 00002")
        for (b in listOf("Play", "Shuffle", "Play next", "Add to queue", "Add to playlist", "Download")) assertTrue(b, target(b).let { it.width >= 47.5f * d && it.height >= 41.5f * d })
        tapIcon("Add to playlist"); await("the sheet") { sees("Evening walk") }; settle()
        tap("Evening walk"); said("Added to Evening walk")
        assertEquals(t.subList(10, 30), onServer().drop(10))
        settle(4_000)
        tap("Album 00000"); settle(); tapIcon("Add to playlist"); await("the sheet") { sees("Evening walk") }; settle(); tap("Evening walk")
        await("the question") { sees("All 10 songs are already in this playlist.") }; settle(); assertFalse(sees("Add all 10"))
        tap("Add anyway"); said("Added to Evening walk. All 10 were there already.")
    }

    private fun updates() = nd.log.count { it.startsWith("updatePlaylist") }
    private val album0 get() = nd.songs.filter { it.album == "Album 00000" }.map { it.id }
    private val d get() = rule.density.density
    private fun target(name: String) = rule.onAllNodes(androidx.compose.ui.test.hasContentDescription(name) and hasClickAction()).onLast().fetchSemanticsNode().touchBoundsInRoot

    @Test fun nothingMovesWhenEditingBeginsAndEnds() {
        open()
        val before = texts().filterKeys { it in t || it == "Evening walk" || it == "12 songs" }
        assertTrue("$before", before.size > 10)
        edit()
        assertEquals(before, texts().filterKeys { it in before })
        tap("Done")
        assertFalse(sees("Rename")); assertEquals(before, texts().filterKeys { it in before })
        assertEquals("nothing to save", 0, saves())
        // Scrolled down as well.
        scrollTo(4); val far = rows(); val at = texts().filterKeys { it in far }
        edit(); assertEquals(at, texts().filterKeys { it in at }); tap("Done"); assertEquals(at, texts().filterKeys { it in at })
    }

    @Test fun removedAndBackAgain() {
        open(); edit()
        remove(t[2])
        assertFalse(t[2] in rows()); assertTrue(sees("11 songs"))
        said("Removed ${t[2]}")
        await("saved") { onServer() == t.subList(0, 12) - t[2] }
        await("the header follows") { sees("11 songs") && nd.playlists.first().duration.let { s -> sees("${s / 60} min %02d s".format(s % 60)) } }
        tap("Undo")
        assertEquals(t.subList(0, 12), rows()); assertFalse(sees("Undo"))
        await("saved again") { onServer() == t.subList(0, 12) }
        assertEquals(2, saves())
        // Undo is still there after Done, and goes by itself.
        remove(t[0]); tap("Done"); assertTrue(sees("Undo"))
        await("saved at once") { onServer() == t.subList(1, 12) }
        await("gone by itself", 30_000) { !sees("Undo") }
        settle(); assertEquals(t.subList(1, 12), rows())
        assertTrue(sees("Play") && seesIcon("Edit playlist"))
    }

    @Test fun draggedToItsPlace() {
        open(); edit()
        fun at(title: String) = rule.onAllNodes(hasText(title), useUnmergedTree = true).onLast().fetchSemanticsNode().boundsInRoot.center
        val from = at(t[1]); val step = at(t[2]).y - from.y
        rule.onRoot().performTouchInput { down(from) }
        settle(700)
        rule.onRoot().performTouchInput { moveBy(Offset(0f, step * 1.4f)) }; settle(200)
        rule.onRoot().performTouchInput { moveBy(Offset(0f, step * .8f)) }; settle(200)
        rule.onRoot().performTouchInput { up() }
        settle()
        val want = listOf(t[0], t[2], t[3], t[1]) + t.subList(4, 12)
        assertEquals(want, rows())
        await("saved") { onServer() == want }
        assertEquals("the song on its way didn't open or play", null, app.player.state.value.current)
        // A tap or a swipe does nothing of the kind.
        rule.onRoot().performTouchInput { down(at(t[4])); moveBy(Offset(0f, -40f)); moveBy(Offset(0f, -40f)); up() }
        settle(3_000); assertEquals(want.toSet(), onServer().toSet()); assertEquals(1, saves())
    }

    /** A row was let go, and before it lies in its place a save fails and the server's list is back: that row moves, not the one that stands where it was. */
    @Test fun theListIsAnotherOneWhenTheRowIsInItsPlace() {
        open(); edit()
        fun at(title: String) = rule.onAllNodes(hasText(title), useUnmergedTree = true).onLast().fetchSemanticsNode().boundsInRoot.center
        val answer = CompletableDeferred<Unit>()
        nd.before = { e, _ -> if (e == "createPlaylist" && !answer.isCompleted) { answer.await(); FAILS } else null }
        remove(t[0]); await("on its way") { nd.log.any { it.startsWith("createPlaylist") } }
        val from = at(t[1]); val step = at(t[2]).y - from.y
        rule.onRoot().performTouchInput { down(from) }
        settle(700)
        rule.onRoot().performTouchInput { moveBy(Offset(0f, step * 1.4f)) }; settle(200)
        rule.onRoot().performTouchInput { moveBy(Offset(0f, step * .8f)) }; settle(200)
        rule.onRoot().performTouchInput { up() }
        rule.mainClock.advanceTimeByFrame()
        // The row needs 180 ms, and time stands still here until the answer was dealt with: then the list is asked for again.
        val n = nd.log.size
        answer.complete(Unit)
        val end = System.nanoTime() + 20_000_000_000
        while (nd.log.drop(n).none { it.startsWith("getPlaylist") }) {
            assertTrue("the failure was noticed", System.nanoTime() < end)
            org.robolectric.shadows.ShadowLooper.idleMainLooper(); tellCompose(); Thread.sleep(5)
        }
        settle()
        val want = listOf(t[0], t[2], t[1]) + t.subList(3, 12)
        assertEquals(want, rows())
        await("saved") { onServer() == want }
    }

    /** The row [title] and what TalkBack can do with it. */
    private fun row(title: String): SemanticsNode = rule.onAllNodes(hasText(title) and SemanticsMatcher.keyIsDefined(SemanticsProperties.StateDescription)).fetchSemanticsNodes().first()
    private fun act(title: String, name: String): Boolean {
        val action = row(title).config[SemanticsActions.CustomActions].first { it.label == name }.action
        return rule.runOnUiThread<Boolean> { action() }.also { settle() }
    }
    private fun can(title: String) = row(title).config.getOrNull(SemanticsActions.CustomActions).orEmpty().map { it.label }

    @Test fun talkBackMovesRows() {
        open(list("a", "Evening walk", (0..39).toList(), 20)); edit()
        assertEquals("1 of 40", row(t[0]).config[SemanticsProperties.StateDescription])
        assertEquals(listOf("Move down"), can(t[0])); assertEquals(listOf("Move up", "Move down"), can(t[1]))
        assertTrue(act(t[0], "Move down"))
        assertEquals("2 of 40", row(t[0]).config[SemanticsProperties.StateDescription])
        assertTrue(act(t[2], "Move up")); assertTrue(act(t[2], "Move up"))
        assertEquals(listOf(t[2], t[1], t[0]), rows().take(3))
        // On and on: it stays in sight, clear of what lies over the list's ends.
        val dock = texts().getValue("Search")
        repeat(30) { assertTrue(act(t[2], "Move down")); assertTrue("step $it: ${texts()[t[2]]} above $dock", texts().getValue(t[2]) in 1 until dock) }
        repeat(30) { assertTrue(act(t[2], "Move up")); assertTrue("step $it", texts().getValue(t[2]) in 1 until dock) }
        assertEquals(listOf("Move down"), can(t[2]))
        scrollTo(40); assertEquals(listOf("Move up"), can(t[39]))
        await("saved") { onServer() == listOf(t[2], t[1], t[0]) + t.subList(3, 40) }
        // Everything there is to tap is big enough.
        scrollTo(0)
        val small = rule.onAllNodes(hasClickAction()).fetchSemanticsNodes().filter { it.boundsInRoot.height > 0 }.filter { it.touchBoundsInRoot.height < 47.5f * d || it.touchBoundsInRoot.width < 47.5f * d }
        assertEquals(emptyList<String>(), small.map { "${it.config.getOrNull(SemanticsProperties.ContentDescription)} ${it.config.getOrNull(SemanticsProperties.Text)} ${it.touchBoundsInRoot.size / d}" })
    }

    @Test fun theArrowAndBackLeaveEditingFirst() {
        open(); edit(); remove(t[0])
        tapIcon("Back")
        assertTrue("the page is still there", sees("Play") && !sees("Done"))
        await("saved") { onServer() == t.subList(1, 12) }
        edit(); back()
        assertTrue("still there", sees("Play") && !sees("Done"))
        back()
        await("and now it closes") { sees("New playlist") }
    }

    @Test fun leavingThePageSaves() {
        open(); edit(); remove(t[0])
        goTo("Search")
        await("saved") { onServer() == t.subList(1, 12) }
        goTo("Library"); settle()
        if (!sees("Evening walk")) libraryTab("Playlists")
        assertFalse("it isn't being edited any more", sees("Done"))
    }

    /** The page is gone when the server turns out to miss a file: nobody can be asked, so nothing is saved, and that is said. */
    @Test fun leftBeforeMissingSongsAreKnown() {
        open(); edit()
        nd.missing = setOf(nd.songs[5].id)
        tapIcon("Remove ${t[0]}", now = true); goTo("Search")
        said(FAILED)
        assertEquals(t.subList(0, 12), onServer()); assertEquals(0, saves())
    }

    @Test fun goingToTheBackgroundSaves() {
        open(); edit(); remove(t[0])
        val before = System.nanoTime()
        rule.activityRule.scenario.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
        // Without the app's clock going on: not the wait of a second.
        while (onServer() != t.subList(1, 12)) { assertTrue("not saved", System.nanoTime() - before < 5_000_000_000); org.robolectric.shadows.ShadowLooper.idleMainLooper(); Thread.sleep(5) }
        rule.activityRule.scenario.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED)
        settle(); assertTrue("still editing", sees("Done"))
    }

    @Test fun listsThatAreNotMine() {
        open(list("a", "Most played", (0..5).toList(), 20, readonly = true), list("b", "Somebody's", (0..5).toList(), 20, owner = "guest"), list("c", "Mine", listOf(1), 1, owner = "Toni"), page = "Most played")
        assertTrue(sees("Play")); assertFalse(seesIcon("Edit playlist"))
        tapIcon("Back"); tap("Somebody's"); settle(); assertTrue(sees("Play")); assertFalse(seesIcon("Edit playlist"))
        tapIcon("Back"); tap("Mine"); settle(); assertTrue(seesIcon("Edit playlist"))
    }

    @Test fun withoutTheServer() {
        open(); edit(); remove(t[0])
        connection(false)
        await("back to the server's list") { rows().firstOrNull() == t[0] }
        assertFalse("not editable", sees("Done"))
        tapIcon("Edit playlist"); said(OFFLINE); assertFalse(sees("Done"))
        settle(4_000)
        tapIcon("Back"); tap("New playlist"); said(OFFLINE); assertFalse(sees("Save"))
        settle(4_000)
        libraryTab("Songs"); menuOf(rows().first()); tapIcon("Add to playlist"); said(OFFLINE)
        assertEquals(t.subList(0, 12), onServer())
        connection(true)
        libraryTab("Playlists"); tap("Evening walk"); settle(); edit(); remove(t[0])
        await("works again") { onServer() == t.subList(1, 12) }
    }

    @Test fun whatTheServerRefusesIsUndone() {
        open(); edit()
        nd.before = { e, _ -> if (e == "createPlaylist") FAILS else null }
        remove(t[0]); said(FAILED)
        settle(); assertEquals(t.subList(0, 12), rows()); assertFalse(sees("Undo")); assertTrue("still editing", sees("Done"))
    }

    @Test fun changedOnAnotherDevice() {
        open()
        // Before: the page may not know it yet.
        nd.change(nd.playlists.first().copy(entry = nd.songs.take(4), songCount = 4))
        edit(); await("the new list") { rows() == t.subList(0, 4) }
        assertFalse(sees(CHANGED))
        // During.
        remove(t[0])
        nd.change(nd.playlists.first().copy(entry = nd.songs.subList(1, 7), songCount = 6))
        said(CHANGED)
        settle(); assertEquals(t.subList(1, 7), rows()); assertEquals(t.subList(1, 7), onServer()); assertEquals(0, saves())
    }

    @Test fun missingSongsAreAskedAbout() {
        nd.missing = setOf(nd.songs[1].id, nd.songs[3].id)
        open(); edit()
        val shown = t.subList(0, 12) - t[1] - t[3]
        assertEquals(shown, rows())
        val text = "2 songs in this playlist are missing on your server. Saving removes them."
        remove(t[0]); assertTrue(sees(text))
        tap("Cancel"); assertFalse(sees(text)); assertEquals(shown, rows()); assertEquals(12, onServer().size)
        // Renaming and adding never ask.
        tap("Rename"); field().performTextReplacement("Walk"); settle(); tap("Save"); await("renamed") { sees("Walk") && !sees("Cancel") }
        assertFalse(sees(text))
        act(t[0], "Move down"); assertTrue(sees(text)); tap("Save")
        await("saved, without them") { onServer() == listOf(t[2], t[0]) + shown.drop(2) }
        remove(t[0]); assertFalse("asked once", sees(text)); await("saved") { onServer() == listOf(t[2]) + shown.drop(2) }
    }

    @Test fun renamed() {
        open(); edit(); tap("Rename")
        assertEquals("Evening walk", field().fetchSemanticsNode().config[SemanticsProperties.EditableText].text)
        field().performTextReplacement(""); settle(); button("Save").assertIsNotEnabled()
        field().performTextReplacement("Night walk"); settle(); tap("Save")
        await("the page has it") { sees("Night walk") && !sees("Cancel") }
        assertEquals(listOf("Night walk"), nd.playlists.map { it.name })
        assertEquals("so has the queue's title", "Night walk", QueueTitle.nowCalled("Evening walk"))
        remove(t[0]); await("this phone's own new name is no other device") { onServer() == t.subList(1, 12) }; assertFalse(sees(CHANGED))
        tap("Done"); tapIcon("Back"); await("so has the tab") { sees("Night walk") }
    }

    @Test fun deleted() {
        open(); edit(); tap("Delete")
        assertTrue(sees("Delete Evening walk?")); tap("Cancel"); assertEquals(1, nd.playlists.size)
        nd.before = { e, _ -> if (e == "deletePlaylist") FAILS else null }
        tap("Delete"); tap("Delete"); said("Couldn't delete the playlist"); assertTrue("still there", sees("Done"))
        nd.before = { _, _ -> null }
        settle(4_000)
        remove(t[0]); tap("Delete"); tap("Delete")
        said("Deleted Evening walk")
        await("the page closes") { !seesIcon("Back") }
        await("gone from the tab") { !sees("Evening walk") && sees("No playlists yet") }
        assertTrue(sees("New playlist")); assertEquals(0, nd.playlists.size)
        assertEquals("the server is asked nothing more for it", 0, saves())
    }

    @Test fun aThousandSongs() {
        open(list("a", "Evening walk", (0 until 1_000).toList(), 20)); edit()
        scrollTo(701)
        val before = texts().filterKeys { it in t }
        await("their songs are read") { rows().size > 8 }
        val row = rule.onAllNodes(SemanticsMatcher("701 of 1000") { it.config.getOrNull(SemanticsProperties.StateDescription) == "701 of 1000" }).fetchSemanticsNodes().single()
        assertTrue("in its place", row.boundsInRoot.top < 400 * d)
        remove(t[700 % 40])
        await("saved", 30_000) { onServer().size == 999 }
        assertTrue("the list stays where it is: $before", texts().keys.any { it in before })
        rule.onAllNodes(SemanticsMatcher("on") { it.config.getOrNull(SemanticsProperties.StateDescription)?.endsWith("of 999") == true }).fetchSemanticsNodes().let { assertTrue("${it.size}", it.size > 5) }
    }

    companion object {
        private const val FAILS = """{"subsonic-response":{"status":"failed","version":"1.16.1","error":{"code":0,"message":"no"}}}"""
    }
}
