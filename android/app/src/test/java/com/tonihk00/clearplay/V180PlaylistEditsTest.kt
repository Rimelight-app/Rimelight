package com.tonihk00.clearplay

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.api.SubsonicException
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.data.library.EditQueue
import com.tonihk00.clearplay.data.library.LibraryStore
import com.tonihk00.clearplay.data.library.PlaylistEdits
import com.tonihk00.clearplay.data.library.PlaylistEdits.Adding
import com.tonihk00.clearplay.data.library.PlaylistEdits.Repeats
import com.tonihk00.clearplay.data.library.PlaylistEdits.Saved
import com.tonihk00.clearplay.data.library.PlaylistEdits.Seen
import com.tonihk00.clearplay.data.library.SyncRules
import com.tonihk00.clearplay.data.library.editableBy
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpSend
import io.ktor.client.plugins.plugin
import io.ktor.client.request.forms.FormDataContent
import io.ktor.http.Parameters
import io.ktor.http.encodedPath
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException

/** Where playlists live in these tests: this phone's login and another device's, with the same account. */
interface ListHost {
    val phone: SubsonicClient
    val other: SubsonicClient
    val songs: List<Song>
    /** The file of a song is gone (as after a scan), or is there again (null). */
    suspend fun missing(song: Song?)
    /** From now on the phone's requests to [endpoint] (null: all of them) get no answer. [done]: the server did what they asked. */
    fun cut(endpoint: String?, done: Boolean = false)
    /** Every request gets its answer again. */
    fun mend()
}

class TestHost(val server: V180Server = V180Server()) : ListHost {
    override val phone = server.client()
    override val other = server.otherDevice()
    override val songs = V180Server.library()
    override suspend fun missing(song: Song?) {
        server.missing = setOfNotNull(song?.id)
        server.lastScan = "2026-12-24T09:00:0${if (song == null) 1 else 0}Z"
        // Navidrome leaves a missing song out of everything but a playlist's count.
        server.songs = V180Server.library().filter { it.id != song?.id }
    }
    override fun cut(endpoint: String?, done: Boolean) {
        server.before = { e, p -> if (endpoint == null || e == endpoint) { if (done) server.make(e, p); throw IOException("gone") }; null }
    }
    override fun mend() { server.before = { _, _ -> null } }
}

/**
 * A real Navidrome: a throw-away copy of the rig (scripts/rig_f.sh) whose files may go missing. For tests that run
 * when RIMELIGHT_LISTS_RIG names it ("http://127.0.0.1:4546") and RIMELIGHT_LISTS_MUSIC its music folder.
 */
class RigHost : ListHost {
    private val rig = System.getenv("RIMELIGHT_LISTS_RIG")
    private val music = System.getenv("RIMELIGHT_LISTS_MUSIC")?.let(::File)
    private val http = HttpClient(OkHttp)
    private fun login(user: String = "admin") = ServerConfig.fromPassword(rig ?: "http://none", user, "test1234")
    @Volatile private var lost: Pair<String?, Boolean>? = null
    override val phone by lazy {
        SubsonicClient(login(), HttpClient(OkHttp).also { c ->
            c.plugin(HttpSend).intercept { request ->
                val (endpoint, done) = lost?.takeIf { (e, _) -> e == null || request.url.encodedPath.endsWith("/$e") || request.url.encodedPath.endsWith("/$e.view") } ?: return@intercept execute(request)
                if (done == true) execute(request)
                throw IOException("gone${endpoint?.let { ": $it" }.orEmpty()}")
            }
        })
    }
    override val other by lazy { SubsonicClient(login(), http) }
    override val songs by lazy { runBlocking { other.songs(500, 0) } }
    private var away: Pair<File, File>? = null

    init {
        assumeTrue("no rig", rig != null && music != null)
        assumeTrue("the throw-away rig only", rig == "http://127.0.0.1:4546" && music!!.path.endsWith("/rig-f/music"))
    }

