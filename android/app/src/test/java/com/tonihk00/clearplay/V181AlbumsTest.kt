package com.tonihk00.clearplay

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performTextInput
import com.tonihk00.clearplay.data.AlbumSort
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.library.AlbumOrder
import com.tonihk00.clearplay.ui.shell.AppRoot
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.1 (D): the Albums tab in other orders, and the queue as a playlist; the whole app on the tests' own server. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V181AlbumsTest : V180App(V180Server(List(60) { i ->
    // Some without a year, some never played.
    V180Server.song("s$i", "Song $i", "Album %02d".format(i), "Artist ${i % 7}", year = if (i % 9 == 0) null else 1970 + i * 13 % 50, playCount = if (i % 4 == 0) i % 11 else 0)
})) {
    private val byName get() = nd.albums.map { it.name }
    private val names by lazy { nd.albums.mapTo(HashSet()) { it.name } }

    private fun open(restoration: StateRestorationTester? = null) {
        signIn()
        if (restoration == null) show() else { restoration.setContent { ClearPlayTheme { AppRoot() } }; settle() }
        run { app.appLibrary!!.sync.join() }
        settle()
    }

    /** The albums on screen in reading order. */
    private fun tiles(): List<String> = rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Text), useUnmergedTree = true).fetchSemanticsNodes(atLeastOneRootRequired = false)
        .mapNotNull { n -> n.config[SemanticsProperties.Text].firstOrNull()?.text?.takeIf { it in names }?.let { it to n.boundsInRoot } }
        .filter { it.second.height > 0 }.sortedWith(compareBy({ it.second.top }, { it.second.left })).map { it.first }

    private fun sortBy(sort: AlbumSort) { tapIcon("Sort albums"); await("the orders") { sees(AlbumSort.Year.label) }; tap(sort.label); await("in use") { app.settings.state.value.albumSort == sort }; settle() }
    private fun stored(sort: AlbumSort) = run { app.appLibrary!!.albumsBy(sort, Int.MAX_VALUE, 0) }.map { it.name }
    private fun listen(album: String, at: Long) { run { app.appLibrary!!.listened(nd.songs.first { it.album == album }.id, at) }; settle() }
    private fun said(text: String) = await("\"$text\" is said") { texts().keys.any { it == text } }

    @Test fun everyOrderHasEveryAlbum() {
        signIn()
        run { app.appLibrary!!.sync.join() }
        run { app.appLibrary!!.listened("s31", 2_000_000_000_000); app.appLibrary!!.listened("s5", 2_000_000_100_000); app.appLibrary!!.listened("s5", 2_000_000_200_000) }
        val albums = nd.albums
        assertEquals(byName, stored(AlbumSort.Name))
        assertEquals("those never played follow by name", listOf("Album 05", "Album 31") + (byName - "Album 05" - "Album 31"), stored(AlbumSort.Played))
        val plays = albums.associate { it.name to it.playCount } + mapOf("Album 05" to 2, "Album 31" to 1)
        assertEquals(byName.sortedByDescending { plays.getValue(it) }, stored(AlbumSort.Plays))
        assertEquals("no year: last", albums.sortedByDescending { it.year ?: 0 }.map { it.name }, stored(AlbumSort.Year))
        assertEquals(albums.sortedWith(compareByDescending<com.tonihk00.clearplay.data.api.Album> { it.created }.thenByDescending { it.id }).map { it.name }, stored(AlbumSort.Added))
        assertEquals("a part of it", stored(AlbumSort.Year).take(7), run { app.appLibrary!!.albumsBy(AlbumSort.Year, 7, 0) }.map { it.name })
    }

    @Test fun anotherOrderStartsAtTheTopAndIsKept() {
        open()
        assertEquals(byName.take(4), tiles().take(4))
        scrollTo(40)
        assertFalse(byName[0] in tiles())
        sortBy(AlbumSort.Year)
        val years = stored(AlbumSort.Year)
        assertEquals("from the start", years.take(4), tiles().take(4))
        val button = rule.onAllNodesWithContentDescription("Sort albums").fetchSemanticsNodes().single()
        assertEquals("says which", AlbumSort.Year.label, button.config.getOrNull(SemanticsProperties.StateDescription))
        scrollTo(59)
        assertTrue("to its end", years.last() in tiles())
        // Only the Albums tab has an order.
        libraryTab("Artists"); assertFalse(seesIcon("Sort albums"))
        assertTrue(seesIcon("Shuffle library"))
        libraryTab("Albums"); assertTrue(seesIcon("Sort albums"))
        assertTrue("the place it was left at", years.last() in tiles())
        // An album opens from its tile and Back finds the same place.
        val there = tiles()
        tap(years.last()); await("the album") { sees("ALBUM") }; tapIcon("Back")
        assertEquals(there, tiles())
        val kept = app.settings.state.value
        fun backup(sort: AlbumSort) = com.tonihk00.clearplay.data.SettingsBackup.export(kept.copy(albumSort = sort), null, "1.8.1", "2026-12-29T00:00:00Z")
        assertEquals("not in a backup", backup(AlbumSort.Name), backup(AlbumSort.Year))
        sortBy(AlbumSort.Name)
        assertEquals(byName.take(4), tiles().take(4))
    }

    @Test fun aListenMovesNoTileWhileSomeoneLooks() {
        open()
        sortBy(AlbumSort.Played)
        assertEquals("nothing was played yet", byName.take(4), tiles().take(4))
        listen("Album 40", 2_000_000_000_000)
        assertEquals("on screen", byName.take(4), tiles().take(4))
        assertEquals("Album 40", stored(AlbumSort.Played).first())
        // Behind an open album.
        tap("Album 01"); await("the album") { sees("ALBUM") }
        listen("Album 01", 2_000_000_100_000)
        tapIcon("Back")
        assertEquals(byName.take(4), tiles().take(4))
        // Another tab and back.
        libraryTab("Songs"); libraryTab("Albums")
        assertEquals(listOf("Album 01", "Album 40", "Album 00", "Album 02"), tiles().take(4))
        listen("Album 33", 2_000_000_200_000)
        assertEquals(listOf("Album 01", "Album 40", "Album 00", "Album 02"), tiles().take(4))
        // Another page of the bar and back.
        goTo("Stats"); goTo("Library")
        assertEquals(listOf("Album 33", "Album 01", "Album 40", "Album 00"), tiles().take(4))
        // It played while another tab was open.
        libraryTab("Artists"); listen("Album 50", 2_000_000_300_000); libraryTab("Albums")
        assertEquals(listOf("Album 50", "Album 33", "Album 01", "Album 40"), tiles().take(4))
        sortBy(AlbumSort.Plays)
        assertEquals(stored(AlbumSort.Plays).take(4), tiles().take(4))
    }

    @Test fun beforeTheLibraryWasReadItIsByNameWithoutAButton() {
        run { app.settings.update { it.copy(albumSort = AlbumSort.Year) } }
        val gate = CompletableDeferred<Unit>()
        nd.before = { e, _ -> if (e == "search3") gate.await(); null }
        signIn(stored = false); show()
        await("the first page") { tiles().size >= 4 }
        assertEquals(byName.take(4), tiles().take(4))
        assertFalse(seesIcon("Sort albums"))
        gate.complete(Unit)
        await("stored", 30_000) { app.appLibrary!!.isStored }
        await("the page follows") { seesIcon("Sort albums") }
        settle()
        await("the order, too") { tiles().take(4) == stored(AlbumSort.Year).take(4) }
        assertEquals("then in the order that was chosen", stored(AlbumSort.Year).take(4), tiles().take(4))
    }

    @Test fun placesAreKeptForTheSameAlbumsOnly() {
        val a = nd.albums.take(5)
        val order = AlbumOrder()
        assertEquals(a, order.of(AlbumSort.Played, a))
        val played = listOf(a[4].copy(playCount = 9)) + a.take(4)
        assertEquals("the new count on the old place", a.map { it.id } to 9, order.of(AlbumSort.Played, played).let { l -> l.map { it.id } to l[4].playCount })
        assertEquals("one is gone", played.drop(1), order.of(AlbumSort.Played, played.drop(1)))
        assertEquals("one is new", played, order.of(AlbumSort.Played, played))
        assertEquals("another order", a, order.of(AlbumSort.Plays, a))
        val before = order.visit
        order.leave(); order.leave()
        assertEquals("left once", before + 1, order.visit)
        assertEquals(played, order.of(AlbumSort.Plays, played))
        assertEquals("by name nothing is held", played, order.of(AlbumSort.Name, played))
    }

    private fun local(i: Int) = Song(id = Song.LOCAL_PREFIX + i, title = "Memo $i", duration = 30)

    private fun saveQueue() {
        rule.runOnUiThread { app.openPlayerRequests.tryEmit(Unit) }
        await("the full player") { seesIcon("Queue") }
        settle()
        if (!seesIcon("Queue menu")) tapIcon("Queue")
        tapIcon("Queue menu"); tap("Save queue as a playlist")
        await("a name is asked for") { rule.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }; settle()
    }

    @Test fun theQueueBecomesAPlaylist() {
        open()
        val songs = nd.songs.subList(3, 9)
        plays(songs.take(4) + local(1) + songs.drop(4) + local(2) + songs[0])
        saveQueue()
        rule.onNode(hasSetTextAction()).performTextInput("Tonight"); settle()
        tap("Save")
        said("Added 7 songs to Tonight. 2 songs are only on this phone.")
        assertEquals("in the queue's order, twice what is in it twice", (songs + songs[0]).map { it.id }, nd.playlists.single().entry.map { it.id })
        settle(5_000)
        plays(listOf(local(1)))
        tapIcon("Queue menu"); tap("Save queue as a playlist")
        said("Only songs on your server can be added")
        assertEquals(1, nd.playlists.size)
    }

    /** The phone is turned while a name is typed: sheet, name and songs are there again, and it is saved once. */
    @Test fun theTypedNameSurvivesTurningThePhone() {
        val turn = StateRestorationTester(rule)
        open(turn)
        plays(nd.songs.take(3))
        saveQueue()
        rule.onNode(hasSetTextAction()).performTextInput("Half a na"); settle()
        turn.emulateSavedInstanceStateRestore(); settle()
        val field = rule.onNode(hasSetTextAction())
        assertEquals("Half a na", field.fetchSemanticsNode().config[SemanticsProperties.EditableText].text)
        field.performTextInput("me"); settle()
        // Turned again while it is being saved.
        val gate = CompletableDeferred<Unit>()
        nd.before = { e, _ -> if (e == "createPlaylist") gate.await(); null }
        tap("Save")
        turn.emulateSavedInstanceStateRestore(); settle()
        rule.onAllNodes(hasText("Save") and hasClickAction()).onFirst().let { assertTrue("still saving", SemanticsProperties.Disabled in it.fetchSemanticsNode().config) }
        gate.complete(Unit)
        await("closed") { rule.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isEmpty() }
        assertEquals(listOf("Half a name" to 3), nd.playlists.map { it.name to it.entry.size })
    }

    @Test fun soDoesANewNameForAPlaylist() {
        nd.playlists = listOf(Playlist("p", "Evening walk", songCount = 2, duration = 200, owner = "toni", changed = "2026-11-01T00:00:00Z", entry = nd.songs.take(2)))
        val turn = StateRestorationTester(rule)
        open(turn)
        libraryTab("Playlists"); tap("Evening walk"); await("the page") { seesIcon("Edit playlist") }; settle()
        tapIcon("Edit playlist"); await("editing") { sees("Rename") }; tap("Rename")
        rule.onNode(hasSetTextAction()).performTextInput(" home"); settle()
        turn.emulateSavedInstanceStateRestore(); settle()
        assertEquals("Evening walk home", rule.onNode(hasSetTextAction()).fetchSemanticsNode().config[SemanticsProperties.EditableText].text)
        tap("Save")
        await("renamed") { nd.playlists.single().name == "Evening walk home" }
        assertNotEquals(0, nd.playlists.single().entry.size)
    }

    // ---- 1.8.2: Rediscover ----

    private fun days(n: Long, seconds: Long = 0) = java.time.Instant.now().minus(n, java.time.temporal.ChronoUnit.DAYS).plusSeconds(seconds).toEpochMilli()
    /** [album] was played [times] times, last [ago] days ago. */
    private fun played(album: Int, times: Int, ago: Long) = run { repeat(times) { app.appLibrary!!.listened("s$album", days(ago + times - 1 - it)) } }

    @Test fun rediscoverHasWhatWasLeftAlone() {
        signIn(); run { app.appLibrary!!.sync.join() }
        val lib = app.appLibrary!!
        fun ask(now: java.time.ZonedDateTime = java.time.ZonedDateTime.now(), plays: (String) -> Boolean = { true }) = run { lib.albumsWith(lib.rediscover(plays, now)) }.map { it.name }
        assertEquals("plays without a date don't count", emptyList<String>(), ask())
        played(1, 2, 61); played(2, 2, 59); played(3, 1, 90); played(5, 5, 400)
        assertEquals(setOf("Album 01", "Album 05"), ask().toSet())
        assertEquals("asked of nobody", 0, nd.log.count { it.startsWith("getAlbumList2") && "frequent" in it })
        val today = java.time.ZonedDateTime.now()
        assertTrue("two days later the next one", "Album 02" in ask(today.plusDays(2)))
        assertEquals("what doesn't play now is left out", listOf("Album 05"), ask { id -> id == nd.albums.first { it.name == "Album 05" }.id })
        // Exactly 60 days.
        val at = java.time.ZonedDateTime.parse("2026-12-30T10:00:00Z")
        assertEquals(java.time.Instant.parse("2026-10-31T10:00:00Z").epochSecond * 1_000_000_000L, com.tonihk00.clearplay.data.library.Rediscover.before(at))
        for (i in 6..40) played(i, 2, 100)
        val now = ask(today)
        assertEquals(12, now.size); assertEquals("the same all day", now, ask(today))
        assertNotEquals("others tomorrow", now, ask(today.plusDays(1)))
        assertEquals("the normal list is as it was", byName, stored(AlbumSort.Name))
    }

    @Test fun rediscoverMixesArtistsAndDays() {
        val pool = List(40) { com.tonihk00.clearplay.data.library.Unplayed("a$it", "artist ${it % 9}", null) }
        fun pick(day: Long = 5, account: String = "toni@a", of: List<com.tonihk00.clearplay.data.library.Unplayed> = pool) = com.tonihk00.clearplay.data.library.Rediscover.pick(of, day, account)
        val a = pick()
        assertEquals("every artist first", 9, a.take(9).map { it.drop(1).toInt() % 9 }.toSet().size)
        assertEquals("then filled up", 12, a.toSet().size)
        assertEquals("whatever order they are read in", a, pick(of = pool.reversed()))
        assertNotEquals(a, pick(day = 6)); assertNotEquals(a, pick(account = "toni@b"))
        val without = pick(of = pool.filter { it.id != a[11] })
        assertEquals("one was played: the others stay", a.take(11), without.take(11))
        assertEquals(3, pick(of = pool.take(3)).size); assertTrue(pick(of = emptyList()).isEmpty())
    }

    @Test fun rediscoverOpensFromTheSortSheet() {
        open()
        tapIcon("Sort albums"); await("the orders") { sees(AlbumSort.Year.label) }; settle()
        assertFalse("nothing qualifies", sees("Rediscover")); tap(AlbumSort.Year.label); settle()
        val some = (10..33).toList()
        for (i in some) played(i, 2, 80)
        settle(); goTo("Stats"); goTo("Library"); scrollTo(20)
        val grid = tiles()
        tapIcon("Sort albums"); await("the orders") { sees("Rediscover") }; settle()
        assertTrue(sees("Albums you haven’t played in a while"))
        tap("Rediscover"); await("the page") { sees("Rediscover") && !sees(AlbumSort.Year.label) }; settle()
        val there = tiles()
        assertTrue("$there", there.size >= 4 && there.all { it.removePrefix("Album ").toInt() in some })
        assertEquals("not an order", AlbumSort.Year, app.settings.state.value.albumSort)
        // One of them is played from its page: it stays in the selection that is open.
        tap(there[0]); await("the album") { sees("ALBUM") }
        listen(there[0], System.currentTimeMillis()); tapIcon("Back")
        assertEquals(there, tiles())
        tapIcon("Back")
        assertEquals("the grid as it was left", grid, tiles())
        assertEquals(stored(AlbumSort.Year).toSet(), byName.toSet())
    }
}
