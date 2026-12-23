package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.CoversAhead
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** 1.8.0 (E2): the albums' covers are on the phone before the grid shows them. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180CoversAheadTest : V180CoverApp() {
    /** The app's own clock goes on too: covers wait 3 s after the library. */
    private fun later(ms: Long) = repeat((ms / 100).toInt()) { ShadowLooper.idleMainLooper(100, TimeUnit.MILLISECONDS); Thread.sleep(4) }

    private fun library(albums: Int) { nd.songs = V180Server.big(albums * 10) }

    @Test fun everyAlbumsCoverIsLoadedOnceTwoAtATime() {
        library(30)
        val now = AtomicInteger(); val most = AtomicInteger()
        val good = nd.pictures!!
        nd.pictures = { id, size -> most.accumulateAndGet(now.incrementAndGet(), ::maxOf); Thread.sleep(15); now.decrementAndGet(); good(id, size) }
        app.onScreen.value = true
        unmetered(true)
        val lib = signIn()
        await("every album's cover") { covers().size >= 30 }
        settle()
        assertEquals("once, as the grid shows it", run { lib.albumList("alphabeticalByName", 500) }.map { "id=${it.coverArt} size=300" }.toSet(), covers().toSet())
        assertEquals(30, covers().size)
        assertEquals("two at a time", 2, most.get())
        assertEquals("no picture in memory", 0L, loader.memoryCache!!.size)
        // Shown now, they don't need the server.
        nd.down = true
        assertEquals(300, load(run { lib.albumList("alphabeticalByName", 1) }.single().coverArt!!, 300)?.width)
        nd.down = false
        // One the cache dropped is loaded when it is shown, not ahead again; also after a new start and another full read.
        loader.diskCache!!.clear()
        app.onScreen.value = false; settle(); app.onScreen.value = true
        lib.reload()
        later(6_000)
        val again = CoversAhead(app.cacheDir.resolve("covers-ahead")) { throw AssertionError("asked again for $it") }
        run { again.run(url, lib.albumList("alphabeticalByName", 500).map { it.coverArt!! }) }
        assertEquals(30, covers().size)
        // A new album: only its cover.
        nd.songs = nd.songs + V180Server.song("new", "New", "Brand New", "Someone")
        nd.lastScan = "2026-12-24T08:00:00Z"
        lib.reload()
        await("the new album's cover") { covers().size > 30 }
        settle()
        assertEquals("id=al-al-brand new size=300", covers().drop(30).single())
    }

    @Test fun coversAheadStopWhenNobodyLooksOrTheNetworkCosts() {
        library(60)
        val good = nd.pictures!!
        nd.pictures = { id, size -> Thread.sleep(20); good(id, size) }
        unmetered(true)
        signIn()
        later(6_000)
        assertEquals("not on screen", 0, covers().size)
        fun stopsAt(stop: () -> Unit) {
            val from = covers().size
            await("more covers") { covers().size >= from + 6 }
            stop()
            settle()
            val then = covers().size
            assertTrue("stopped on the way: $then", then < 60)
            later(6_000)
            assertEquals("and stays so", then, covers().size)
        }
        app.onScreen.value = true
        stopsAt { app.onScreen.value = false }
        app.onScreen.value = true
        stopsAt { unmetered(false) }
        unmetered(true)
        await("the rest") { covers().toSet().size == 60 }
    }

    @Test fun noCoversAheadForABigLibrary() {
        library(1_001)
        app.onScreen.value = true
        unmetered(true)
        signIn()
        later(8_000)
        assertEquals(0, covers().size)
    }
}
