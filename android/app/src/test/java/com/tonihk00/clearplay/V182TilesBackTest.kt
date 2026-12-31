package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Color
import androidx.activity.BackEventCompat
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.media3.exoplayer.offline.Download
import coil3.SingletonImageLoader
import com.tonihk00.clearplay.data.AlbumSort
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.DownloadState
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.live.LiveCoverRules
import com.tonihk00.clearplay.live.LiveCovers
import com.tonihk00.clearplay.ui.shell.uncovered
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/**
 * 1.8.2: going back to a grid of albums makes its tiles over three frames, under the page that still hides them. Everything
 * stands where it stood, and no picture has an empty place in it.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V182TilesBackTest : V180App(V180Server(List(60) { i ->
    V180Server.song("s$i", "Song $i", name(i), "Artist ${i / 12}", year = 1990 + i % 8)
})) {
    private companion object {
        /** Long ones, and some in a script whose letters are higher: their rows are higher than the others. */
        fun name(i: Int) = "Album %02d".format(i) + when (i % 6) { 1 -> " with a very long title that does not fit"; 4 -> " 夜の街角 ภาษาไทย"; else -> "" }
    }

    private val names by lazy { nd.albums.mapTo(HashSet()) { it.name } }

    @OptIn(coil3.annotation.DelicateCoilApi::class)
    @Before fun covers() {
        SingletonImageLoader.setUnsafe(app.newImageLoader(app))
        SingletonImageLoader.get(app).diskCache!!.clear()
        nd.pictures = { _, size -> java.io.ByteArrayOutputStream().also { Bitmap.createBitmap(size ?: 700, size ?: 700, Bitmap.Config.ARGB_8888).apply { eraseColor(Color.GREEN) }.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray() }
    }

    private fun open() { signIn(); show(); run { app.appLibrary!!.sync.join() }; settle() }

    /** The albums' names on screen, and where they are. */
    private fun tiles(): Map<String, Rect> = rule.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Text), useUnmergedTree = true).fetchSemanticsNodes(atLeastOneRootRequired = false)
        .mapNotNull { n -> n.config[SemanticsProperties.Text].firstOrNull()?.text?.takeIf { it in names }?.let { it to n.boundsInRoot } }.filter { it.second.height > 0 }.toMap()

    private fun arrow() = rule.onAllNodesWithContentDescription("Back").fetchSemanticsNodes(atLeastOneRootRequired = false).map { it.boundsInRoot }
    private fun picture() = rule.onRoot().captureToImage().asAndroidBitmap()
    private fun frame(ms: Long = 0) { ShadowLooper.idleMainLooper(); Thread.sleep(2); tellCompose(); if (ms > 0) rule.mainClock.advanceTimeBy(ms) else rule.mainClock.advanceTimeByFrame() }

    /** Where two pictures are not the same; null: nowhere. (A page that slides has the rim of its cover drawn anew: a few hundred points.) */
    private fun differs(a: Bitmap, b: Bitmap): android.graphics.Rect? {
        val at = android.graphics.Rect(Int.MAX_VALUE, Int.MAX_VALUE, -1, -1)
        var n = 0
        for (y in 0 until a.height) for (x in 0 until a.width) if (a.getPixel(x, y) != b.getPixel(x, y)) { n++; at.left = minOf(at.left, x); at.top = minOf(at.top, y); at.right = maxOf(at.right, x); at.bottom = maxOf(at.bottom, y) }
        return at.takeIf { n > 1_000 }
    }

    /** By [px]: to a place that is in the middle of a tile. */
    private fun scroll(px: Float) { rule.runOnUiThread { rule.onAllNodes(scrolling).onLast().fetchSemanticsNode().config[SemanticsActions.ScrollBy].action!!(0f, px) }; settle() }

    /** The tile in the middle of the screen, on the left or on the right. */
    private fun middle(right: Boolean = false): String { val h = picture().height; val w = picture().width; return tiles().filter { (it.value.left > w / 2) == right }.minByOrNull { kotlin.math.abs(it.value.top - h / 2) }!!.key }

    /**
     * Goes back with [go] and looks at every frame: the tiles that are there stand where they stood, and a missing one is
     * hidden: the picture is still the page's, or the page still lies over that tile. Says how many tiles the first frame of
     * the grid had besides [album]'s (whose name is on its page too), and in which frame all were there.
     */
    private fun back(what: String, album: String, before: Map<String, Rect>, there: () -> Boolean, slides: Boolean = false, first: Long = 0, go: () -> Unit): Pair<Int, Int> {
        // (The colour of the Play button comes when its cover was looked at.)
        var page = picture()
        await("$what: the page is at rest") { settle(400); picture().let { now -> page.sameAs(now).also { page = now } } }
        val at = arrow().first(); val w = page.width
        go()
        var from = 0; var made = 0; var whole = 0; var n = 0; var still = 0
        while (still < 8) {
            frame(if (n == 1) first else 0)
            assertTrue("$what ends", n++ < 400)
            if (!there()) continue
            val now = tiles().filterKeys { it in before && it != album }
            if (from == 0) { from = n; made = now.size }
            now.forEach { (k, r) -> assertEquals("$what: the height of $k in frame $n", before[k]!!.top, r.top, 1.1f) }
            val gone = if (slides) (arrow().maxOfOrNull { it.left } ?: (at.left + w)) - at.left else 0f
            val missing = before.keys - now.keys - album
            if (missing.isEmpty()) { if (whole == 0) whole = n } else {
                assertEquals("$what: they stay once they are there, frame $n", 0, whole)
                if (gone == 0f) assertEquals("$what: $missing would be seen in frame $n", null, differs(page, picture()))
                else missing.forEach { k -> val x = before[k]!!.left - (w - gone) / 4; assertTrue("$what: $k at $x would be seen in frame $n, the page is at $gone", x > gone) }
            }
            still = if (whole > 0 && tiles() == before) still + 1 else 0
        }
        assertEquals("$what: every tile in its place", before, tiles())
        return made to whole - from + 1
    }

    private fun library() = com.tonihk00.clearplay.ui.library.LibraryTabs.count(::sees) >= 2

    /** Opens the tile in the middle and goes back with the arrow. */
    private fun thereAndBack(what: String, there: () -> Boolean, right: Boolean = false, slides: Boolean = false, first: Long = 0) {
        val before = tiles()
        assertTrue("$what has tiles: ${before.keys}", before.size >= 2)
        val album = middle(right)
        tap(album); assertTrue(what, arrow().isNotEmpty())
        val (made, frames) = back(what, album, before, there, slides, first) { tapIcon("Back", now = true) }
        println("BACK $what: $made of ${before.size - 1} other tiles in the first frame, all in frame $frames")
        if (first == 0L) {
            assertEquals("$what: only the tile the cover goes to in the first frame", 0, made)
            assertTrue("$what: all of them in the third", frames in 2..3)
        }
    }

    @Test fun theMiddleOfTheGridComesBackAsItWas() {
        open()
        thereAndBack("the top", ::library)
        for ((i, px) in listOf(731f, 95f, 1_403f).withIndex()) { scroll(px); thereAndBack("scrolled, $i", ::library, right = i % 2 == 0) }
    }

    @Test fun withLargeLetters() {
        RuntimeEnvironment.setFontScale(1.5f)
        try { open(); scroll(1_000f); thereAndBack("large letters", ::library) } finally { RuntimeEnvironment.setFontScale(1f) }
    }

    @Test fun inLiquidGlass() {
        run { app.settings.update { it.copy(theme = AppTheme.LiquidGlass) } }
        open(); scroll(1_000f); thereAndBack("Liquid Glass", ::library)
    }

    @Test fun lateFramesShowNothingEmptyEither() {
        open(); scroll(1_000f)
        for (ms in listOf(32L, 60L, 120L, 260L)) thereAndBack("a frame that took $ms ms", ::library, first = ms)
    }

    /** Every album has a live cover: no cover travels, the page slides off. */
    private fun liveCovers() {
        val live = LiveCovers(app, fetch = { 404 to "" }, watch = false, isMetered = { true })
        app.javaClass.getDeclaredField("live").apply { isAccessible = true }.set(app, live)
        @Suppress("UNCHECKED_CAST") val answers = LiveCovers::class.java.getDeclaredField("answers").apply { isAccessible = true }.get(live) as HashMap<String, String?>
        run { app.appLibrary!!.albumList("alphabeticalByName", 100) }.forEach { answers[LiveCoverRules.forAlbum(it)!!.key] = "https://example.org/a.m3u8" }
    }

    @Test fun underAPageThatSlidesOff() {
        open(); liveCovers(); scroll(1_000f)
        thereAndBack("a slide", ::library, slides = true)
        thereAndBack("a slide, from the right", ::library, right = true, slides = true)
        for (ms in listOf(32L, 60L, 120L)) thereAndBack("a slide whose frame took $ms ms", ::library, slides = true, first = ms)
    }

    private fun event(p: Float) = BackEventCompat(10f + 300f * p, 900f, p, BackEventCompat.EDGE_LEFT)

    @Test fun underAFinger() {
        open()
        for (slides in listOf(false, true)) {
            if (slides) liveCovers()
            scroll(500f)
            val what = if (slides) "a slide under a finger" else "a finger"
            val before = tiles()
            val album = middle()
            tap(album)
            val back = rule.activity.onBackPressedDispatcher
            // Called off: the page is still there, and so is everything the next time.
            rule.runOnUiThread { back.dispatchOnBackStarted(event(0f)) }; repeat(2) { frame() }
            rule.runOnUiThread { back.dispatchOnBackProgressed(event(0.1f)) }; frame()
            rule.runOnUiThread { back.dispatchOnBackCancelled() }; settle()
            assertTrue(arrow().isNotEmpty() && !library())
            // The first step of a finger, held a while: everything is made under the page. Then on, and let go.
            var step = 0
            val (made, frames) = back(what, album, before, { step++; if (step in 8..16) rule.runOnUiThread { back.dispatchOnBackProgressed(event(0.02f * (step - 6))) }; if (step == 20) rule.runOnUiThread { back.onBackPressed() }; library() }, slides) {
                rule.runOnUiThread { back.dispatchOnBackStarted(event(0f)) }
                rule.runOnUiThread { back.dispatchOnBackProgressed(event(0.02f)) }
            }
            println("BACK $what: $made of ${before.size - 1} other tiles in the first frame, all in frame $frames")
            assertTrue("$what: $made, $frames", made <= before.size / 2 && frames <= 3)
        }
    }

    @Test fun afterAPullEverythingIsThereAtOnce() {
        open(); liveCovers(); scroll(1_000f)
        val before = tiles()
        tap(middle())
        // As far as the page is down, the grid shows in its first frame.
        rule.onRoot().performTouchInput { down(Offset(centerX, height * 0.25f)) }; frame()
        repeat(12) { rule.onRoot().performTouchInput { moveBy(Offset(0f, 60f)) }; frame() }
        repeat(3) { frame() }
        rule.onRoot().performTouchInput { advanceEventTime(400); up() }
        repeat(60) { if (!library()) frame() }
        assertTrue(library())
        assertEquals("all of them in the first frame", before.keys, tiles().keys)
        settle(); assertEquals(before, tiles())
    }

    @Test fun anAlbumThatIsGoneMeanwhile() {
        open(); scroll(1_000f)
        val before = tiles()
        tap(middle())
        val gone = before.keys.first { it != middleOf(before) }
        val stamp = app.appLibrary!!.stamp("album")
        nd.songs = nd.songs.filter { it.album != gone }; nd.lastScan = "2026-12-25T00:00:00Z"
        app.appLibrary!!.reload()
        await("the albums changed") { app.appLibrary!!.stamp("album") != stamp }
        tapIcon("Back")
        assertFalse(gone in tiles())
        assertTrue("no hole where it was: ${tiles().size} of ${before.size}", tiles().size >= before.size - 1)
        thereAndBack("afterwards", ::library)
    }
    private fun middleOf(t: Map<String, Rect>) = t.keys.elementAt(t.size / 2)

    @Test fun everyGridOfAlbums() {
        open()
        val songs = nd.songs.take(30)
        downloads(songs.associate { it.id to DownloadState(Download.STATE_COMPLETED, 100f) }, songs)
        libraryTab("Downloads"); scroll(600f); thereAndBack("Downloads", ::library)
        libraryTab("Artists"); tap("Artist 2")
        thereAndBack("an artist", { sees("Artist 2") && sees("ALBUMS") || sees("Artist 2") && sees("Albums") && tiles().isNotEmpty() })
        scroll(500f)
        // (Its header is off the screen: the page is there with its tile, while the album still has its name too.)
        val opened = middle()
        fun named() = rule.onAllNodesWithText(opened, useUnmergedTree = true).fetchSemanticsNodes(atLeastOneRootRequired = false).size
        var onPage = 0
        thereAndBack("an artist, scrolled", { if (onPage == 0) { onPage = named(); false } else named() > onPage || arrow().size == 1 && !sees("Shuffle") })
        tapIcon("Back")
        // Old listens, so that Rediscover has something.
        libraryTab("Albums")
        songs.forEachIndexed { i, s -> run { repeat(2) { n -> app.appLibrary!!.listened(s.id, System.currentTimeMillis() - 86_400_000L * (90 - n) + i) } } }; settle()
        tapIcon("Sort albums"); await("the orders") { sees(AlbumSort.Year.label) }; settle()
        if (sees("Rediscover")) {
            tap("Rediscover"); await("the page") { sees("Rediscover") && !sees(AlbumSort.Year.label) }; settle()
            thereAndBack("Rediscover", { sees("Rediscover") })
            tapIcon("Back")
        } else throw AssertionError("no Rediscover")
        goTo("Stats"); await("the statistics") { rule.onAllNodes(scrolling).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty() }
        repeat(12) { if (!sees("1990s")) scroll(600f) }
        tap("1990s"); await("the decade") { tiles().size >= 4 }; settle()
        thereAndBack("a decade", { sees("Decade") || sees("DECADE") })
    }

    @Test fun whatAPageUncovers() {
        assertEquals(0, uncovered(0f, false)); assertEquals(0, uncovered(0f, true))
        assertEquals("a fading page shows all of it", 2, uncovered(0.001f, true))
        assertEquals("the left half first", 1, uncovered(0.001f, false))
        // The right half begins in the middle and comes a quarter of the way with the page: they meet at a third.
        assertEquals(1, uncovered(0.33f, false)); assertEquals(2, uncovered(0.34f, false)); assertEquals(2, uncovered(1f, false))
    }
}
