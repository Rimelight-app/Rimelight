package com.tonihk00.clearplay

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.tonihk00.clearplay.data.DownloadState
import com.tonihk00.clearplay.data.LyricsTrack
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.LyricsResult
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.api.lyricsFromText
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.player.LyricsSource
import com.tonihk00.clearplay.ui.player.LyricsState
import com.tonihk00.clearplay.ui.player.LyricsTiming
import com.tonihk00.clearplay.ui.player.lyricsStatus
import com.tonihk00.clearplay.ui.shell.AppRoot
import com.tonihk00.clearplay.ui.shell.CurrentLyrics
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import io.ktor.client.engine.mock.respond
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.lang.reflect.Proxy
import java.util.concurrent.atomic.AtomicInteger

private const val SERVER = "http://demo.local"

private fun app() = ClearPlayApp.instance

private fun signIn(client: SubsonicClient) =
    ClearPlayApp::class.java.getDeclaredField("session").apply { isAccessible = true }.set(app(), MutableStateFlow<Session>(Session.Active(client)))

/** The app looks through its downloads when it starts: until that is over, it would take [downloaded]'s away again. */
private fun downloadsRead() {
    val d = app().downloads
    fun until(cond: () -> Boolean) { val end = System.nanoTime() + 15_000_000_000L; while (!cond()) { check(System.nanoTime() < end); org.robolectric.shadows.ShadowLooper.idleMainLooper(); Thread.sleep(2) } }
    fun field(n: String) = d.javaClass.getDeclaredField(n).apply { isAccessible = true }.get(d)
    until { (field("manager") as androidx.media3.exoplayer.offline.DownloadManager).isInitialized }
    @Suppress("UNCHECKED_CAST") val states = field("_states") as MutableStateFlow<Map<String, DownloadState>>
    // Twice: the first answer may be of a look that had begun before.
    repeat(2) {
        val mark = mapOf("mark" to DownloadState(0, 0f))
        states.value = mark
        d.javaClass.getDeclaredMethod("refresh").apply { isAccessible = true }.invoke(d)
        until { states.value !== mark }
    }
}

/** [songs] are finished downloads of [server]. */
private fun downloaded(vararg songs: Song, server: String? = SERVER) {
    val d = app().downloads
    fun field(n: String) = d.javaClass.getDeclaredField(n).apply { isAccessible = true }
    @Suppress("UNCHECKED_CAST")
    (field("_states").get(d) as MutableStateFlow<Map<String, DownloadState>>).value =
        songs.associate { it.id to DownloadState(androidx.media3.exoplayer.offline.Download.STATE_COMPLETED, 100f) }
    val known = Class.forName("com.tonihk00.clearplay.data.Downloads\$Known").getDeclaredConstructor(ByteArray::class.java, Song::class.java).apply { isAccessible = true }
    field("known").set(d, songs.associate { it.id to known.newInstance(ByteArray(0), it.copy(server = server)) })
}