    override suspend fun missing(song: Song?) {
        if (away == null && song == null) return
        away?.let { (from, to) -> assertTrue(to.renameTo(from)) }
        away = song?.let { s ->
            val f = music!!.walk().first { it.isFile && s.title in it.name && it.extension == s.suffix && s.album!! in it.parentFile!!.name }
            (f to music.parentFile!!.resolve("away-${f.name}")).also { (from, to) -> assertTrue(from.renameTo(to)) }
        }
        other.startScan()
        withTimeout(60_000) { do delay(300) while (other.scanStatus().scanning) }
    }
    override fun cut(endpoint: String?, done: Boolean) { lost = endpoint to done }
    override fun mend() { lost = null }
}

/** A phone with its library read from [host], and lists made on it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
abstract class V180ListCases(protected val host: ListHost) {
    protected val context: Context = ApplicationProvider.getApplicationContext()
    protected val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    protected val online = MutableStateFlow(true)
    private val file = context.filesDir.resolve("library/lists.db")
    protected lateinit var lib: AppLibrary
    protected val edits get() = lib.lists
    protected var lost = 0

    protected val phone get() = host.phone
    protected val other get() = host.other
    protected val songs get() = host.songs
    protected suspend fun missing(song: Song?) = host.missing(song)

    protected val made = ArrayList<String>()

    @Before fun open() = runBlocking {
        file.parentFile!!.deleteRecursively()
        lib = AppLibrary(phone, LibraryStore(context, file), scope, online, MutableStateFlow(OfflineLibrary(emptyList())), { true }, EditQueue(null), lost = { lost++ })
        read(SyncRules.Event.signIn)
        assertTrue(lib.isStored)
    }

    @After fun close() = runBlocking {
        host.mend()
        missing(null)
        for (id in made) runCatching { other.deletePlaylist(id) }
        lib.close(delete = true)
        scope.cancel()
    }

    protected suspend fun read(e: SyncRules.Event = SyncRules.Event.serverBack) = withTimeout(60_000) { lib.sync.event(e); lib.sync.join() }

    protected fun ids(vararg n: Int) = n.map { songs[it].id }

    /** A list that is there already, made on another device, and what the phone has of it. */
    protected suspend fun list(vararg n: Int, name: String = "Mix"): String {
        val id = other.createPlaylist(name, ids(*n))!!.id
        made += id
        read()
        return id
    }

    /** What the page of [id] shows: from the phone, without asking. */
    protected suspend fun seen(id: String): Seen {
        val (row, ids) = lib.playlistIds(id)!!
        return Seen(row.changed, ids, row.songCount)
    }

    /** The phone and the server have [wanted] in [id]. */
    protected suspend fun hasBoth(id: String, wanted: List<String>, count: Int = wanted.size) {
        val p = other.playlist(id)
        assertEquals("on the server", wanted, p.entry.map { it.id })
        assertEquals("counted on the server", count, other.playlists().first { it.id == id }.songCount)
        val s = seen(id)
        assertEquals("on the phone", wanted, s.ids)
        assertEquals("counted on the phone", count, s.count)
        assertEquals("the same time on both", p.changed, s.changed)
    }
}

/**
 * 1.8.0 F1: every change to a playlist reaches the server as meant, and the phone shows what the server has then.
 * The same cases run against the tests' own server (always) and a real Navidrome ([V180PlaylistEditsRigTest]).
 */
abstract class V180PlaylistEditsCases(host: ListHost) : V180ListCases(host) {
    @Test fun aNewListWithAndWithoutSongs() = runBlocking {
        val a = edits.create("Road trip", ids(2, 0, 2)).id!!.also { made += it }
        hasBoth(a, ids(2, 0, 2))
        val b = edits.create("Empty for now", emptyList()).id!!.also { made += it }
        hasBoth(b, emptyList())
        assertEquals("in the server's order", other.playlists().map { it.id }, lib.playlists().map { it.id })
        assertEquals("Road trip", lib.playlists().first { it.id == a }.name)
        assertTrue(lib.playlists().first { it.id == a }.editableBy(phone.server.user))
    }

