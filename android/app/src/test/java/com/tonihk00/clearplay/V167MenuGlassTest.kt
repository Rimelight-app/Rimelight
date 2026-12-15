package com.tonihk00.clearplay

import androidx.compose.ui.graphics.ImageBitmap
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.ui.components.MenuGlass
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 1.6.7 §3: the song menu's glass ([MenuGlass]). Black from 0.30, only as far as the text needs:
 * the title 4.5:1 (4.4:1 accepted at the cap), the faint line 3:1 (TextSoft where the cap leaves
 * TextFaint under 3:1). The cap is 0.45 in portrait; in landscape, where the sheet fills the window
 * and its title sits at the top (the page's wash is lightest there), up to 0.50 and above 0.45 only
 * as far as the title needs for 4.4:1. The owner's tripwire: a title under 4.4:1 at its cap, in any
 * case, stops the item.
 * Windows as on the phone and rl-normal: portrait 1080 × 2400 with the full song menu's top at
 * 1040 px; landscape 2400 × 1080 with the sheet filling it (top 0). The blur reaches 28 dp (77 px).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V167MenuGlassTest {
    private val covers = mapOf(
        "White" to MenuGlass.Cover.plain(1f, 1f, 1f),
        "Black" to MenuGlass.Cover.plain(0f, 0f, 0f),
        "Grey" to MenuGlass.Cover.plain(0.5f, 0.5f, 0.5f),
        "Red" to MenuGlass.Cover.plain(0.9f, 0.1f, 0.1f),
        "Yellow" to MenuGlass.Cover.plain(1f, 0.9f, 0.1f),
    )
    private val modes = listOf(Backdrop.Vivid, Backdrop.Balanced, Backdrop.Dim)

    private fun pickFor(cover: MenuGlass.Cover?, mode: Backdrop, landscape: Boolean): MenuGlass.Pick =
        if (landscape) {
            MenuGlass.pick(MenuGlass.brightest(cover, mode, 2400f, 1080f, 0f, 77f), landscape = true)
        } else {
            MenuGlass.pick(MenuGlass.brightest(cover, mode, 1080f, 2400f, 1040f, 77f), landscape = false)
        }

    @Test
    fun everyCaseStaysWithinItsCapAndKeepsTheTitleAt44() {
        val lines = ArrayList<String>()
        for ((name, cover) in covers) for (mode in modes) for (land in listOf(false, true)) {
            val p = pickFor(cover, mode, land)
            lines += "$name $mode ${if (land) "landscape" else "portrait"}: dim ${"%.3f".format(p.dim)} title ${"%.2f".format(p.title)} " +
                "faint ${"%.2f".format(p.faint)}${if (p.softFaint) " (TextSoft)" else ""}"
            val cap = if (land) MenuGlass.MAX_LANDSCAPE else MenuGlass.MAX
            assertTrue("$name $mode land=$land: dim ${p.dim} above $cap", p.dim <= cap + 1e-4f)
            assertTrue("$name $mode land=$land: dim ${p.dim} under ${MenuGlass.MIN}", p.dim >= MenuGlass.MIN - 1e-4f)
            assertTrue("$name $mode land=$land: title ${p.title}:1 under 4.4:1 (tripwire)", p.title >= 4.4f)
        }
        println(lines.joinToString("\n"))
    }

    @Test
    fun aDarkCoverGetsTheLightestGlass() {
        for (mode in modes) for (land in listOf(false, true)) {
            val p = pickFor(covers.getValue("Black"), mode, land)
            assertEquals("Black $mode land=$land", MenuGlass.MIN, p.dim, 1e-4f)
            assertFalse(p.softFaint)
        }
        // Nothing playing (or Background off): the page's base with its corner light.
        assertEquals(MenuGlass.MIN, pickFor(null, Backdrop.Vivid, false).dim, 1e-4f)
        assertEquals(MenuGlass.MIN, pickFor(covers.getValue("White"), Backdrop.Off, true).dim, 1e-4f)
    }

    @Test
    fun portraitNeverGoesAboveTheCap() {
        // The brightest page there is: the title can't reach 4.5:1, so the cap holds (4.4:1 accepted).
        val p = MenuGlass.pick(floatArrayOf(1f, 1f, 1f), landscape = false)
        assertEquals(MenuGlass.MAX, p.dim, 1e-4f)
        assertTrue(p.softFaint)
    }

    @Test
    fun landscapeGoesAboveTheCapOnlyAsFarAsTheTitleNeedsFor44() {
        val behind = MenuGlass.brightest(covers.getValue("White"), Backdrop.Vivid, 2400f, 1080f, 0f, 77f)
        val atCap = MenuGlass.pick(behind, landscape = false)
        assertEquals(MenuGlass.MAX, atCap.dim, 1e-4f)
        assertTrue("White/Vivid in landscape is under 4.4:1 at 0.45 (${atCap.title})", atCap.title < 4.4f)
        val p = MenuGlass.pick(behind, landscape = true)
        assertTrue("dim ${p.dim}", p.dim > MenuGlass.MAX && p.dim <= MenuGlass.MAX_LANDSCAPE + 1e-4f)
        assertTrue("title ${p.title}", p.title >= 4.4f)
        // One step less would leave the title under 4.4:1: no more black than it needs.
        val less = MenuGlass.glass(behind, p.dim - 0.005f)
        val title = MenuGlass.contrast(FloatArray(3) { 0.96f + 0.04f * less[it] }, less)
        assertTrue("one step less still gives $title", title < 4.4f)
        // A landscape case that reaches 4.4:1 at 0.45 stays there.
        val red = MenuGlass.pick(MenuGlass.brightest(covers.getValue("Yellow"), Backdrop.Balanced, 2400f, 1080f, 0f, 77f), landscape = true)
        assertTrue("Yellow Normal landscape ${red.dim}", red.dim <= MenuGlass.MAX + 1e-4f)
    }

    @Test
    fun theFaintLineSwitchesToTextSoftOnlyWhereTheCapLeavesItUnder3() {
        for ((name, cover) in covers) for (mode in modes) {
            val behind = MenuGlass.brightest(cover, mode, 1080f, 2400f, 1040f, 77f)
            val g = MenuGlass.glass(behind, MenuGlass.MAX)
            val faintAtCap = MenuGlass.contrast(FloatArray(3) { 0.48f + 0.52f * g[it] }, g)
            assertEquals("$name $mode (TextFaint at the cap: $faintAtCap)", faintAtCap < 3f, MenuGlass.pick(behind).softFaint)
        }
    }

    @Test
    fun aCoverIsReadOncePerBitmap() {
        val a = ImageBitmap(48, 48)
        val b = ImageBitmap(48, 48)
        val first = MenuGlass.coverOf(a)
        assertSame(first, MenuGlass.coverOf(a))
        val other = MenuGlass.coverOf(b)
        assertTrue(other !== first)
        assertSame(other, MenuGlass.coverOf(b))
    }
}
