package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.PendingScrobble
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.data.library.EditQueue
import com.tonihk00.clearplay.data.library.LibraryStore
import com.tonihk00.clearplay.data.library.SyncRules
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.AfterClass
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.BeforeClass
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** 1.8.0 (C4, C5, C7): the whole app with a server on this machine: what it does with an account's library, and when. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180AppTest {
    private val app get() = ClearPlayApp.instance
    private val nd = V180Server()
    private lateinit var url: String
    private val messages = ArrayList<String>()

    @Before fun start() {
        val cm = app.getSystemService(android.net.ConnectivityManager::class.java)
        val caps = org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
        shadowOf(caps).addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
        shadowOf(cm).setNetworkCapabilities(cm.activeNetwork, caps)
        url = nd.listen()
        app.appScope.launch { app.playbackMessages.collect { messages += it } }
    }

    @After fun signOut() {
        run { app.servers.setLocalMode(false) }
        for (s in run { app.servers.servers.first() }) leave(s)
        await("signed out") { app.session.value == Session.LoggedOut && app.appLibrary == null }
        nd.stop()
        app.appScope.cancel()
        OwnStores.next()
    }

    companion object {
        @JvmStatic @BeforeClass fun ownStores() = OwnStores.begin()
        @JvmStatic @AfterClass fun putStoresBack() = OwnStores.end()
    }

    private fun await(what: String, until: () -> Boolean) {
        val end = System.nanoTime() + 15_000_000_000
        while (!until()) {
            if (System.nanoTime() > end) throw AssertionError("$what: not after 15 s. Asked: ${nd.log.takeLast(12)}")
            ShadowLooper.idleMainLooper(10, java.util.concurrent.TimeUnit.MILLISECONDS) // and its clock goes on: offline is said after 2 s
            Thread.sleep(5)
        }
    }

    private fun <T> run(block: suspend () -> T): T {
        val r = app.appScope.async { block() }
        await("an answer") { r.isCompleted }
        @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
        return r.getCompleted()
    }

    private fun account(user: String = "toni", at: String = url) = ServerConfig(at, user, "t", "s")

    private fun signIn(server: ServerConfig = account()): AppLibrary {
        await("the app looked for a login") { app.session.value != Session.Loading }
        run { app.servers.saveAndActivate(server) }
        await("the library of ${server.user}") { app.appLibrary?.let { it.account == "${server.baseUrl}|${server.user}" && it.isStored } == true && app.library.value === app.appLibrary }
        return app.appLibrary!!
    }

    /** As Settings does it. */
    private fun leave(server: ServerConfig) {
        app.forgetLibrary(server)
        run { app.servers.remove(server) }
    }

    private fun connection(there: Boolean) {
        nd.down = !there
        app.connection.recheck()
        await(if (there) "online" else "offline") { app.connection.online.value == there }
    }

    @Test fun oneLibraryWhetherItsServerAnswersOrNot() {
        val library = signIn()
        val albums = run { library.albumList("alphabeticalByName", 500, 0).map { it.name } }
        assertEquals(listOf("Field Notes", "Neon Tides", "Paper Moons"), albums)

        connection(false)
        assertSame("the same object offline", library, app.library.value)
        assertEquals(albums, run { library.albumList("alphabeticalByName", 500, 0).map { it.name } })
        assertFalse(library.serverAnswers)
        assertTrue(library.hasServer)
        assertNull("nothing similar offline", app.similarSource())

        connection(true)
        assertSame("and back online", library, app.library.value)
        assertNotNull(app.similarSource())
    }

    @Test fun signingOutTakesTheLibraryOffThePhoneAndSwitchingKeepsIt() {
        val first = account("first")
        val second = account("second")
        val read = signIn(first).sync.state.value!!.fullReadAt
        val a = signIn(second)
        assertTrue("switched away from: kept", LibraryStore.fileOf(app, first).exists())
        val again = signIn(first)
        assertEquals(3, run { again.albumList("alphabeticalByName", 500, 0).size })
        run { again.sync.join() }
        assertEquals("switched back: nothing read again", read, again.sync.state.value!!.fullReadAt)
        assertTrue(a !== again)

        // Removed while another account is in use.
        leave(second)
        await("the other account's library is gone") { !LibraryStore.fileOf(app, second).exists() }
        assertTrue(LibraryStore.fileOf(app, first).exists())

        leave(first)
        await("signed out") { app.session.value == Session.LoggedOut }
        await("its library is gone") { !LibraryStore.fileOf(app, first).exists() }
        assertNull(app.library.value)
    }

    @Test fun musicOnThisPhoneNeedsNoStore() {
        val server = account()
        signIn(server)
        run { app.servers.setLocalMode(true) }
        await("the phone's music") { app.library.value is OfflineLibrary }
        assertNull(app.appLibrary)
        assertTrue("the account is still saved, and so is its library", LibraryStore.fileOf(app, server).exists())
        run { app.servers.setLocalMode(false) }
        await("the account again") { app.appLibrary?.isStored == true }
    }

    @Test fun aLikeMadeOfflineIsShownKeptAndSentOnce() {
        val library = signIn()
        val song = run { library.song("s1")!! }
        connection(false)
        app.toggleLike(song)
        assertNotNull("at once", app.edits.apply(song).starred)
        await("in the library") { run { library.song("s1")!!.starred } != null }
        await("in the file") { EditQueue(app.filesDir.resolve("edits.json")).size == 1 }
        assertEquals(0, nd.asked("star"))

        connection(true)
        await("sent") { app.edits.size == 0 }
        connection(false)
        connection(true)
        assertEquals("exactly once", 1, nd.asked("star"))
        assertNotNull(nd.songs.first { it.id == "s1" }.starred)
        assertEquals(0, EditQueue(app.filesDir.resolve("edits.json")).size)
        assertEquals(emptyList<String>(), messages)
    }

    @Test fun whatTheServerRefusesIsUndoneAndSaid() {
        val library = signIn()
        val song = run { library.song("s1")!! }
        nd.songs = nd.songs.filter { it.id != "s1" } // deleted on the server meanwhile
        app.toggleLike(song)
        assertNotNull(app.edits.apply(song).starred)
        await("undone") { app.edits.apply(song).starred == null }
        await("said") { messages == listOf("Couldn't save the like") }
        await("in the library too") { run { library.song("s1")!!.starred } == null }
        app.rate(song, 4)
        await("said") { messages.lastOrNull() == "Couldn't save the rating" }
        assertEquals(0, app.edits.apply(song).userRating)
    }

    @Test fun waitingListensGoOutBeforeLikesAndCountHere() {
        val library = signIn()
        val song = run { library.song("s2")!! }
        connection(false)
        app.scrobbles.add(PendingScrobble("s2", 1_766_000_000_000, url, "toni"))
        app.toggleLike(song)
        nd.log.clear()
        connection(true)
        await("both sent") { app.scrobbles.size == 0 && app.edits.size == 0 }
        val sent = nd.log.map { it.substringBefore(' ') }.filter { it == "scrobble" || it == "star" }
        assertEquals(listOf("scrobble", "star"), sent)
        await("the listen counts here") { run { library.song("s2")!!.playCount } == song.playCount + 1 }
    }

    @Test fun theAppLooksForNewMusicWhenItShould() {
        val library = signIn()
        run { library.sync.join() }
        nd.songs += V180Server.song("s8", "Brand New", "Neon Tides", "Mira", 3)
        nd.lastScan = "2026-12-22T08:00:00Z"
        app.libraryEvent(SyncRules.Event.appOpened) // a moment after the last look
        run { library.sync.join() }
        assertNull("at most every 5 minutes", run { library.song("s8") })
        app.libraryEvent(SyncRules.Event.scanFinished)
        await("after a scan at once") { run { library.song("s8") } != null }

        nd.songs = nd.songs.filter { it.id != "s8" }
        nd.lastScan = "2026-12-22T09:00:00Z"
        connection(false)
        connection(true)
        await("when the server answers again") { run { library.song("s8") } == null }
    }
}