/** 1.8.2: which lyrics the current song shows, and when (CurrentLyrics), with a server that answers when it is told to. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class V182LyricsLoaderTest {
    private val a = Song("a", "Harbour", artist = "Lamp")
    private val b = Song("b", "Pier", artist = "Lamp")
    private val old = lyricsFromText("[00:01.00]Old words\n[00:05.00]Second")
    private val new = lyricsFromText("[00:01.00]<00:01.00>New <00:02.00>words\n[00:05.00]Second")
    private val asked = ArrayList<Pair<String, CompletableDeferred<LyricsResult>>>()

    private val library = Proxy.newProxyInstance(MusicLibrary::class.java.classLoader, arrayOf(MusicLibrary::class.java)) { _, m, args ->
        when (m.name) {
            "getHasServer", "getServerAnswers" -> true
            "lyrics" -> {
                val answer = CompletableDeferred<LyricsResult>()
                synchronized(asked) { asked += (args!![0] as Song).id to answer }
                @Suppress("UNCHECKED_CAST")
                (suspend { answer.await() } as (Any?) -> Any?)(args[1])
            }
            "hashCode" -> 1
            "equals" -> false
            else -> throw UnsupportedOperationException(m.name)
        }
    } as MusicLibrary

    private val lyrics by lazy { CurrentLyrics(app()) }
    private val shown get() = lyrics.state as? LyricsState.Ready
    private val store get() = app().downloads.lyrics

    @Before fun signedIn() { signIn(FakeServer.client); downloadsRead() }
    @After fun clean() { store.deleteAll(); app().ownLyrics.forget(LyricsTrack.of(a, app().client).account); downloaded() }

    private suspend fun until(what: String, cond: () -> Boolean) = try {
        withTimeout(10_000) { while (!cond()) delay(2) }
    } catch (_: kotlinx.coroutines.TimeoutCancellationException) { throw AssertionError("$what: ${lyrics.state}") }

    private fun CoroutineScope.follows(s: Song?): Job = launch(Dispatchers.Default) { lyrics.follow(s, library) }
    private suspend fun request(n: Int): CompletableDeferred<LyricsResult> { until("request $n") { synchronized(asked) { asked.size >= n } }; return asked[n - 1].second }

    @Test fun theSavedCopyIsThereBeforeTheAnswer() = runBlocking {
        downloaded(a); store.save("a", old, SERVER)
        val f = follows(a)
        val answer = request(1)
        assertEquals(old, shown!!.lyrics); assertEquals(LyricsSource.Download, shown!!.source)
        answer.complete(LyricsResult.Found(new)); f.join()
        assertEquals(new, shown!!.lyrics); assertEquals(LyricsSource.Server, shown!!.source)
        assertEquals("kept for the next time without a server", new, store.load("a", SERVER))
        assertTrue("with its words", store.load("a", SERVER)!!.wordSynced)
    }

    @Test fun aFailureKeepsTheCopyAndSaysSo() = runBlocking {
        downloaded(a); store.save("a", old, SERVER)
        val f = follows(a)
        request(1).complete(LyricsResult.Failed(java.io.IOException("timeout"))); f.join()
        assertEquals(old, shown!!.lyrics); assertTrue(shown!!.stale)
        assertEquals("Line synced · Download", lyricsStatus(lyrics.state, true).first)
        assertTrue(lyricsStatus(lyrics.state, true).second.any { "no answer" in it })
        assertEquals(old, store.load("a", SERVER))
        // Not downloaded, no answer: nobody knows whether there are any.
        val g = follows(b)
        until("b") { synchronized(asked) { asked.size == 2 } }
        request(2).complete(LyricsResult.Failed(java.io.IOException("timeout"))); g.join()
        assertEquals(LyricsState.Failed, lyrics.state)
        assertEquals("Couldn't load lyrics", lyricsStatus(lyrics.state, true).first)
    }

    @Test fun confirmedThatThereAreNone() = runBlocking {
        downloaded(a); store.save("a", old, SERVER)
        val f = follows(a)
        request(1).complete(LyricsResult.None); f.join()
        assertEquals(LyricsState.None, lyrics.state); assertFalse(store.has("a", SERVER))
    }

    /** The same id from another server: its copy is neither shown nor changed. */
    @Test fun anotherServersDownloadIsNotThisSongs() = runBlocking {
        downloaded(a, server = "http://elsewhere"); store.save("a", old, "http://elsewhere")
        val f = follows(a)
        val answer = request(1)
        assertEquals(LyricsState.Loading, lyrics.state)
        answer.complete(LyricsResult.Found(new)); f.join()
        assertEquals(new, shown!!.lyrics)
        assertEquals(old, store.load("a", "http://elsewhere")); assertNull(store.load("a", SERVER))
    }

    @Test fun anAnswerForAnEarlierStartChangesNothing() = runBlocking {
        downloaded(a, b)
        // A, B, A: the first A's request is answered last, with what the server had then.
        val first = follows(a); val answerFirst = request(1); first.cancelAndJoin()
        val second = follows(b); request(2); second.cancelAndJoin()
        val third = follows(a); request(3).complete(LyricsResult.Found(new)); third.join()
        answerFirst.complete(LyricsResult.Found(old))
        delay(50)
        assertEquals(new, shown!!.lyrics); assertEquals(new, store.load("a", SERVER))
        assertFalse("B's late answer isn't there either", store.has("b", SERVER))
    }

    @Test fun aDownloadRemovedMeanwhileStaysRemoved() = runBlocking {
        downloaded(a); store.save("a", old, SERVER)
        val f = follows(a); val answer = request(1)
        store.remove("a", SERVER) // Downloads.remove does this
        answer.complete(LyricsResult.Found(new)); f.join()
        assertEquals("still shown", new, shown!!.lyrics)
        assertFalse("but not saved again", store.has("a", SERVER))
    }

    @Test fun retryTapsWhileItIsAskedAreOne() = runBlocking {
        val f = follows(a); val answer = request(1)
        repeat(3) { lyrics.retry() }
        assertEquals("already asking", 0, lyrics.asks)
        answer.complete(LyricsResult.Failed(java.io.IOException("x"))); f.join()
        repeat(3) { lyrics.retry() }
        assertEquals(1, lyrics.asks); assertEquals(LyricsState.Loading, lyrics.state)
        val g = follows(a); request(2).complete(LyricsResult.Found(new)); g.join()
        assertEquals(new, shown!!.lyrics)
    }

    @Test fun anImportComesFirstUntilItIsRemoved() = runBlocking {
        val f = follows(a); request(1).complete(LyricsResult.Found(old)); f.join()
        lyrics.correct(150)
        assertEquals(150, shown!!.delayMs)
        val track = lyrics.track!!
        until("saved") { app().ownLyrics.load(track)?.delayMs == 150 }
        assertTrue(lyrics.import(track, new, "harbour.lrc"))
        assertEquals("looked at again", 1, lyrics.asks)
        follows(a).join()
        assertEquals(1, asked.size) // not asked of the server
        assertEquals(LyricsSource.File, shown!!.source); assertEquals("harbour.lrc", shown!!.file)
        assertEquals("the correction was for the server's", 0, shown!!.delayMs)
        lyrics.correct(-200)
        until("saved") { app().ownLyrics.load(track)?.imported?.delayMs == -200 }
        // Another song doesn't have it, and a file for a song that is over doesn't disturb the one that plays.
        val g = follows(b); request(2).complete(LyricsResult.Found(old)); g.join()
        assertEquals(LyricsSource.Server, shown!!.source); assertEquals(0, shown!!.delayMs)
        assertTrue(lyrics.import(track, new, "again.lrc"))
        assertEquals(1, lyrics.asks)
        follows(a).join()
        assertEquals("a new file starts without a correction", 0, shown!!.delayMs)
        lyrics.removeImport(track)
        assertEquals(2, lyrics.asks)
        val h = follows(a); request(3).complete(LyricsResult.Found(old)); h.join()
        assertEquals(LyricsSource.Server, shown!!.source); assertEquals("its own correction is there again", 150, shown!!.delayMs)
        // Other times: the correction was not made for them.
        val i = follows(a); request(4).complete(LyricsResult.Found(Lyrics(old.lines.map { LyricLine(it.timeMs!! + 700, it.text) }))); i.join()
        assertEquals(0, shown!!.delayMs)
    }

    @Test fun theWordsOfTheOptions() {
        assertEquals("150 ms earlier", LyricsTiming.words(-150)); assertEquals("50 ms later", LyricsTiming.words(50)); assertEquals("Not moved", LyricsTiming.words(0))
        val ready = LyricsState.Ready(new, LyricsSource.Download)
        assertEquals("Word synced · Download", lyricsStatus(ready, true).first)
        val (line, notes) = lyricsStatus(ready, false)
        assertEquals("Line synced · Download", line); assertTrue("says why", notes.single().contains("set to Lines"))
        assertEquals("Plain text · Server", lyricsStatus(LyricsState.Ready(Lyrics(listOf(LyricLine(null, "x"))), LyricsSource.Server), true).first)
    }
}

