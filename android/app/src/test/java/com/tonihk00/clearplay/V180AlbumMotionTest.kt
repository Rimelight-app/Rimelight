package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import androidx.activity.BackEventCompat
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.media3.exoplayer.offline.Download
import coil3.SingletonImageLoader
import com.tonihk00.clearplay.data.DownloadState
import com.tonihk00.clearplay.live.LiveCoverRules
import com.tonihk00.clearplay.live.LiveCovers
import com.tonihk00.clearplay.ui.shell.AlbumTrial
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import kotlin.math.abs

/** 1.8.0 (E3, the trial): motion 2 takes the album's cover from its tile to the page and back; motion 1 is the slide. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V180AlbumMotionTest : V180App() {
    private val colors = mapOf("neon tides" to Color.RED, "paper moons" to Color.GREEN, "field notes" to Color.BLUE)
    private val PAPER = Color.GREEN

    @OptIn(coil3.annotation.DelicateCoilApi::class)
    @Before fun covers() {
        SingletonImageLoader.setUnsafe(app.newImageLoader(app))
        SingletonImageLoader.get(app).diskCache!!.clear()
        nd.pictures = { id, size ->
            val c = colors.entries.firstOrNull { id == "al-al-${it.key}" }?.value ?: Color.GRAY
            java.io.ByteArrayOutputStream().also { Bitmap.createBitmap(size ?: 700, size ?: 700, Bitmap.Config.ARGB_8888).apply { eraseColor(c) }.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        }
    }

    private fun motion(n: Int) { if (AlbumTrial.motion(app) != n) AlbumTrial.switch(app); assertEquals(n, AlbumTrial.motion(app)) }

    private fun open() { signIn(); show(); await("the covers") { cover(PAPER) != null } ; settle() }

    /** Where the cover of this colour is on screen. */
    private fun cover(color: Int): Rect? {
        val b = rule.onRoot().captureToImage().asAndroidBitmap()
        val at = Rect(Int.MAX_VALUE, Int.MAX_VALUE, -1, -1)
        for (y in 0 until b.height step 3) for (x in 0 until b.width step 3) {
            val c = b.getPixel(x, y)
            if (abs(Color.red(c) - Color.red(color)) < 40 && abs(Color.green(c) - Color.green(color)) < 40 && abs(Color.blue(c) - Color.blue(color)) < 40) {
                at.left = minOf(at.left, x); at.top = minOf(at.top, y); at.right = maxOf(at.right, x); at.bottom = maxOf(at.bottom, y)
            }
        }
        return at.takeIf { it.right >= 0 }
    }

    private fun arrow() = rule.onAllNodesWithContentDescription("Back").fetchSemanticsNodes(atLeastOneRootRequired = false).firstOrNull()?.boundsInRoot
    private fun backAt(): Float? = arrow()?.left

    private fun frame() { ShadowLooper.idleMainLooper(); Thread.sleep(2); rule.mainClock.advanceTimeByFrame() }

    /** Frame by frame while [go]es on: where the cover is, and where the page's Back button is (null: no page). */
    private fun film(go: () -> Unit, until: () -> Boolean): List<Pair<Rect?, Float?>> {
        go()
        val out = ArrayList<Pair<Rect?, Float?>>()
        var still = 0
        while (still < 6) {
            frame()
            val now = cover(PAPER) to backAt()
            still = if (until() && out.lastOrNull() == now) still + 1 else 0
            out += now
            assertTrue("it ends", out.size < 400)
        }
        return out
    }

    /** From [a] to [b] without a jump, a turn or a frame without the cover. */
    private fun assertTravels(film: List<Rect?>, a: Rect, b: Rect) {
        film.forEachIndexed { i, r -> assertNotNull("frame $i of ${film.size} has the cover", r) }
        val widths = film.map { it!!.width() }
        assertTrue("starts at $a: ${film.first()}", abs(widths.first() - a.width()) < abs(b.width() - a.width()) / 2 + 6)
        assertTrue("ends at $b: ${film.last()}", abs(widths.last() - b.width()) <= 6 && abs(film.last()!!.top - b.top) <= 6 && abs(film.last()!!.left - b.left) <= 6)
        val way = film.map { it!!.exactCenterX() to it.exactCenterY() }
        val between = way.count { (x, y) -> abs(x - a.exactCenterX()) + abs(y - a.exactCenterY()) > 9 && abs(x - b.exactCenterX()) + abs(y - b.exactCenterY()) > 9 }
        assertTrue("seen on the way: $between frames, $film", between >= 3)
        val far = abs(b.exactCenterY() - a.exactCenterY()) + abs(b.exactCenterX() - a.exactCenterX())
        way.zipWithNext().forEach { (p, q) -> assertTrue("no jump: $p to $q", abs(p.first - q.first) + abs(p.second - q.second) < far * 0.45f + 9) }
        val grows = b.width() > a.width()
        widths.zipWithNext().forEach { (p, q) -> assertTrue("one way only: $p to $q", if (grows) q >= p - 6 else q <= p + 6) }
    }

    @Test fun motion2IsTheDefaultInTestBuilds() = assertEquals(2, AlbumTrial.motion(app))

    @Test fun motion1Slides() {
        motion(1); open()
        val film = film({ tap("Paper Moons", now = true) }) { seesIcon("Back") }
        val back = film.mapNotNull { it.second }
        assertTrue("comes in from the right: $back", back.first() > 200f && back.last() < 60f)
    }

    @Test fun motion2TakesTheCoverThereAndBack() {
        motion(2); open()
        val tile = cover(PAPER)!!
        val there = film({ tap("Paper Moons", now = true) }) { seesIcon("Back") }
        val page = there.last().first!!
        assertTrue("the page's cover is bigger: $tile $page", page.width() > tile.width() * 1.2)
        assertEquals("the rest of the page doesn't move", 1, there.mapNotNull { it.second }.distinct().size)
        assertTravels(there.dropWhile { it.second == null }.map { it.first }, tile, page)
        val again = film({ tapIcon("Back", now = true) }) { !seesIcon("Back") }
        assertTravels(again.map { it.first }, page, tile)
        assertEquals("the tile is back in its place", tile, cover(PAPER))
    }

    private fun event(p: Float) = BackEventCompat(10f + 300f * p, 900f, p, BackEventCompat.EDGE_LEFT)

    @Test fun motion2FollowsTheFinger() {
        motion(2); open()
        val tile = cover(PAPER)!!
        tap("Paper Moons")
        val page = cover(PAPER)!!
        val at = backAt()
        val back = rule.activity.onBackPressedDispatcher
        fun swipe(): List<Rect> {
            rule.runOnUiThread { back.dispatchOnBackStarted(event(0f)) }; frame(); frame()
            return (1..6).map { i ->
                rule.runOnUiThread { back.dispatchOnBackProgressed(event(i * 0.1f)) }; frame(); frame()
                assertEquals("the rest of the page stays where it is", at, backAt())
                cover(PAPER)!!.also { assertTrue("whole: $it", abs(it.width() - it.height()) <= 6) }
            }
        }
        val drag = swipe()
        assertTrue("smaller with every step of the finger: $drag", drag.zipWithNext().all { (a, b) -> b.width() < a.width() })
        assertTrue("on its way: ${drag.last()}", drag.last().width() in tile.width() + 6 until page.width() - 6)
        // Let go: back to the page.
        rule.runOnUiThread { back.dispatchOnBackCancelled() }
        settle()
        assertTrue(seesIcon("Back"))
        assertEquals(page, cover(PAPER))
        // And once more, all the way.
        swipe()
        val end = film({ back.let { rule.runOnUiThread { it.onBackPressed() } } }) { !seesIcon("Back") }
        assertTrue("shrinks to its tile: ${end.map { it.first }}", end.map { it.first!!.width() }.zipWithNext().all { (a, b) -> b <= a + 6 })
        assertEquals(tile, cover(PAPER))
        // Nothing is stuck.
        tap("Paper Moons"); assertTrue(seesIcon("Back"))
        tapIcon("Back"); assertFalse(seesIcon("Back"))
    }

    // ---- the cover and the page's fade are one movement (test 1b) ----

    /** How far the cover is from [a] to [b], and how much of the page shows where only the grid's red tile and the page are. */
    private fun course(go: () -> Unit, a: Rect, b: Rect, gone: Int, there: Int, until: () -> Boolean): List<Pair<Float, Float>> {
        val x = red.right - 8; val y = red.top + red.height() / 4
        fun at() = Color.red(rule.onRoot().captureToImage().asAndroidBitmap().getPixel(x, y))
        go()
        val out = ArrayList<Pair<Float, Float>>()
        while (out.size < 5 || out.takeLast(5).distinct().size > 1 || !until()) {
            frame()
            out += (cover(PAPER)!!.width() - a.width()) / (b.width() - a.width()).toFloat() to (at() - gone) / (there - gone).toFloat()
            assertTrue("it ends: $out", out.size < 400)
        }
        return out
    }
    private val red by lazy { cover(Color.RED)!! }

    /** [course]: together all the way, and once under way neither standing still nor in leaps. */
    private fun assertOne(what: String, course: List<Pair<Float, Float>>) {
        course.forEachIndexed { i, (c, f) -> assertTrue("$what: together in frame $i: $course", abs(c - f) < 0.08f) }
        val way = course.map { it.first }.dropWhile { it < 0.02f }.takeWhile { it < 0.9f }
        assertTrue("$what: seen on the way: $course", way.size >= 4)
        way.zipWithNext().forEach { (p, q) -> assertTrue("$what: goes on: $course", q > p) }
        (listOf(0f) + course.map { it.first }).zipWithNext().forEach { (p, q) -> assertTrue("$what: no leap: $course", q - p < 0.3f) }
    }

    @Test fun theCoverAndTheFadeAreOneMovement() {
        motion(2); open()
        val tile = cover(PAPER)!!
        fun at() = rule.onRoot().captureToImage().asAndroidBitmap().getPixel(red.right - 8, red.top + red.height() / 4).let(Color::red)
        val grid = at()
        tap("Paper Moons")
        val page = cover(PAPER)!!; val shown = at()
        assertTrue("the page hides the red tile: $grid $shown", grid - shown > 100)
        tapIcon("Back")
        assertOne("opening", course({ tap("Paper Moons", now = true) }, tile, page, grid, shown) { seesIcon("Back") })
        assertOne("the arrow", course({ tapIcon("Back", now = true) }, page, tile, shown, grid) { !seesIcon("Back") })
        tap("Paper Moons")
        val back = rule.activity.onBackPressedDispatcher
        rule.runOnUiThread { back.dispatchOnBackStarted(event(0f)) }; frame()
        // (A real finger's first step is small.)
        val drag = listOf(0f, 0.01f, 0.1f, 0.2f, 0.3f, 0.4f, 0.5f).flatMap { p -> rule.runOnUiThread { back.dispatchOnBackProgressed(event(p)) }; course({}, page, tile, shown, grid) { true } }
        drag.forEach { (c, f) -> assertTrue("under the finger: $drag", abs(c - f) < 0.08f) }
        assertEquals("half-way", 0.5f, drag.last().first, 0.05f)
        val rest = course({ rule.runOnUiThread { back.onBackPressed() } }, page, tile, shown, grid) { !seesIcon("Back") }
        assertOne("let go", rest.map { (c, f) -> (c - 0.5f) * 2 to (f - 0.5f) * 2 })
    }

    /** Liquid Glass measures the Library's tabs first and puts the grid under them; coming back, that came a frame late. */
    @Test fun inLiquidGlassItLeavesFromWhereItIs() {
        run { app.settings.update { it.copy(theme = com.tonihk00.clearplay.data.AppTheme.LiquidGlass) } }
        motion(2); open()
        val tile = cover(PAPER)!!
        tap("Paper Moons")
        val page = cover(PAPER)!!
        /** Its left and its top edge are equally far in every frame: neither gets ahead of the other. */
        fun straight(what: String, film: List<Rect>) = film.forEach { r ->
            val x = (r.left - page.left) / (tile.left - page.left).toFloat(); val y = (r.top - page.top) / (tile.top - page.top).toFloat()
            assertEquals("$what: straight from $page to $tile: $r in $film", x, y, 0.05f)
        }
        val arrow = film({ tapIcon("Back", now = true) }) { !seesIcon("Back") }.map { it.first!! }
        straight("the arrow", arrow)
        assertTravels(arrow, page, tile)
        assertEquals(tile, cover(PAPER))
        tap("Paper Moons")
        val back = rule.activity.onBackPressedDispatcher
        rule.runOnUiThread { back.dispatchOnBackStarted(event(0f)) }
        val swipe = (0..8).flatMap { i -> rule.runOnUiThread { back.dispatchOnBackProgressed(event(i * 0.02f)) }; List(2) { frame(); cover(PAPER)!! } }
        straight("under the finger", swipe)
        straight("let go", film({ rule.runOnUiThread { back.onBackPressed() } }) { !seesIcon("Back") }.map { it.first!! })
        assertEquals(tile, cover(PAPER))
    }

    private fun slides(what: String, go: () -> Unit) {
        val back = film(go) { seesIcon("Back") }.mapNotNull { it.second }
        assertTrue("$what: slides in: $back", back.first() > 200f)
    }

    @Test fun motion2OnlyFromATileInAGrid() {
        motion(2); open()
        goTo("Search")
        // Search shows albums in a row, not in a grid.
        rule.onNode(hasSetTextAction()).performTextInput("paper")
        await("the album is found") { sees("Paper Moons") }
        settle()
        slides("from search") { tap("Paper Moons", now = true) }
        tapIcon("Back")
        goTo("Library")
        // From a song's menu, on the same page and after the same tile.
        tap("Paper Moons"); tapIcon("Back")
        libraryTab("Songs")
        rule.onAllNodesWithContentDescription("More").fetchSemanticsNodes().isNotEmpty().let(::assertTrue)
        scrollTo(3)
        tapIcon("More")
        slides("not from the tile") { tap("Go to album", now = true) }
        tapIcon("Back")
        libraryTab("Albums")
        // The albums changed while the page was open: nobody knows where the tile is now.
        tap("Paper Moons")
        val travel = film({ rule.runOnUiThread { reloadWith(nd.songs + V180Server.song("n", "New", "Another", "Someone")) }; tapIcon("Back", now = true) }) { !seesIcon("Back") }
        assertTrue("slides out: ${travel.map { it.second }}", travel.mapNotNull { it.second }.last() > 100f)
    }

    private fun reloadWith(songs: List<com.tonihk00.clearplay.data.api.Song>) {
        nd.songs = songs
        nd.lastScan = "2026-12-25T00:00:00Z"
        val before = app.appLibrary!!.stamp("album")
        app.appLibrary!!.reload()
        await("the albums changed") { app.appLibrary!!.stamp("album") != before }
    }

    @Test fun motion2NotForGreyAlbums() {
        motion(2)
        signIn(); show()
        connection(false)
        downloads(mapOf("s1" to DownloadState(Download.STATE_COMPLETED, 100f)), nd.songs.take(1))
        settle()
        slides("grey") { tap("Paper Moons", now = true) }
    }

    @Test fun motion2NotForLiveCovers() {
        motion(2)
        // Known streams; on a metered network, so that no player starts.
        val live = LiveCovers(app, fetch = { 404 to "" }, watch = false, isMetered = { true })
        app.javaClass.getDeclaredField("live").apply { isAccessible = true }.set(app, live)
        open()
        val album = run { app.appLibrary!!.albumList("alphabeticalByName", 10) }.first { it.name == "Paper Moons" }
        fun known(stream: String?) = LiveCovers::class.java.getDeclaredField("answers").apply { isAccessible = true }.get(live).let {
            @Suppress("UNCHECKED_CAST") val answers = it as HashMap<String, String?>
            answers[LiveCoverRules.forAlbum(album)!!.key] = stream
        }
        known("https://example.org/a.m3u8")
        slides("a live cover") { tap("Paper Moons", now = true) }
        tapIcon("Back")
        // Found while the page was open: the tile moves now, so the page slides out.
        known(null)
        assertEquals(1, film({ tap("Paper Moons", now = true) }) { seesIcon("Back") }.mapNotNull { it.second }.distinct().size)
        known("https://example.org/a.m3u8")
        assertTrue(film({ tapIcon("Back", now = true) }) { !seesIcon("Back") }.mapNotNull { it.second }.last() > 100f)
    }

    @Test fun withRemoveAnimationsThePageIsThereAtOnce() {
        val resolver = app.contentResolver
        android.provider.Settings.Global.putFloat(resolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        try {
            motion(2); open()
            val tile = cover(PAPER)!!
            val film = film({ tap("Paper Moons", now = true) }) { seesIcon("Back") }
            val page = film.last().first!!
            assertEquals("the cover is here or there, never between: $film", setOf(tile, page), film.mapNotNull { it.first }.toSet())
        } finally {
            android.provider.Settings.Global.putFloat(resolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
        }
    }

    @Test fun fiveTapsOnTheVersionSwitchIt() {
        motion(1)
        signIn(); show()
        goTo("Settings")
        tap("About Rimelight")
        fun version() = rule.onNode(hasText("· build", substring = true), useUnmergedTree = true).fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.Text].single().text
        assertTrue("About names the old motion: ${version()}", version().endsWith("· motion 1"))
        fun tapVersion() { rule.onNode(hasText("· build", substring = true), useUnmergedTree = true).performTouchInput { click() }; settle(300) }
        repeat(4) { tapVersion() }
        assertEquals("four aren't enough", 1, AlbumTrial.motion(app))
        val before = rule.activity
        tapVersion(); settle()
        assertEquals(2, AlbumTrial.motion(app))
        assertEquals("Album motion 2", org.robolectric.shadows.ShadowToast.getTextOfLatestToast())
        assertTrue("built again", before != rule.activity)
        show() // (the app's own activity does this itself)
        goTo("Settings"); tap("About Rimelight")
        assertFalse("and nothing about the usual one: ${version()}", version().contains("motion"))
        assertFalse("not in the backup", com.tonihk00.clearplay.data.SettingsBackup.export(app.settings.state.value, null, "1.8.0", "2026-12-23").contains("motion", ignoreCase = true))
    }

    @Test fun theRealAppHasNoTrial() {
        val real = object : android.content.ContextWrapper(app) { override fun getPackageName() = "com.tonihk00.clearplay" }
        motion(2)
        assertFalse(AlbumTrial.offered(real))
        assertEquals(1, AlbumTrial.motion(real))
        assertEquals("", AlbumTrial.mark(real))
    }
}
