package com.tonihk00.clearplay

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProviderInfo
import android.content.ComponentName
import android.graphics.Bitmap
import android.os.Looper
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.testing.unit.runGlanceAppWidgetUnitTest
import androidx.glance.testing.unit.hasContentDescriptionEqualTo
import androidx.glance.testing.unit.hasText
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.SimpleBasePlayer
import androidx.media3.common.util.UnstableApi
import coil3.ImageLoader
import com.tonihk00.clearplay.ui.components.coverRequest
import coil3.SingletonImageLoader
import coil3.asImage
import coil3.decode.DataSource
import coil3.intercept.Interceptor
import coil3.request.CachePolicy
import coil3.request.ErrorResult
import coil3.request.ImageResult
import coil3.request.SuccessResult
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.QueueStore
import com.tonihk00.clearplay.widget.RimelightWidgetWide
import com.tonihk00.clearplay.widget.WidgetContent
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import com.tonihk00.clearplay.widget.WidgetUpdater
import com.tonihk00.clearplay.widget.WidgetView
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

/**
 * 1.6.5 §1: the widget always ends on what the player service plays. Covers come from a fake image
 * loader whose covers arrive when the test says so (a slow server); a widget is placed (Robolectric's
 * AppWidgetManager) so the drawing path runs as on a phone.
 */
internal object WidgetWorld {
    val app: ClearPlayApp get() = RuntimeEnvironment.getApplication() as ClearPlayApp

    /** Covers by art id: a gate per cover (null: arrives at once) and which are "on the phone" already. */
    val gates = ConcurrentHashMap<String, CompletableDeferred<Unit>>()
    val onPhone: MutableSet<String> = PhoneCovers()

    /**
     * Covers on the phone are in the image loader's memory cache, as after Coil loaded them (the widget
     * reads Coil's caches directly for a cover it may not fetch: WidgetRepo.cachedCover).
     */
    private class PhoneCovers(private val set: MutableSet<String> = ConcurrentHashMap.newKeySet()) : MutableSet<String> by set {
        override fun add(element: String): Boolean {
            val req = coverRequest(app, app.client, element, 300) ?: error("no cover request for $element")
            val bmp = Bitmap.createBitmap(32, 32, Bitmap.Config.ARGB_8888).apply { eraseColor(colours[element] ?: 0xFF777777.toInt()) }
            SingletonImageLoader.get(app).memoryCache!![coil3.memory.MemoryCache.Key(req.memoryCacheKey!!)] = coil3.memory.MemoryCache.Value(bmp.asImage())
            return set.add(element)
        }
    }
    val asked = CopyOnWriteArrayList<String>()
    val colours = mapOf("al1" to 0xFF2050C0.toInt(), "al2" to 0xFFC03020.toInt(), "al3" to 0xFF20A040.toInt(), "al4" to 0xFF909020.toInt())

    fun artOf(url: String) = Regex("[?&]id=([^&]+)").find(url)?.groupValues?.get(1) ?: url

    private object Covers : Interceptor {
        override suspend fun intercept(chain: Interceptor.Chain): ImageResult {
            val art = artOf(chain.request.data.toString())
            val network = chain.request.networkCachePolicy != CachePolicy.DISABLED
            asked += "$art${if (network) "" else "(cached)"}"
            if (!network && art !in onPhone) return ErrorResult(null, chain.request, IOException("not on the phone"))
            if (network) gates[art]?.await()
            onPhone += art
            val bmp = Bitmap.createBitmap(32, 32, Bitmap.Config.ARGB_8888).apply { eraseColor(colours[art] ?: 0xFF777777.toInt()) }
            return SuccessResult(bmp.asImage(), chain.request, DataSource.NETWORK)
        }
    }