    @Test fun songsAreAddedAtTheEndAndThoseThereAlreadyAreCounted() = runBlocking {
        val id = list(0, 1)
        assertEquals(0, edits.add(id, ids(3)).already)
        hasBoth(id, ids(0, 1, 3))
        assertEquals("one of the two was there", 1, edits.add(id, ids(4, 1)).already)
        hasBoth(id, ids(0, 1, 3, 4, 1))
        assertEquals("the same song again", 1, edits.add(id, ids(0)).already)
        hasBoth(id, ids(0, 1, 3, 4, 1, 0))
    }

    /** 1.8.2: what would be in the list twice is asked first. A is there; A, B, B, C are chosen. */
    @Test fun repeatsAreAskedForBeforeAnythingIsSent() = runBlocking {
        val id = list(0)
        val chosen = ids(0, 1, 1, 2)
        val ask = (edits.addOrAsk(id, chosen) as Adding.Ask).repeats
        assertEquals(Repeats(chosen, there = 1, twice = 1, new = ids(1, 2)), ask)
        hasBoth(id, ids(0)) // nothing sent: closing the question leaves it so
        assertEquals(2, (edits.addOrAsk(id, chosen, ask, onlyNew = true) as Adding.Done).added.arrived)
        hasBoth(id, ids(0, 1, 2))
        val other = list(0, name = "Other")
        assertEquals(4, (edits.addOrAsk(other, chosen, ask) as Adding.Done).added.arrived)
        hasBoth(other, ids(0) + chosen)
        // What is there twice already stays, and nothing new is no question.
        assertEquals(Repeats(ids(1), 1, 0, emptyList()), (edits.addOrAsk(other, ids(1)) as Adding.Ask).repeats)
        assertTrue(edits.addOrAsk(other, ids(4, 3)) is Adding.Done)
        hasBoth(other, ids(0) + chosen + ids(4, 3))
        assertEquals("a new list has them as chosen", 4, edits.create("As it was", chosen).also { made += it.id!! }.arrived)
    }

    @Test fun aListThatChangedMeanwhileIsAskedForAgain() = runBlocking {
        val id = list(0)
        val chosen = ids(0, 1, 1, 2)
        val first = (edits.addOrAsk(id, chosen) as Adding.Ask).repeats
        other.updatePlaylist(id, add = ids(1)) // from another device, while the question is on screen
        for (onlyNew in listOf(true, false)) {
            val now = (edits.addOrAsk(id, chosen, first, onlyNew) as Adding.Ask).repeats
            assertEquals(Repeats(chosen, there = 3, twice = 0, new = ids(2)), now)
        }
        assertEquals("nothing was sent", ids(0, 1), other.playlist(id).entry.map { it.id })
        val now = (edits.addOrAsk(id, chosen) as Adding.Ask).repeats
        edits.addOrAsk(id, chosen, now, onlyNew = true)
        hasBoth(id, ids(0, 1, 2))
        // Something else was added there: the answer is still good.
        val again = (edits.addOrAsk(id, ids(0, 3)) as Adding.Ask).repeats
        other.updatePlaylist(id, add = ids(5))
        assertTrue(edits.addOrAsk(id, ids(0, 3), again, onlyNew = true) is Adding.Done)
        hasBoth(id, ids(0, 1, 2, 5, 3))
    }

    @Test fun aRenamedListKeepsItsSongs() = runBlocking {
        val id = list(0, 1, 2)
        assertEquals("Mix", edits.rename(id, "Ünïcode & 50 % + more?"))
        hasBoth(id, ids(0, 1, 2))
        assertEquals("Ünïcode & 50 % + more?", lib.playlist(id).name)
        assertEquals("Ünïcode & 50 % + more?", other.playlist(id).name)
    }

    @Test fun aDeletedListIsGoneAndDeletingItAgainIsNoError() = runBlocking {
        val id = list(0, 1)
        edits.delete(id)
        assertNull(lib.playlists().firstOrNull { it.id == id })
        assertNull(other.playlists().firstOrNull { it.id == id })
        edits.delete(id)
    }