/** The same on screen: Lyrics options, Retry, timing, and a file through Android's picker. The whole app over a real player. */
@UnstableApi
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V182LyricsControlsTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val asked = AtomicInteger(0)
    @Volatile private var down = false
    private val song = FakeServer.songs[0]
    private lateinit var client: SubsonicClient
    private lateinit var exo: ExoPlayer
    private lateinit var session: MediaSession
    private lateinit var conn: PlayerConnection
    private lateinit var original: PlayerConnection
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val track get() = LyricsTrack.of(song, client)

    private fun set(name: String, v: Any?) = ClearPlayApp::class.java.getDeclaredField(name).apply { isAccessible = true }.set(app(), v)

    @Before fun setUp() {
        client = FakeServer.faultyClient { endpoint, _ ->
            when {
                endpoint == "getLyricsBySongId" -> {
                    asked.incrementAndGet()
                    if (down) 503 to "busy" else 200 to """{"subsonic-response":{"status":"ok","version":"1.16.1","openSubsonic":true,"lyricsList":{"structuredLyrics":[{"lang":"xxx","synced":true,"line":[{"start":0,"value":"The server's line"},{"start":60000,"value":"Another"}]}]}}}"""
                }
                endpoint == "getLyrics" && down -> 503 to "busy"
                else -> null
            }
        }
        signIn(client)
        set("library\$delegate", lazyOf(MutableStateFlow<MusicLibrary?>(client)))
        exo = ExoPlayer.Builder(app()).setLooper(Looper.getMainLooper()).build()
        session = MediaSession.Builder(app(), exo).setId("v182-lyrics-${System.nanoTime()}").build()
        original = app().player
        conn = PlayerConnection(app(), scope, { client }, buildController = {
            MediaController.Builder(app(), session.token).setApplicationLooper(Looper.getMainLooper()).buildAsync().await()
        })
        set("player", conn)
        conn.connect()
    }

    @After fun tearDown() {
        app().ownLyrics.forget(track.account)
        set("player", original); scope.cancel(); session.release(); exo.release()
    }

    private fun settle(ms: Long = 1_000) { rule.mainClock.advanceTimeBy(ms); rule.waitForIdle() }
    private fun waitFor(what: String, cond: () -> Boolean) {
        val end = System.nanoTime() + 15_000_000_000L
        while (!cond()) { check(System.nanoTime() < end) { "not there: $what" }; Thread.sleep(5); settle(32) }
        settle()
    }
    private fun shows(text: String) = rule.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty()
    private fun tap(text: String) { rule.onNode(hasText(text) and hasClickAction()).performClick(); settle() }
    private fun later() { rule.onNodeWithContentDescription("50 milliseconds later").performClick(); settle() }
    private fun options() { rule.onNodeWithContentDescription("Lyrics options").performClick(); settle() }

    private fun openLyrics() {
        rule.setContent { ClearPlayTheme(reduceMotion = true) { AppRoot() } }
        settle(3_000)
        waitFor("the player") { conn.isConnected }
        rule.runOnUiThread { conn.play(listOf(song)) }
        waitFor("the song") { conn.state.value.current?.id == song.id }
        rule.onAllNodesWithText(song.title)[0].performClick()
        waitFor("the full player") { rule.onAllNodesWithContentDescription("Lyrics").fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithContentDescription("Lyrics").performClick()
        settle()
    }

    /** What the picker gives back for the file [name] with [text]; null: Back. */
    private fun pick(name: String, text: String?) {
        val started = shadowOf(rule.activity).nextStartedActivityForResult
        assertEquals(Intent.ACTION_OPEN_DOCUMENT, started.intent.action)
        if (text == null) return rule.runOnUiThread { shadowOf(rule.activity).receiveResult(started.intent, Activity.RESULT_CANCELED, null) }
        val uri = Uri.parse("content://files.test/$name")
        shadowOf(app().contentResolver).registerInputStreamSupplier(uri) { text.byteInputStream() }
        rule.runOnUiThread { shadowOf(rule.activity).receiveResult(started.intent, Activity.RESULT_OK, Intent().setData(uri)) }
    }

    @Test fun retryAfterAFailure() {
        down = true
        openLyrics()
        waitFor("the failure") { shows("Couldn't load lyrics") }
        assertFalse(shows("No lyrics"))
        down = false
        tap("Retry")
        waitFor("the lyrics") { shows("The server's line") }
        options()
        assertTrue(shows("Line synced · Server"))
    }

    @Test fun aCorrectionIsTakenBackOrKept() {
        openLyrics()
        waitFor("the lyrics") { shows("The server's line") }
        val at = conn.state.value.current!!.id
        options(); tap("Adjust timing"); repeat(3) { later() }
        assertTrue(shows("150 ms later"))
        tap("Cancel")
        options(); assertFalse("nothing was kept", shows("Shown 150 ms later")); tap("Adjust timing")
        assertTrue(shows("Not moved")); rule.onNodeWithContentDescription("50 milliseconds earlier").performClick(); settle(); tap("Done")
        waitFor("saved") { app().ownLyrics.load(track)?.delayMs == -50 }
        options(); assertTrue(shows("Shown 50 ms earlier"))
        assertEquals("the music went on", at, conn.state.value.current!!.id); assertEquals(1, asked.get())
    }

    @Test fun aFileIsReadShownAndConfirmedFirst() {
        openLyrics()
        waitFor("the lyrics") { shows("The server's line") }
        options(); tap("Import lyrics"); pick("x", null); settle()
        assertTrue("Back: as before", shows("The server's line")); assertNull(app().ownLyrics.load(track))
        options(); tap("Import lyrics"); pick("x.lrc", "\u0000\u0001"); waitFor("why not") { shows("This isn't a text file") }
        assertNull(app().ownLyrics.load(track))
        tap("Choose another"); pick("mine.lrc", "[00:00.00]<00:00.00>From <00:00.90>a file\n[01:00.00]End")
        waitFor("the preview") { shows("Import lyrics?") }
        assertTrue(shows("Word synced · 2 lines")); assertTrue(shows("${song.title} · ${song.artist}"))
        tap("Cancel"); assertNull(app().ownLyrics.load(track))
        options(); tap("Import lyrics"); pick("mine.lrc", "[00:00.00]<00:00.00>From <00:00.90>a file\n[01:00.00]End")
        waitFor("the preview") { shows("Import lyrics?") }
        tap("Use")
        waitFor("the file") { shows("From a file") && !shows("The server's line") }
        options(); assertTrue(shows("Word synced · Imported file")); tap("Remove imported lyrics")
        waitFor("the server's") { shows("The server's line") }
        assertNull(app().ownLyrics.load(track))
    }

    /** The song went on while the picker was open: the file is for the one it was chosen for. */
    @Test fun aFileIsForTheSongItWasChosenFor() {
        val next = FakeServer.songs[1]
        openLyrics()
        waitFor("the lyrics") { shows("The server's line") }
        options(); tap("Import lyrics")
        rule.runOnUiThread { conn.play(listOf(next)) }
        waitFor("the next song") { conn.state.value.current?.id == next.id }
        pick("mine.lrc", "[00:00.00]From a file\n[01:00.00]End")
        waitFor("the preview") { shows("Import lyrics?") }
        assertTrue(shows("${song.title} · ${song.artist}"))
        tap("Use")
        waitFor("saved") { app().ownLyrics.load(track)?.imported != null }
        assertNull(app().ownLyrics.load(LyricsTrack.of(next, client)))
        assertFalse(shows("From a file"))
    }

    @Test fun aFileIsNotForAnotherAccount() {
        openLyrics()
        waitFor("the lyrics") { shows("The server's line") }
        options(); tap("Import lyrics")
        val other = SubsonicClient(client.server.copy(user = "somebody"), io.ktor.client.HttpClient(io.ktor.client.engine.mock.MockEngine { respondOk() }))
        rule.runOnUiThread { @Suppress("UNCHECKED_CAST") (app().session as MutableStateFlow<Session>).value = Session.Active(other) }
        settle()
        pick("mine.lrc", "[00:00.00]From a file\n[01:00.00]End")
        waitFor("why not") { shows("The account changed") }
        assertNull(app().ownLyrics.load(track)); assertNull(app().ownLyrics.load(LyricsTrack.of(song, other)))
    }
}

private fun io.ktor.client.engine.mock.MockRequestHandleScope.respondOk() =
    respond("""{"subsonic-response":{"status":"ok","version":"1.16.1","openSubsonic":true}}""", io.ktor.http.HttpStatusCode.OK)