    fun setUp() {
        gates.clear(); onPhone.clear(); asked.clear()
        @OptIn(coil3.annotation.DelicateCoilApi::class)
        SingletonImageLoader.setUnsafe(ImageLoader.Builder(app).components { add(Covers) }.build())
        // A signed-in account, set directly: the widget reads app.session, and the DataStore it normally
        // comes from is a process-wide singleton that an earlier Robolectric test in the same JVM can
        // leave unusable (seen after V164WidgetTest). One Wide widget on the home screen.
        ClearPlayApp::class.java.getDeclaredField("session").apply { isAccessible = true }.set(app, kotlinx.coroutines.flow.MutableStateFlow<Session>(
            Session.Active(com.tonihk00.clearplay.data.api.SubsonicClient(ServerConfig("http://192.168.1.10:4533", "toni", "t0ken", "s4lt")))))
        val mgr = shadowOf(AppWidgetManager.getInstance(app))
        val cn = ComponentName(app, RimelightWidgetWide::class.java)
        mgr.addInstalledProvider(AppWidgetProviderInfo().apply { provider = cn })
        mgr.bindAppWidgetId(1, cn)
        check(app.client != null) { "not signed in: ${app.session.value}" }
        // Warm-up: one whole write and draw of another song (cold class loading in a fresh sandbox
        // takes seconds; the tests' time limits are for the widget, not for that).
        val warm = FakeServer.album("al3").song[0]
        onPhone += warm.coverArt!!
        serviceWrites(snapshot(warm))
        check(waitUntil(60_000) { (WidgetRepo.model.value?.view as? WidgetView.Song)?.song?.id == warm.id }) { "warm-up draw" }
        settle()
        asked.clear()
    }

    val key get() = QueueStore.keyOf(app.client!!.server)

    fun snapshot(song: Song, next: Song? = null, playing: Boolean = true) =
        WidgetSnapshot(key, song, next, playing, positionMs = 0, durationMs = song.duration * 1000L)

    /** What the player service does on a change (PlaybackService.widgetChanged). */
    fun serviceWrites(s: WidgetSnapshot) = WidgetRepo.post(app, s)

    fun shown(): WidgetModel? = WidgetRepo.model.value

    /** For a failure message: the widget's log lines and where the app's threads are. */
    fun diagnose(): String {
        val logs = org.robolectric.shadows.ShadowLog.getLogsForTag("RimelightWidget").joinToString(" | ") { "${it.msg} ${it.throwable?.stackTraceToString()?.take(1500)}" }
        val threads = Thread.getAllStackTraces().entries.filter { (_, st) -> st.any { "clearplay" in it.className || "coil" in it.className || "glance" in it.className || "datastore" in it.className } }
            .joinToString(" || ") { (t, st) -> t.name + ": " + st.take(25).joinToString(" < ") { "${it.className.substringAfterLast('.')}.${it.methodName}:${it.lineNumber}" } }
        return "asked=$asked logs=[$logs] threads=[$threads]"
    }
    fun shownTitle(): String? = (shown()?.view as? WidgetView.Song)?.song?.title

    fun waitUntil(ms: Long, cond: () -> Boolean): Boolean {
        val end = System.currentTimeMillis() + ms
        while (System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idle()
            if (cond()) return true
            Thread.sleep(10)
        }
        shadowOf(Looper.getMainLooper()).idle()
        return cond()
    }

    /** Lets everything queued settle (no new draw for 300 ms). */
    fun settle() {
        var last = shown()
        var still = 0
        repeat(400) {
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(10)
            if (shown() === last) still++ else { still = 0; last = shown() }
            if (still >= 30) return
        }
    }
}