    @Test fun movedAndRemovedSongsAreSavedInOneGo() = runBlocking {
        val id = list(0, 1, 2, 3, 4)
        val wanted = ids(4, 0, 2)
        val r = edits.save(id, seen(id), wanted, 0)
        hasBoth(id, wanted)
        assertEquals(Saved.Done(seen(id)), r)
        // and again, from what that said
        assertTrue(edits.save(id, (r as Saved.Done).now, ids(2, 0, 4), 0) is Saved.Done)
        hasBoth(id, ids(2, 0, 4))
    }

    @Test fun theRightCopyOfASongGoes() = runBlocking {
        val id = list(0, 1, 0, 2, 0)
        edits.save(id, seen(id), ids(0, 1, 2, 0), 0)
        hasBoth(id, ids(0, 1, 2, 0))
    }

    @Test fun theLastSongsCanGoToo() = runBlocking {
        val id = list(0, 1, 2)
        assertTrue(edits.save(id, seen(id), emptyList(), 0) is Saved.Done)
        hasBoth(id, emptyList())
        // Undo after that
        assertTrue(edits.save(id, seen(id), ids(1), 0) is Saved.Done)
        hasBoth(id, ids(1))
    }

    /** 0 1 (2) 3 4: with number 2 missing, "the third song" is the server's fourth. */
    @Test fun aMissingFileInTheMiddle() = runBlocking {
        val id = list(0, 1, 2, 3, 4)
        missing(songs[2])
        read(SyncRules.Event.scanFinished)
        hasBoth(id, ids(0, 1, 3, 4), count = 5)
        assertEquals(1, seen(id).missing)
        // Adding and renaming ask nothing, and the missing song stays.
        edits.add(id, ids(5))
        edits.rename(id, "Mix 2")
        hasBoth(id, ids(0, 1, 3, 4, 5), count = 6)
        // Taking out number 3 would lose the missing one: said first, nothing is saved.
        val wanted = ids(0, 1, 4, 5)
        assertEquals(Saved.Missing(1), edits.save(id, seen(id), wanted, 0))
        hasBoth(id, ids(0, 1, 3, 4, 5), count = 6)
        // Agreed: number 3 goes, never another one, and the missing one with it.
        assertTrue(edits.save(id, seen(id), wanted, 1) is Saved.Done)
        hasBoth(id, wanted)
        missing(null)
        read(SyncRules.Event.scanFinished)
        hasBoth(id, wanted)
    }

    @Test fun theLastShownSongsGoWithTheMissingOnes() = runBlocking {
        val id = list(0, 1, 2)
        missing(songs[1])
        read(SyncRules.Event.scanFinished)
        assertEquals(Saved.Missing(1), edits.save(id, seen(id), emptyList(), 0))
        hasBoth(id, ids(0, 2), count = 3)
        assertTrue(edits.save(id, seen(id), emptyList(), 1) is Saved.Done)
        hasBoth(id, emptyList())
    }

    @Test fun changedOnAnotherDeviceNothingIsSavedAndTheNewListShows() = runBlocking {
        val id = list(0, 1, 2)
        val shown = seen(id)
        other.updatePlaylist(id, add = ids(5))
        val r = edits.save(id, shown, ids(2, 1, 0), 0)
        assertEquals(ids(0, 1, 2, 5), (r as Saved.ChangedElsewhere).now.ids)
        hasBoth(id, ids(0, 1, 2, 5))
        // From what it shows now it goes.
        assertTrue(edits.save(id, r.now, ids(5, 0, 1, 2), 0) is Saved.Done)
        hasBoth(id, ids(5, 0, 1, 2))
        // The same songs, but another order: also a change.
        val before = seen(id)
        other.replacePlaylist(id, ids(0, 1, 2, 5))
        assertTrue(edits.save(id, before, ids(5), 0) is Saved.ChangedElsewhere)
        hasBoth(id, ids(0, 1, 2, 5))
    }

