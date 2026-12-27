package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionTracer
import androidx.compose.runtime.Composer
import androidx.compose.runtime.InternalComposeTracingApi
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performScrollToIndex
import com.tonihk00.clearplay.data.DownloadState
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.library.LibraryTabs
import com.tonihk00.clearplay.ui.shell.AppRoot
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.job
import org.junit.After
import org.junit.AfterClass
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.BeforeClass
import org.junit.Rule
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowLooper
import java.util.concurrent.ConcurrentHashMap

/**
 * The whole app on screen with a server on this machine ([V180Server]): tap, scroll, lose the connection,
 * and see what was asked and what was drawn. For the screens of 1.8.0.
 */
abstract class V180App(protected val nd: V180Server = V180Server()) {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    protected val app get() = ClearPlayApp.instance
    protected lateinit var url: String

    @Before fun listen() {
        // Robolectric's native part looks up its classes at the first use of a buffer. A cover decoded in the
        // background while this thread loads classes too was that first use, and ended the JVM: so it is done here.
        android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888).copyPixelsToBuffer(java.nio.ByteBuffer.allocateDirect(4))
        val cm = app.getSystemService(android.net.ConnectivityManager::class.java)
        val caps = org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
        shadowOf(caps).addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
        shadowOf(cm).setNetworkCapabilities(cm.activeNetwork, caps)
        url = nd.listen()
        nd.user = "toni"
        // Frames come only from here: a ring that turns until the server answers would hold waitForIdle for good.
        rule.mainClock.autoAdvance = false
    }

    @After fun signOut() {
        @OptIn(InternalComposeTracingApi::class) Composer.setTracer(null)
        nd.down = false
        run { app.servers.setLocalMode(false) }
        for (s in run { app.servers.servers.first() }) { app.forgetLibrary(s); run { app.servers.remove(s) } }
        await("signed out") { app.session.value == Session.LoggedOut && app.appLibrary == null }
        nd.stop()
        app.appScope.cancel()
        OwnStores.next()
    }

    /** Lets the app work until [until] holds: its clock, its main thread and the real threads behind them. */
    protected fun await(what: String, ms: Long = 15_000, until: () -> Boolean) {
        val end = System.nanoTime() + ms * 1_000_000
        while (!until()) {
            if (System.nanoTime() > end) throw AssertionError("$what: not after $ms ms. Asked: ${nd.log.takeLast(12)}")
            ShadowLooper.idleMainLooper(16, java.util.concurrent.TimeUnit.MILLISECONDS)
            tellCompose()
            rule.mainClock.advanceTimeByFrame()
            Thread.sleep(4)
        }
    }

    protected fun <T> run(block: suspend () -> T): T {
        val r = app.appScope.async { block() }
        await("an answer") { r.isCompleted }
        @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
        return r.getCompleted()
    }

    /** Until nothing moves any more. */
    protected fun settle(ms: Long = 1_200) {
        repeat(6) { ShadowLooper.idleMainLooper(); Thread.sleep(8); tellCompose(); rule.mainClock.advanceTimeBy(ms / 6) }
        rule.waitForIdle()
    }

    /**
     * In the app Compose hears by itself of state that changed outside a composition. In one JVM for all tests what
     * tells it can be gone with the test it was started in (after GlassTabBarTest every tap here did nothing).
     */
    protected fun tellCompose() = rule.runOnUiThread { androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications() }

    protected fun show() { rule.setContent { ClearPlayTheme { AppRoot() } }; settle() }

    protected fun signIn(stored: Boolean = true): AppLibrary {
        await("the app looked for a login") { app.session.value != Session.Loading }
        run { app.servers.saveAndActivate(ServerConfig(url, "toni", "t", "s")) }
        await("signed in") { app.appLibrary != null && app.library.value === app.appLibrary }
        if (stored) await("the library is read") { app.appLibrary!!.isStored }
        return app.appLibrary!!
    }

    protected fun connection(there: Boolean) {
        nd.down = !there
        app.connection.recheck()
        await(if (there) "online" else "offline", 25_000) { app.connection.online.value == there }
        settle()
    }

    /** What was asked since [from], without covers and without the app looking whether the server is there. */
    protected fun asked(from: Int = 0): List<String> = nd.log.drop(from).filterNot { it.substringBefore(' ') in setOf("getCoverArt", "ping", "getOpenSubsonicExtensions") }

    protected fun sees(text: String) = rule.onAllNodesWithText(text).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()
    protected fun seesIcon(name: String) = rule.onAllNodesWithContentDescription(name).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()
    /** Taps what carries [text], wherever it is on the page; [now]: without waiting for what follows. */
    protected fun tap(text: String, now: Boolean = false) = click(rule.onAllNodesWithText(text).fetchSemanticsNodes(), text, now)
    protected fun tapIcon(name: String, now: Boolean = false) = click(rule.onAllNodesWithContentDescription(name).fetchSemanticsNodes(), name, now)
    /** One of the Library's tabs; their row scrolls sideways. */
    protected fun libraryTab(name: String) {
        val row = hasScrollToIndexAction() and SemanticsMatcher.keyIsDefined(SemanticsProperties.HorizontalScrollAxisRange)
        // (Not performScrollToNode: it waits for frames that come only from here.)
        if (!sees(name)) { rule.onAllNodes(row).onFirst().performScrollToIndex(LibraryTabs.indexOf(name)); settle() }
        tap(name)
    }
    /** One of the four pages of the bar. */
    protected fun goTo(tab: String) = click(rule.onAllNodesWithText(tab).fetchSemanticsNodes().reversed(), tab, false) // the bar comes last
    private fun click(nodes: List<androidx.compose.ui.semantics.SemanticsNode>, what: String, now: Boolean) {
        val n = nodes.firstOrNull { SemanticsActions.OnClick in it.config } ?: throw AssertionError("nothing to tap: $what (${nodes.size} without a click)")
        rule.runOnUiThread { n.config[SemanticsActions.OnClick].action!!() }
        if (!now) settle()
    }

    /** Requests a page makes to show something (not those of the library's own look for changes). */
    protected fun pageRequests(from: Int = 0) = asked(from).filter {
        it.substringBefore(' ') in setOf("getAlbumList2", "getAlbum", "getArtists", "getArtist", "getGenres", "getSongsByGenre", "getPlaylist", "search3", "getRandomSongs")
    }

    /** Which of the library's names are on screen, and where: the page's place. */
    protected fun places(): Map<String, Int> {
        val names = nd.songs.flatMapTo(HashSet()) { listOf(it.title, it.album) } + nd.artists.map { it.name } + nd.playlists.map { it.name } + nd.songs.flatMap { s -> s.genres.map { it.name } }
        return texts().filterKeys { it in names }
    }

    /** Every text on screen and its top. */
    protected fun texts(): Map<String, Int> {
        val texts = rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Text), useUnmergedTree = true).fetchSemanticsNodes(atLeastOneRootRequired = false)
        return texts.filter { it.boundsInRoot.height > 0f && it.boundsInRoot.width > 0f }.mapNotNull { n ->
            n.config[SemanticsProperties.Text].firstOrNull()?.text?.let { it to n.boundsInRoot.top.toInt() }
        }.toMap()
    }

    protected val scrolling = hasScrollToIndexAction() and SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange)
    protected fun scrollTo(index: Int) { rule.onAllNodes(scrolling).onLast().performScrollToIndex(index); settle() }

    /**
     * Lets [tap] open a page and goes on frame by frame until it is there: [there] in the first frame of [page], and
     * one step more of [below], what stands under the header, in each frame after it.
     */
    protected fun firstFrame(what: String, page: () -> Boolean, tap: () -> Unit, there: () -> Boolean, below: List<() -> Boolean>) {
        val others = app.appScope.coroutineContext.job.children.toSet()
        tap()
        // A page waits 100 ms for its content, by the clock that this test moves. The reading takes real time: on a busy
        // machine the clock was ahead of it, and the page opened without. How long it takes is measured on the phone.
        val reads = app.appScope.coroutineContext.job.children.filter { it !in others }.toList()
        val end = System.nanoTime() + 10_000_000_000
        while (reads.any { it.isActive } && System.nanoTime() < end) { ShadowLooper.idleMainLooper(); Thread.sleep(2) }
        var frames = 0
        while (!page()) {
            assertTrue("$what opened", frames++ < 400)
            ShadowLooper.idleMainLooper(); Thread.sleep(2); tellCompose(); rule.mainClock.advanceTimeByFrame()
        }
        assertTrue("$what has its header in its first frame: ${texts().keys}", there())
        below.forEachIndexed { i, step ->
            assertFalse("$what: step ${i + 1} below the header would hold frame ${i + 1} up", step())
            rule.mainClock.advanceTimeByFrame()
            assertTrue("$what has step ${i + 1} in frame ${i + 2}: ${texts().keys}", step())
        }
        settle()
    }

    @Suppress("UNCHECKED_CAST")
    private fun <T> flow(owner: Any, name: String) = owner.javaClass.getDeclaredField(name).apply { isAccessible = true }.get(owner) as MutableStateFlow<T>

    /** What the player says, without a player. */
    protected val playerSays: MutableStateFlow<PlayerState> get() = flow(app.player, "_state")
    protected fun plays(songs: List<Song>, index: Int = 0, playing: Boolean = true) {
        rule.runOnUiThread { playerSays.value = PlayerState(songs[index], playing, queue = songs, index = index, durationMs = 180_000, starts = 1) }
        settle()
    }

    /** What the downloads say, without files. The app's own look at its (empty) index comes no more after this. */
    protected fun downloads(states: Map<String, DownloadState>, songs: List<Song> = emptyList()) {
        val looks = com.tonihk00.clearplay.data.Downloads::class.java.getDeclaredField("refreshes").apply { isAccessible = true }.get(app.downloads) as kotlinx.coroutines.channels.Channel<*>
        if (looks.close()) {
            @OptIn(kotlinx.coroutines.DelicateCoroutinesApi::class)
            await("the downloads were looked at") { looks.isClosedForReceive }
            settle()
        }
        rule.runOnUiThread { say(states, songs) }
    }

    private fun say(states: Map<String, DownloadState>, songs: List<Song>) {
        flow<Map<String, DownloadState>>(app.downloads, "_states").value = states
        flow<List<Song>>(app.downloads, "_songs").value = songs
        flow<List<Song>?>(app.downloads, "_all").value = songs
    }

    /** Whether the network is one that costs nothing. (What the system said when the app started comes first.) */
    protected fun unmetered(free: Boolean) {
        ShadowLooper.idleMainLooper()
        flow<Boolean>(app.connection, "_unmetered").value = free
    }

    /** The phone's own music, without its media store. */
    protected fun phoneMusic(songs: List<Song>) { rule.runOnUiThread { flow<List<Song>>(app.phone, "_songs").value = songs }; settle() }

    // ---- which composables ran ----

    private val ran = ConcurrentHashMap<String, Int>()

    /** How often each of the app's composables was composed while [block] ran (one that is skipped doesn't count). */
    @OptIn(InternalComposeTracingApi::class)
    protected fun composed(block: () -> Unit): Map<String, Int> {
        settle()
        ran.clear()
        Composer.setTracer(object : CompositionTracer {
            override fun traceEventStart(key: Int, dirty1: Int, dirty2: Int, info: String) {
                if (!info.startsWith("com.tonihk00")) return
                val name = info.substringBefore(' ').substringAfterLast('.')
                ran.merge(if (name == "<anonymous>") info.substringAfter('(').substringBefore(')') else name, 1, Int::plus)
            }
            override fun traceEventEnd() {}
            override fun isTraceInProgress() = true
        })
        try { block(); settle() } finally { Composer.setTracer(null) }
        return ran.toMap()
    }

    companion object {
        @JvmStatic @BeforeClass fun ownStores() = OwnStores.begin()
        @JvmStatic @AfterClass fun putStoresBack() = OwnStores.end()
    }
}

/**
 * The saved login and settings are one object for the whole process. Here that is hundreds of tests, each with an app
 * of its own that nobody ends: a sign-in reached all of them, and all of them read the library from this test's
 * server. So the apps of these tests get their own; the others find the old one again afterwards.
 */
object OwnStores {
    private val stores by lazy {
        listOf("ServerStoreKt" to "dataStore", "AppSettingsKt" to "settingsStore").map { (file, store) ->
            val delegate = Class.forName("com.tonihk00.clearplay.data.$file").getDeclaredField("$store\$delegate").apply { isAccessible = true }.get(null)
            delegate to delegate.javaClass.getDeclaredField("INSTANCE").apply { isAccessible = true }
        }
    }
    private var others = emptyList<Any?>()

    /** Before the class: its first app isn't made yet. */
    fun begin() { others = stores.map { (delegate, field) -> field.get(delegate) }; next() }
    /** After each test, for the next one's app. */
    fun next() = stores.forEach { (delegate, field) -> field.set(delegate, null) }
    fun end() = stores.forEachIndexed { i, (delegate, field) -> field.set(delegate, others[i]) }
}