@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V165WidgetTest {
    private val w = WidgetWorld
    private val a = FakeServer.album("al1").song[0]   // the song started in the app (cover al1)
    private val b = FakeServer.album("al2").song[1]   // the song the widget's Next skipped to (cover al2; "Weathervane")
    private val draws = CopyOnWriteArrayList<WidgetModel>()

    @Before fun setUp() {
        WidgetRepo.resetForTests()
        // Every draw, recorded. Glance's own composition of the drawn model is everySizeDrawsTheNewSong's
        // (a real composition here would run off Robolectric's main thread).
        WidgetRepo.pusher = { _, m -> draws += m }
        w.setUp()
        draws.clear()
    }

    @After fun tearDown() {
        w.gates.values.forEach { it.complete(Unit) }
        w.settle()
        WidgetRepo.resetForTests()
    }

    private fun titleOf(m: WidgetModel) = (m.view as? WidgetView.Song)?.song?.title
    private fun coverColour(m: WidgetModel) = m.cover?.getPixel(0, 0)

    /**
     * THE BUG (fails on 1.6.4): a song started in the app whose cover is still loading (a new album:
     * not on the phone yet), then Next on the widget. 1.6.4 redrew under one lock while loading the
     * cover, so the skip waited behind A's cover and the widget kept A (for as long as the cover took,
     * here: until the end of the check). Now the new title is drawn at once.
     */
    @Test fun skipFromTheWidgetAfterAnInAppStartShowsTheNewSongAtOnce() {
        assertNotEquals(a.coverArt, b.coverArt)
        w.gates["al1"] = CompletableDeferred()          // A's cover: slow
        w.serviceWrites(w.snapshot(a))                   // started in the app
        Thread.sleep(50)
        w.serviceWrites(w.snapshot(b))                   // Next on the widget
        val ok = w.waitUntil(2_000) { w.shownTitle() == b.title }
        assertTrue("the widget shows ${w.shownTitle()} 2 s after the skip, not ${b.title}; " + w.diagnose(), ok)
        w.gates["al1"]!!.complete(Unit)                  // A's cover arrives late
        w.settle()
        assertEquals(b.title, w.shownTitle())
    }

    /** Ordering: A's cover arrives after B was drawn: never drawn, never A's title again. */
    @Test fun aLateCoverOfTheOldSongIsNeverDrawn() {
        w.gates["al1"] = CompletableDeferred()
        w.serviceWrites(w.snapshot(a))
        w.waitUntil(2_000) { w.shownTitle() == a.title }
        w.serviceWrites(w.snapshot(b))
        w.waitUntil(2_000) { w.shownTitle() == b.title }
        w.gates["al1"]!!.complete(Unit)
        w.settle()
        val afterB = draws.dropWhile { titleOf(it) != b.title }
        assertTrue(afterB.isNotEmpty())
        assertTrue("a draw after B showed A: ${afterB.map(::titleOf)}", afterB.all { titleOf(it) == b.title })
        assertTrue("A's cover drawn after B", afterB.none { coverColour(it) == w.colours["al1"] })
        assertEquals(w.colours["al2"], coverColour(w.shown()!!))
        // Draws are numbered and only go forward.
        assertEquals(draws.map { it.seq }.sorted(), draws.map { it.seq })
    }

    /** During a skip: the new title at once (no cover, never the old one), the new cover when ready. */
    @Test fun newTitleFirstThenItsCoverNeverAMix() {
        w.serviceWrites(w.snapshot(a))
        w.waitUntil(2_000) { w.shownTitle() == a.title && w.shown()?.cover != null }
        w.gates["al2"] = CompletableDeferred()
        w.serviceWrites(w.snapshot(b))
        assertTrue(w.waitUntil(2_000) { w.shownTitle() == b.title })
        val first = w.shown()!!
        assertNull("B's title with a cover before B's cover came", first.cover)
        w.gates["al2"]!!.complete(Unit)
        assertTrue(w.waitUntil(2_000) { w.shown()?.cover != null })
        assertEquals(b.title, w.shownTitle())
        assertEquals(w.colours["al2"], coverColour(w.shown()!!))
        assertTrue(draws.none { titleOf(it) == b.title && coverColour(it) == w.colours["al1"] })
    }

    /**
     * A slow server for covers elsewhere in the app (seen on the emulator: the album page's covers
     * delayed 20 s): every image request through the loader hangs, as an OkHttp call does behind
     * OkHttp's limit of 5 calls per server. The widget looks for a cover on the phone WITHOUT a
     * request (Coil's caches directly), so the new title is drawn at once. With Coil's own
     * network-disabled request (1.6.5's first build) the title waited for that queue.
     */
    @Test fun aBusyServerNeverHoldsUpTheTitle() {
        hangingLoader()
        w.serviceWrites(w.snapshot(b))
        val ok = w.waitUntil(2_000) { w.shownTitle() == b.title }
        assertTrue("the widget shows ${w.shownTitle()} 2 s after the change, not ${b.title}; " + w.diagnose(), ok)
        assertEquals(null, w.shown()!!.cover)
    }

    /** Same, with the cover in Coil's disk cache (not in memory): it comes with the title, read from the file. */
    @Test fun aCoverInTheDiskCacheComesWithTheTitleWithoutARequest() {
        val loader = hangingLoader()
        val key = coverRequest(w.app, w.app.client, b.coverArt!!, 300)!!.diskCacheKey!!
        val png = java.io.ByteArrayOutputStream().also { out ->
            android.graphics.Bitmap.createBitmap(40, 40, android.graphics.Bitmap.Config.ARGB_8888).apply { eraseColor(w.colours["al2"]!!) }
                .compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
        }.toByteArray()
        loader.diskCache!!.openEditor(key)!!.apply { loader.diskCache!!.fileSystem.write(data) { write(png) }; commit() }
        w.serviceWrites(w.snapshot(b))
        val ok = w.waitUntil(2_000) { w.shownTitle() == b.title }
        assertTrue("the widget shows ${w.shownTitle()} 2 s after the change, not ${b.title}; " + w.diagnose(), ok)
        assertEquals(w.colours["al2"], coverColour(w.shown()!!))
    }

    /** An image loader whose every request hangs (a server that doesn't answer), with a disk cache. */
    private fun hangingLoader(): coil3.ImageLoader {
        val loader = coil3.ImageLoader.Builder(w.app)
            .components { add(coil3.intercept.Interceptor { _ -> kotlinx.coroutines.awaitCancellation() }) }
            .diskCache { coil3.disk.DiskCache.Builder().directory(with(okio.Path.Companion) { w.app.cacheDir.resolve("v165-covers-${System.nanoTime()}").toOkioPath() }).build() }
            .build()
        @OptIn(coil3.annotation.DelicateCoilApi::class)
        SingletonImageLoader.setUnsafe(loader)
        return loader
    }

    /**
     * The app comes to the front (a redraw without the network) while the new song's cover is still
     * coming from the server: the redraw cancels that load, so it takes it over and the cover is still
     * drawn when it arrives. Before, the widget kept the placeholder disc until the next song (seen on
     * the emulator after the slow-cover runs).
     */
    @Test fun aRedrawWhileTheCoverLoadsStillGetsIt() {
        w.gates["al2"] = CompletableDeferred()          // B's cover: slow
        w.serviceWrites(w.snapshot(b))
        assertTrue(w.waitUntil(2_000) { w.shownTitle() == b.title })
        assertEquals(null, w.shown()!!.cover)
        WidgetRepo.request(w.app)                        // the app to the front: no network of its own
        w.waitUntil(300) { false }
        w.gates["al2"]!!.complete(Unit)                  // the cover arrives
        assertTrue("no cover after the redraw; " + w.diagnose(), w.waitUntil(3_000) { w.shown()?.cover != null })
        assertEquals(w.colours["al2"], coverColour(w.shown()!!))
        assertEquals(b.title, w.shownTitle())
    }

    /** A cover already on the phone comes with the title in one draw. */
    @Test fun aCoverOnThePhoneComesWithTheTitle() {
        w.onPhone += "al2"
        w.serviceWrites(w.snapshot(b))
        assertTrue(w.waitUntil(2_000) { w.shownTitle() == b.title })
        assertEquals(w.colours["al2"], coverColour(w.shown()!!))
    }

    /** Many quick changes (skips, a refill): the widget ends on the last one, and never goes back. */
    @Test fun manyQuickChangesEndOnTheLast() {
        val all = FakeServer.album("al4").song
        all.forEach { w.gates[it.coverArt!!] = CompletableDeferred() }
        for (s in all) w.serviceWrites(w.snapshot(s))
        assertTrue(w.waitUntil(3_000) { w.shownTitle() == all.last().title })
        w.gates.values.forEach { it.complete(Unit) }
        w.settle()
        assertEquals(all.last().title, w.shownTitle())
        val order = draws.mapNotNull { titleOf(it) }.map { t -> all.indexOfFirst { it.title == t } }
        assertEquals("draws went back: $order", order.sorted(), order)
    }

    /** The safety net (app to the front / back, service start): one redraw of what is saved, no network. */
    @Test fun requestRedrawsTheSavedStateWithoutTheNetwork() {
        WidgetRepo.store(w.app).save(w.snapshot(b))
        w.asked.clear()
        WidgetRepo.request(w.app)
        assertTrue(w.waitUntil(2_000) { w.shownTitle() == b.title })
        w.settle()
        assertTrue("asked the network: ${w.asked}", w.asked.all { it.endsWith("(cached)") })
    }

    /** The service's state is on disk before the redraw is asked for (a restart shows it). */
    @Test fun theWriteIsDoneBeforeTheDraw() {
        WidgetRepo.pusher = { _, m ->
            draws += m
            assertEquals(titleOf(m), WidgetRepo.store(w.app).load()?.song?.title)
        }
        w.serviceWrites(w.snapshot(a))
        w.serviceWrites(w.snapshot(b))
        assertTrue(w.waitUntil(2_000) { w.shownTitle() == b.title })
    }

    // ---------------------------------------------------------------------------- Glance faces

    /** The rendered widget has the new song's title, artist and cover in all three sizes. */
    @Test fun everySizeDrawsTheNewSong() {
        w.onPhone += "al2"
        w.serviceWrites(w.snapshot(b, next = FakeServer.album("al2").song[2]))
        assertTrue(w.waitUntil(2_000) { w.shownTitle() == b.title && w.shown()?.cover != null })
        val m = w.shown()!!
        assertEquals(w.colours["al2"], coverColour(m))
        for (size in listOf(DpSize(150.dp, 150.dp), DpSize(320.dp, 80.dp), DpSize(320.dp, 190.dp))) {
            runGlanceAppWidgetUnitTest {
                setAppWidgetSize(size)
                setContext(RuntimeEnvironment.getApplication())
                provideComposable { WidgetContent(m) }
                onNode(hasText(b.title)).assertExists()
                if (size.width > 200.dp) onNode(hasText(b.artist!!)).assertExists()   // Wide and Large; Small has no artist line
                onNode(hasContentDescriptionEqualTo("Cover")).assertExists()
            }
        }
    }
}