    /** The full player's menu can add to the list that is being edited, and it can be renamed there. */
    @Test fun whatThisPhoneChangedMeanwhileIsNoOtherDevice() = runBlocking {
        val id = list(0, 1, 2)
        val shown = seen(id)
        edits.add(id, ids(4))
        edits.rename(id, "Mix 3")
        edits.add(id, ids(5, 6))
        val r = edits.save(id, shown, ids(2, 0), 0)
        assertEquals(ids(2, 0, 4, 5, 6), (r as Saved.Done).now.ids)
        hasBoth(id, ids(2, 0, 4, 5, 6))
        // But not when another device was in between.
        val then = seen(id)
        edits.add(id, ids(1))
        other.updatePlaylist(id, name = "Mix 4")
        assertTrue(edits.save(id, then, ids(2), 0) is Saved.ChangedElsewhere)
        hasBoth(id, ids(2, 0, 4, 5, 6, 1))
    }

    @Test fun deletedOnAnotherDevice() = runBlocking {
        val id = list(0, 1, 2)
        val shown = seen(id)
        other.deletePlaylist(id)
        for (change in listOf<suspend () -> Unit>({ edits.save(id, shown, ids(1), 0) }, { edits.add(id, ids(1)) }, { edits.rename(id, "x") })) {
            val e = runCatching { change() }.exceptionOrNull()
            assertEquals(70, (e as SubsonicException).code)
        }
        assertEquals("an answer that says no is no lost connection", 0, lost)
    }

    @Test fun aListOfAThousandSongs() = runBlocking {
        val many = List(1_000) { songs[it % songs.size].id }
        val id = edits.create("Thousand", many).id!!.also { made += it }
        hasBoth(id, many)
        val wanted = many.toMutableList().apply { add(0, removeAt(999)); removeAt(500) }
        assertTrue(edits.save(id, seen(id), wanted, 0) is Saved.Done)
        hasBoth(id, wanted)
        assertEquals(1, edits.add(id, ids(3)).already)
        hasBoth(id, wanted + ids(3))
        assertTrue(edits.save(id, seen(id), emptyList(), 0) is Saved.Done)
        hasBoth(id, emptyList())
    }

    @Test fun beforeTheLibraryIsStoredTheServerHasIt() = runBlocking {
        val id = list(0, 1, 2)
        val slow = AppLibrary(phone, LibraryStore(context, context.filesDir.resolve("library/slow.db")), scope, online, MutableStateFlow(OfflineLibrary(emptyList())), { false }, EditQueue(null))
        assertFalse(slow.isStored)
        val n = slow.listChanges.value
        assertEquals(0, slow.lists.add(id, ids(4)).already)
        assertTrue("pages read again", slow.listChanges.value > n)
        val now = slow.lists.look(id)!!
        assertEquals(ids(0, 1, 2, 4), now.ids)
        assertTrue(slow.lists.save(id, now, ids(4, 0), 0) is Saved.Done)
        assertEquals(ids(4, 0), slow.playlist(id).entry.map { it.id })
        slow.close(delete = true)
    }
}

class V180PlaylistEditsTest : V180PlaylistEditsCases(TestHost()) {
    private val server = (host as TestHost).server

