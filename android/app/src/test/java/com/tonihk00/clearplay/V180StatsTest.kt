package com.tonihk00.clearplay

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performSemanticsAction
import com.tonihk00.clearplay.data.library.LibraryStore
import com.tonihk00.clearplay.data.stats.LibraryStats
import com.tonihk00.clearplay.data.stats.StatsSnapshot
import com.tonihk00.clearplay.data.stats.StatsStore
import com.tonihk00.clearplay.data.stats.computeStats
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.0 (D3): Statistics count the library on the phone at once; the server's play counts follow behind. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V180StatsTest : V180App() {
    private val key get() = StatsStore.keyOf(app.client!!.server)
    /** (The store keeps the ids of a song's artists, not their list of names.) */
    private fun LibraryStats.plain() = copy(topSongs = topSongs.map { it.copy(artists = emptyList()) })
    private fun stats() = app.stats.snapshots.value[key]?.stats?.plain()
    private fun searches(from: Int) = asked(from).count { it.startsWith("search3") }

    /** The library was read this long ago, as far as the phone knows. */
    private fun readAgo(minutes: Int) {
        val state = app.appLibrary!!.sync.state.value!!
        @Suppress("UNCHECKED_CAST")
        val now = app.appLibrary!!.sync.javaClass.getDeclaredField("_state").apply { isAccessible = true }.get(app.appLibrary!!.sync) as kotlinx.coroutines.flow.MutableStateFlow<Any?>
        now.value = state.copy(fullReadAt = System.currentTimeMillis() - minutes * 60_000L)
    }

    @Test fun theNumbersAreThereWithoutTheServer() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        nd.before = { e, _ -> if (e != "ping") CompletableDeferred<Unit>().await(); null }
        val from = nd.log.size
        goTo("Stats")
        await("the numbers") { stats() != null }
        settle()
        assertEquals("the library as the server lists it", computeStats(nd.songs).plain(), stats())
        assertTrue(sees("Top songs") || sees("Top artists"))
        assertEquals("read a moment ago: nothing is asked", 0, searches(from))
    }

    @Test fun olderThanTenMinutesThePlayCountsAreReadAgainBehindIt() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        readAgo(11)
        val before = nd.songs
        // Heard on another device; the server's library didn't change, so nothing else is read.
        nd.songs = nd.songs.map { if (it.id == "s6") it.copy(playCount = 40) else it }
        val gate = CompletableDeferred<Unit>()
        nd.before = { e, _ -> if (e == "search3") gate.await(); null }
        val from = nd.log.size
        goTo("Stats")
        await("this phone's numbers first") { stats() == computeStats(before).plain() }
        await("asked behind them") { searches(from) >= 1 }
        gate.complete(Unit)
        await("the server's plays") { stats()!!.plays == nd.songs.sumOf { it.playCount } }
        assertEquals("the server's", computeStats(nd.songs).plain(), stats())
        await("and the library has them") { run { app.appLibrary!!.song("s6")!!.playCount } == 40 }
        val n = searches(from)
        goTo("Library"); goTo("Stats")
        settle()
        assertEquals("not again within ten minutes", n, searches(from))
    }

    @Test fun aListThatIsTooShortChangesNothing() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        readAgo(11)
        val right = computeStats(nd.songs).plain()
        nd.before = { e, _ -> if (e == "search3") V180Server.EMPTY_SEARCH else null } // it says ok, and it failed
        goTo("Stats")
        await("this phone's numbers") { stats() == right }
        await("asked") { nd.log.any { it.startsWith("search3") } }
        settle(3_000)
        assertEquals(right, stats())
        assertEquals("the library is whole", 7, run { app.appLibrary!!.songCount() })
    }

    @Test fun aListenCountsHereAtOnce() {
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        goTo("Stats")
        await("the numbers") { stats() != null }
        val plays = stats()!!.plays
        run { app.appLibrary!!.listened("s6", 1_766_000_000_000) }
        await("one more") { stats()!!.plays == plays + 1 }
    }

    /** One is one everywhere: "1 play", not "1 plays". */
    @Test fun oneIsNotMany() {
        nd.songs = listOf(nd.songs.first().copy(playCount = 1))
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        goTo("Stats")
        await("the numbers") { stats() != null }
        val said = LinkedHashSet<String>()
        repeat(6) {
            settle(); said += texts().keys
            rule.onAllNodes(scrolling).onLast().performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 600f) }
        }
        assertTrue("$said", said.any { "1 play" in it } && said.any { "1 album" in it })
        assertEquals(emptyList<String>(), said.filter { Regex("""(?<!of )\b1 (different )?(albums|artists|songs|plays|days)\b""").containsMatchIn(it) })
    }

    /** At 200 % text "DISCOVERED" didn't fit into half the width and broke in the middle of the word. */
    @Test fun withLargeTextTheTilesStandOneBelowTheOther() {
        org.robolectric.RuntimeEnvironment.setFontScale(2f)
        signIn(); show()
        run { app.appLibrary!!.sync.join() }
        goTo("Stats"); await("the numbers") { sees("DISCOVERED") }; settle()
        val at = rule.onAllNodes(androidx.compose.ui.test.hasText("HOURS LISTENED"), useUnmergedTree = true).onLast().fetchSemanticsNode().boundsInRoot
        val next = rule.onAllNodes(androidx.compose.ui.test.hasText("PLAYS"), useUnmergedTree = true).onLast().fetchSemanticsNode()
        assertTrue("$at, ${next.positionInRoot}", next.positionInRoot.y > at.bottom)
    }

    /** Files of 1.7.3 still load: the last snapshot shows while nothing is stored yet, and offline. */
    @Test fun theSnapshotOf173ShowsUntilTheLibraryIsStored() {
        val old = StatsSnapshot(computeStats(nd.songs.take(3)).plain(), 1_766_000_000_000)
        nd.before = { e, _ -> if (e == "search3" || e == "getAlbumList2") CompletableDeferred<Unit>().await(); null }
        signIn(stored = false); show()
        StatsStore(app.filesDir.resolve("stats")).save(key, old)
        goTo("Stats")
        await("the saved numbers") { stats() == old.stats }
        assertTrue(!LibraryStore.fileOf(app, app.client!!.server).let { app.appLibrary!!.isStored })
    }
}