/**
 * One test per way the current song changes: the widget follows the player whatever the cause. The
 * fake player is wired to the service's listener (WidgetUpdater → the service's write).
 */
@UnstableApi
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [35])
class V165WidgetSourcesTest(private val source: String) {
    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun sources() = listOf(
            "in-app start", "widget next", "widget previous", "notification next", "bluetooth next", "android auto play",
            "song ends", "shuffle library refill", "similar music refill", "start radio", "queue edit removes the current song",
            "continue from another device", "resume shortcut", "same song again further on", "up next changes",
        ).map { arrayOf<Any>(it) }
    }

    private val w = WidgetWorld
    private val songs = FakeServer.album("al1").song
    private val other = FakeServer.album("al2").song

    private class FakePlayer(items: List<Song>) : SimpleBasePlayer(Looper.getMainLooper()) {
        var st: State = State.Builder()
            .setAvailableCommands(Player.Commands.Builder().addAllCommands().build())
            .setPlaylist(list(items)).setCurrentMediaItemIndex(1)
            .setPlaybackState(Player.STATE_READY)
            .setPlayWhenReady(true, Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST)
            .build()

        override fun getState(): State = st
        fun set(f: State.Builder.() -> Unit) {
            st = st.buildUpon().apply(f).build()
            invalidateState()
            shadowOf(Looper.getMainLooper()).idle()
        }
        override fun handleSetPlayWhenReady(playWhenReady: Boolean): ListenableFuture<*> = Futures.immediateVoidFuture()

        companion object {
            // The uid makes each queue entry distinct (the same song can be in a queue twice).
            fun list(items: List<Song>, tag: String = "q") = items.mapIndexed { i, s ->
                MediaItemData.Builder("$tag-$i-${s.id}")
                    .setMediaItem(MediaItem.Builder().setMediaId(s.id).setMediaMetadata(MediaMetadata.Builder().setTitle(s.title).build()).build())
                    .setDurationUs(s.duration * 1_000_000L).build()
            }
        }
    }

    @Before fun setUp() {
        WidgetRepo.resetForTests()
        // What is drawn is checked on the model; drawing it with Glance is V165WidgetTest's.
        WidgetRepo.pusher = { _, _ -> }
        w.setUp()
    }

    @After fun tearDown() = WidgetRepo.resetForTests()

    @Test fun theWidgetFollowsThePlayer() {
        var queue: List<Song> = songs
        val player = FakePlayer(queue)
        // The service: on each change, the snapshot of the player, as PlaybackService.widgetChanged makes it.
        val byId = (songs + other + FakeServer.album("al3").song).associateBy { it.id }
        val snapOf = { p: Player ->
            val cur = p.currentMediaItem?.let { byId[it.mediaId] }
            val nextIdx = p.nextMediaItemIndex
            val next = if (nextIdx >= 0) byId[p.getMediaItemAt(nextIdx).mediaId] else null
            WidgetSnapshot(w.key, cur, next, p.playWhenReady, positionMs = 0, durationMs = 1)
        }
        val updater = WidgetUpdater(player) { p -> w.serviceWrites(snapOf(p)) }
        player.addListener(updater)
        w.serviceWrites(snapOf(player))
        assertTrue("first draw; " + w.diagnose(), w.waitUntil(5_000) { w.shownTitle() == songs[1].title })

        fun replace(items: List<Song>, index: Int, tag: String) {
            queue = items
            player.set { setPlaylist(FakePlayer.list(items, tag)).setCurrentMediaItemIndex(index).setContentPositionMs(0) }
        }
        val before = updater.updates
        var wantNext: String? = null
        when (source) {
            "in-app start", "android auto play", "start radio", "continue from another device", "resume shortcut" ->
                replace(other, 2, source)
            "widget next", "notification next", "bluetooth next" -> player.set { setCurrentMediaItemIndex(2).setContentPositionMs(0) }
            "widget previous" -> player.set { setCurrentMediaItemIndex(0).setContentPositionMs(0) }
            "song ends" -> player.set { setCurrentMediaItemIndex(2).setContentPositionMs(0) }
            "shuffle library refill", "similar music refill" -> {
                // The last song ends while songs are appended after it.
                replace(songs + other, songs.size, "q")
            }
            "queue edit removes the current song" -> replace(songs.filterIndexed { i, _ -> i != 1 }, 1, "q2")
            "same song again further on" -> {
                val twice = listOf(songs[0], songs[1], songs[2], songs[1])
                replace(twice, 1, "t")
                assertTrue(w.waitUntil(2_000) { w.shownTitle() == songs[1].title })
                player.set { setCurrentMediaItemIndex(3).setContentPositionMs(0) }
            }
            "up next changes" -> {
                // Large's "Up next": a song added right after the current one.
                val edited = listOf(songs[0], songs[1], other[4], songs[2])
                replace(edited, 1, "q")
                wantNext = other[4].title
            }
            else -> fail(source)
        }
        val want = player.currentMediaItem!!.mediaId.let { id -> byId[id]!!.title }
        assertTrue("$source: no update (${updater.updates} vs $before)", updater.updates > before)
        assertTrue("$source: the widget shows ${w.shownTitle()}, the player plays $want", w.waitUntil(2_000) { w.shownTitle() == want })
        if (wantNext != null) {
            assertTrue(w.waitUntil(2_000) { (w.shown()?.view as? WidgetView.Song)?.next?.title == wantNext })
        }
    }
}
