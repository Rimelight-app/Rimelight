package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.UiActions
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.player.FullPlayer
import com.tonihk00.clearplay.ui.player.LyricsState
import com.tonihk00.clearplay.ui.player.Panel
import com.tonihk00.clearplay.ui.player.PanelArt
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.io.FileOutputStream
import kotlin.math.abs

/** 1.8.2: a tap on the small header above the queue or the lyrics opens the big cover's page, and the cover, title and artist travel there. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
class V182PanelArtTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val songs = (0 until 20).map { Song("q$it", if (it == 0) "Company Pt. 3" else "Song $it", artist = "Don Toliver", album = "Love Sick", duration = 180, coverArt = if (it == 0) "now" else null) }
    private val now = mutableStateOf(songs[0])

    /** The cover in the picture: green, which nothing else is. Left, top, width. */
    private data class At(val left: Int, val top: Int, val width: Int)

    private fun show(panel: Panel, reduce: Boolean = false, images: Boolean = true) {
        val green = Bitmap.createBitmap(600, 600, Bitmap.Config.ARGB_8888).apply { eraseColor(android.graphics.Color.GREEN) }
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = reduce) {
                CompositionLocalProvider(LocalActions provides object : UiActions {}, LocalFakeCovers provides { SolidColor(Color.Green) }) {
                    Box(Modifier.fillMaxSize().testTag("box")) {
                        FullPlayer(
                            PlayerState(current = now.value, queue = songs, index = 0, isPlaying = false, durationMs = 180_000), object : PlayerControls {}, LyricsState.None, {},
                            initialPanel = panel, backdrop = { Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(Color(0xFF50206A), Color.Black)))) },
                            stills = { PanelArt.Pictures(if (images) listOf(green) else emptyList(), moving = false) },
                        )
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(1_000)
    }

    private fun <T> picture(use: (Bitmap) -> T): T { val b = rule.onNodeWithTag("box").captureToImage().asAndroidBitmap(); return try { use(b) } finally { b.recycle() } }
    private fun cover(): At = picture { b ->
        val px = IntArray(b.width * b.height); b.getPixels(px, 0, b.width, 0, 0, b.width, b.height)
        var l = b.width; var t = b.height; var r = -1
        // (Without the queue's own row of the song that plays: it lies lower and left of the small header's end.)
        for (y in 0 until b.height) for (x in 0 until b.width) {
            val c = px[y * b.width + x]
            if ((c shr 8 and 255) > 235 && (c shr 16 and 255) < 60 && (c and 255) < 60) { if (y < t) t = y; if (y < t + 40) { if (x < l) l = x; if (x > r) r = x } }
        }
        At(l, t, r - l + 1)
    }
    private fun tapHeader() = rule.onNode(hasText("Company Pt. 3") and androidx.compose.ui.test.SemanticsMatcher("shows the cover") {
        it.config.getOrNull(SemanticsActions.OnClick)?.label == "Show the cover"
    }).performSemanticsAction(SemanticsActions.OnClick)
    private fun tap(what: String) = rule.onNodeWithContentDescription(what).performSemanticsAction(SemanticsActions.OnClick)
    private fun frame() = rule.mainClock.advanceTimeByFrame()

    /** Every frame of the way: no jump back, no big step, and a soft landing. */
    private fun way(frames: Int = 32): List<At> = List(frames) { frame(); cover() }
    private fun smooth(way: List<At>, grows: Boolean) {
        for ((a, b) in way.zipWithNext()) {
            val step = (b.width - a.width) * if (grows) 1 else -1
            assertTrue("never back: $a $b in $way", step >= -2)
            assertTrue("no jump: $a $b in $way", step <= 140)
        }
        assertTrue("lands softly: $way", way.takeLast(6).zipWithNext().all { (a, b) -> abs(a.width - b.width) <= 3 })
    }

    @Test fun theHeaderOpensTheBigCover() {
        show(Panel.None); val big = cover()
        tap("Queue"); rule.mainClock.advanceTimeBy(1_000); val small = cover()
        assertTrue("$small $big", small.width in 100..115 && big.width > 500)
        tapHeader(); val way = way()
        assertTrue("begins at the small one: $way", abs(way[0].width - small.width) <= 3 && abs(way[0].top - small.top) <= 3 && abs(way[0].left - small.left) <= 3)
        smooth(way, grows = true)
        assertEquals("ends at the big one", big, way.last())
        assertEquals("the queue is gone", 0, rule.onAllNodes(hasText("Clear")).fetchSemanticsNodes().size)
    }

    @Test fun theSameWayBackIntoTheQueue() {
        show(Panel.None); val big = cover()
        tap("Queue"); val way = way()
        assertTrue("begins at the big one: $way", abs(way[0].width - big.width) <= 4)
        smooth(way, grows = false)
        assertTrue("small: $way", way.last().width in 100..115)
    }

    @Test fun turnedRoundOnItsWay() {
        show(Panel.Queue); tapHeader()
        val out = List(7) { frame(); cover() }
        tap("Queue"); val back = way()
        assertTrue("goes on from there: $out $back", abs(back[0].width - out.last().width) <= 4 && abs(back[0].left - out.last().left) <= 4)
        smooth(back, grows = false)
        assertTrue("$back", back.last().width in 100..115)
    }

    @Test fun fromTheLyricsToo() { show(Panel.Lyrics); val small = cover(); tapHeader(); val way = way(); smooth(way, grows = true); assertTrue("$small $way", way.last().width > 500) }

    @Test fun anotherSongEndsIt() {
        show(Panel.Queue); tapHeader(); repeat(6) { frame() }
        rule.runOnUiThread { now.value = songs[1]; androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications() }
        repeat(3) { frame() }
        // No cover of the old song is left on its way.
        assertEquals(-1, picture { b -> var x = -1; for (y in 0 until b.height step 4) for (i in 0 until b.width step 4) { val c = b.getPixel(i, y); if ((c shr 8 and 255) > 235 && (c shr 16 and 255) < 60 && y < b.height / 6) x = i }; x })
    }

    @Test fun withReducedMotionItJustOpens() { show(Panel.Queue, reduce = true); tapHeader(); val seen = List(30) { frame(); cover().width }; assertTrue("$seen", seen.drop(3).all { it > 500 }) }

    @Test fun withoutAPictureThePagesFade() { show(Panel.Queue, images = false); tapHeader(); rule.mainClock.advanceTimeBy(1_000); assertTrue(cover().width > 500) }

    /** The seek bar and the buttons glide as one: never two play buttons, never half of one. */
    @Test fun thereIsOnlyOnePlayButton() {
        show(Panel.Queue)
        // Runs of white down the middle, left of the button's own sign.
        fun runs() = picture { b ->
            val x = b.width / 2 - 45; val r = mutableListOf<Int>(); var n = 0
            for (y in b.height * 6 / 10 until b.height) if ((b.getPixel(x, y) shr 16 and 255) > 215) n++ else { if (n > 3) r += n; n = 0 }
            r.toList()
        }
        val rest = runs(); assertEquals("$rest", 1, rest.size)
        for (to in listOf("cover", "queue")) {
            if (to == "cover") tapHeader() else tap("Queue")
            val seen = List(30) { frame(); runs() }
            assertTrue("$to: $seen", seen.all { it.size == 1 && abs(it[0] - rest[0]) <= 3 })
        }
    }

    /** The title and the artist look the same just before they land and after it (the title flew in black at first). */
    @Test fun theTextsKeepTheirColours() {
        show(Panel.Queue)
        for (to in listOf("cover", "queue")) {
            if (to == "cover") tapHeader() else tap("Queue")
            repeat(24) { frame() }
            // Under the big cover, or beside the small one, above the queue: bright letters.
            fun letters() = picture { b ->
                val ys = if (to == "cover") cover().let { it.top + it.width + 10..it.top + it.width + 150 } else cover().let { it.top..it.top + it.width }
                val xs = if (to == "cover") 40..440 else 170..500
                ys.sumOf { y -> xs.count { x -> val c = b.getPixel(x, y); (c shr 16 and 255) > 170 && (c and 255) > 170 } }
            }
            val flying = letters(); rule.mainClock.advanceTimeBy(1_000); val rest = letters()
            assertTrue("$to: $flying bright points flying, $rest at rest", rest > 300 && abs(flying - rest) < rest / 6)
        }
    }

    /** Pictures to look at: build/screens/panel-<n>.png. */
    @Test fun film() {
        show(Panel.Queue); tapHeader(); File("build/screens").mkdirs()
        repeat(26) { i -> frame(); if (i in listOf(0, 1, 2, 3, 5, 7, 10, 25)) picture { b -> FileOutputStream("build/screens/panel-%02d.png".format(i)).use { o -> b.compress(Bitmap.CompressFormat.PNG, 100, o) } } }
    }
}