    /** The answers after which the connection breaks: nothing half done, nothing twice, and the truth once it is back. */
    @Test fun theConnectionBreaksAtEachStep() = runBlocking {
        suspend fun play(change: suspend (String) -> Unit): Int {
            val id = list(0, 1, 2)
            val from = server.log.size
            change(id)
            other.deletePlaylist(id)
            return server.log.size - from
        }
        val changes = listOf<suspend (String) -> Unit>(
            { edits.add(it, ids(4, 5)) }, { edits.rename(it, "Other") }, { edits.save(it, seen(it), ids(2, 0), 0) }, { edits.save(it, seen(it), emptyList(), 0) },
        )
        val afterwards = listOf(ids(0, 1, 2, 4, 5), ids(0, 1, 2), ids(2, 0), emptyList())
        for ((n, change) in changes.withIndex()) {
            val steps = play(change)
            for (step in 0 until steps) for (answered in listOf(false, true)) {
                val id = list(0, 1, 2)
                var at = -1
                // From this request on nobody answers; [answered]: it still did what it was asked.
                server.before = { e, p ->
                    if (++at >= step) {
                        if (at == step && answered) server.make(e, p)
                        online.value = false
                        throw IOException("gone")
                    }
                    null
                }
                val failed = runCatching { change(id) }.exceptionOrNull()
                server.before = { _, _ -> null }
                online.value = true
                val now = server.playlists.first { it.id == id }.entry.map { it.id }
                val what = "change $n, broken at request $step${if (answered) " after it was done" else ""}: ${server.log.takeLast(8)}"
                assertTrue(what, now == ids(0, 1, 2) || now == afterwards[n])
                if (failed == null) assertEquals(what, afterwards[n], now)
                assertTrue("$what says that nobody answered", failed == null || failed is IOException)
                read()
                hasBoth(id, now)
                other.deletePlaylist(id)
            }
        }
        assertTrue(lost > 0)
    }

    /** Sent, done, but the answer is lost, and the server is there again at once: it counts as done, and isn't sent twice. */
    @Test fun aLostAnswerIsLookedUp() = runBlocking {
        val id = list(0, 1, 2)
        fun loseTheAnswerTo(endpoint: String) {
            var once = true
            server.before = { e, p -> if (e == endpoint && once) { once = false; server.make(e, p); throw IOException("gone") }; null }
        }
        loseTheAnswerTo("updatePlaylist")
        assertEquals(0, edits.add(id, ids(4)).already)
        hasBoth(id, ids(0, 1, 2, 4))
        loseTheAnswerTo("updatePlaylist")
        val again = (edits.addOrAsk(id, ids(4)) as Adding.Ask).repeats
        assertEquals("added once", 1, (edits.addOrAsk(id, ids(4), again) as Adding.Done).added.arrived)
        hasBoth(id, ids(0, 1, 2, 4, 4))
        loseTheAnswerTo("updatePlaylist")
        edits.rename(id, "Other")
        assertEquals("Other", lib.playlist(id).name)
        loseTheAnswerTo("createPlaylist")
        assertTrue(edits.save(id, seen(id), ids(4, 0), 0) is Saved.Done)
        hasBoth(id, ids(4, 0))
        loseTheAnswerTo("createPlaylist")
        val new = edits.create("Brand new", ids(1)).id!!
        hasBoth(new, ids(1))
        assertEquals(1, server.playlists.count { it.name == "Brand new" })
        loseTheAnswerTo("deletePlaylist")
        edits.delete(new)
        assertNull(lib.playlists().firstOrNull { it.id == new })
    }

    /** Saved, but the list couldn't be read again: the next change isn't taken for another device's. */
    @Test fun aSavedListThatCouldNotBeReadAgain() = runBlocking {
        val id = list(0, 1, 2)
        var saved = false
        server.before = { e, _ -> if (saved) throw IOException("gone"); if (e == "createPlaylist") saved = true; null }
        val r = edits.save(id, seen(id), ids(2, 0), 0) as Saved.Done
        assertFalse(r.now.sure)
        server.before = { _, _ -> null }
        val then = edits.save(id, r.now, ids(0), 0)
        assertEquals(ids(0), (then as Saved.Done).now.ids)
        hasBoth(id, ids(0))
    }

    /** A refresh that began before a change must not bring the old list back. */
    @Test fun aSlowRefreshDoesNotCoverAChange() = runBlocking {
        val id = list(0, 1, 2)
        val asked = CompletableDeferred<Unit>()
        val go = CompletableDeferred<Unit>()
        server.before = { e, _ ->
            if (e == "getPlaylists" && !asked.isCompleted) { asked.complete(Unit); val old = server.make(e, Parameters.Empty); go.await(); old } else null
        }
        lib.sync.event(SyncRules.Event.serverBack)
        asked.await()
        val add = scope.async { edits.add(id, ids(4)) }
        delay(100)
        go.complete(Unit)
        add.await()
        withTimeout(10_000) { lib.sync.join() }
        hasBoth(id, ids(0, 1, 2, 4))
    }

    /** Songs the server doesn't have (any more) are left out: how many arrived is told. */
    @Test fun songsTheServerDoesNotHave() = runBlocking {
        val id = list(0, 1)
        val a = edits.add(id, listOf("gone", songs[3].id, "gone too"))
        assertEquals(1, a.arrived)
        assertEquals(0, edits.add(id, listOf("gone")).arrived)
        hasBoth(id, ids(0, 1, 3))
        val new = edits.create("Some", listOf("gone", songs[2].id))
        assertEquals(1, new.arrived)
        hasBoth(new.id!!, ids(2))
    }

    /** One that doesn't say when a list changed: its songs tell. */
    @Test fun aServerWithoutTimes() = runBlocking {
        val id = list(0, 1, 2)
        server.playlists = server.playlists.map { it.copy(changed = null) }
        read(SyncRules.Event.reload)
        val s = seen(id).copy(changed = null)
        server.playlists = server.playlists.map { it.copy(entry = listOf(songs[4]), songCount = 1, changed = null) }
        assertTrue(edits.save(id, s, ids(1), 0) is Saved.ChangedElsewhere)
        assertTrue(edits.save(id, Seen(null, ids(4), 1), ids(1), 0) is Saved.Done)
    }

    /** The time a list was changed at didn't move, nor its length: after a change made here it is read all the same. */
    @Test fun aChangeWithinTheSameMomentIsReadToo() = runBlocking {
        val id = list(0, 1, 2)
        server.sameTime = true
        assertTrue(edits.save(id, seen(id), ids(2, 0, 1), 0) is Saved.Done)
        hasBoth(id, ids(2, 0, 1))
    }

    @Test fun everyChangeIsAFormAndNeverInTheAddress() = runBlocking {
        val sent = ArrayList<String>()
        val client = SubsonicClient(ServerConfig("http://nd.test", "tester", "t", "s"), HttpClient(MockEngine { r ->
            sent += "${r.method.value} ${r.url.encodedPath.substringAfterLast('/')} ${r.url.encodedQuery} ${(r.body as FormDataContent).formData.entries().filter { it.key.length > 1 }.joinToString { "${it.key}=${it.value}" }}"
            respond("""{"subsonic-response":{"status":"ok","version":"1.16.1"}}""")
        }))
        assertNull(client.createPlaylist("A&B", listOf("1", "2")))
        client.replacePlaylist("p", listOf("2", "2"))
        client.updatePlaylist("p", name = "n", add = listOf("3"), remove = 0..2)
        client.deletePlaylist("p")
        assertEquals(
            listOf(
                "POST createPlaylist  name=[A&B], songId=[1, 2]", "POST createPlaylist  playlistId=[p], songId=[2, 2]",
                "POST updatePlaylist  playlistId=[p], name=[n], songIdToAdd=[3], songIndexToRemove=[0, 1, 2]", "POST deletePlaylist  id=[p]",
            ),
            sent,
        )
        assertTrue(runCatching { client.replacePlaylist("p", emptyList()) }.exceptionOrNull() is IllegalArgumentException)
    }

    @Test fun whichListsAreMine() {
        fun p(readonly: Boolean = false, owner: String? = "Toni", until: String? = null) = Playlist("p", "P", owner = owner, readonly = readonly, validUntil = until).editableBy("toni")
        assertTrue("the login's own spelling", p())
        assertTrue("a server that doesn't say", p(owner = null))
        assertFalse(p(readonly = true))
        assertFalse(p(owner = "guest"))
        assertFalse(p(until = "2026-12-24T10:00:00Z"))
        assertNotNull(PlaylistEdits.MAX_SONGS)
    }
}

/** The same against a real Navidrome ([RigHost]). */
class V180PlaylistEditsRigTest : V180PlaylistEditsCases(RigHost())
