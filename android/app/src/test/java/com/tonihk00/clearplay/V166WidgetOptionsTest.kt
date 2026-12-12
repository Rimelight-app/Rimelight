package com.tonihk00.clearplay

import com.tonihk00.clearplay.widget.WidgetBackground
import com.tonihk00.clearplay.widget.WidgetButtonColour
import com.tonihk00.clearplay.widget.WidgetColours
import com.tonihk00.clearplay.widget.WidgetPlayColour
import com.tonihk00.clearplay.widget.WidgetOptions
import com.tonihk00.clearplay.widget.WidgetOptionsStore
import com.tonihk00.clearplay.widget.WidgetTextSize
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** 1.6.6 §7: the per-widget options file (filesDir/widget-options.json). */
class V166WidgetOptionsTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun file() = tmp.root.resolve("widget-options.json")

    @Test fun missingFileMeansDefaultsForEveryWidget() {
        val s = WidgetOptionsStore(file())
        assertEquals(WidgetOptions(), s.of(7))
        assertTrue(s.all.value.isEmpty())
        assertFalse(file().exists())
    }

    @Test fun aBrokenFileMeansDefaults() {
        file().writeText("{not json")
        assertEquals(WidgetOptions(), WidgetOptionsStore(file()).of(7))
        file().writeText("""{"7": {"background": "Plaid", "opacity": "x"}, "x": {}}""")
        // Unknown values are coerced to the defaults, a key that isn't a widget id is dropped.
        assertEquals(WidgetOptions(), WidgetOptionsStore(file()).of(7))
    }

    @Test fun unknownKeysAreIgnoredAndKnownOnesKept() {
        file().writeText("""{"7": {"background": "Black", "glitter": true, "textSize": "Large"}}""")
        val o = WidgetOptionsStore(file()).of(7)
        assertEquals(WidgetBackground.Black, o.background)
        assertEquals(WidgetTextSize.Large, o.textSize)
        assertTrue(o.heart)
    }

    @Test fun setWritesTheWholeFileAndAnotherStoreReadsIt() {
        val s = WidgetOptionsStore(file())
        s.update(7) { it.copy(shuffle = true, opacity = 30) }
        s.update(9) { it.copy(heart = false) }
        assertEquals(setOf(7, 9), s.all.value.keys)
        val again = WidgetOptionsStore(file())
        assertTrue(again.of(7).shuffle)
        assertEquals(30, again.of(7).opacity)
        assertFalse(again.of(9).heart)
        assertEquals(WidgetOptions(), again.of(8))
        assertFalse(tmp.root.resolve("widget-options.json.tmp").exists())
    }

    @Test fun backToTheDefaultsLeavesNoEntry() {
        val s = WidgetOptionsStore(file())
        s.update(7) { it.copy(heart = false) }
        s.set(7, WidgetOptions())
        assertTrue(s.all.value.isEmpty())
        assertTrue(WidgetOptionsStore(file()).all.value.isEmpty())
    }

    @Test fun aRemovedWidgetsOptionsAreDeleted() {
        val s = WidgetOptionsStore(file())
        s.update(7) { it.copy(heart = false) }
        s.update(9) { it.copy(shuffle = true) }
        s.remove(listOf(7))
        assertEquals(setOf(9), s.all.value.keys)
        assertEquals(setOf(9), WidgetOptionsStore(file()).all.value.keys)
    }

    @Test fun theDefaultOpacityIs165sCard() {
        assertEquals(0x8C to 0xD1, WidgetOptions.cardAlphas(WidgetOptions.DEFAULT_OPACITY))
        assertEquals(0 to 0, WidgetOptions.cardAlphas(0))
        assertEquals(0xAA to 0xFF, WidgetOptions.cardAlphas(100))
        // No fade behind the text at the default, one that tops a lighter card up to 1.6.5's start alpha.
        assertEquals(0, WidgetOptions.textFadeAlpha(WidgetOptions()))
        assertEquals(0x8C - WidgetOptions.cardAlphas(20).first, WidgetOptions.textFadeAlpha(WidgetOptions(opacity = 20)))
        assertEquals(0, WidgetOptions.textFadeAlpha(WidgetOptions(background = WidgetBackground.Transparent, opacity = 0)))
    }

    @Test fun opacityZeroOnlyWithTransparent() {
        assertEquals(0, WidgetOptions(background = WidgetBackground.Transparent).minOpacity)
        for (b in WidgetBackground.entries.filter { it != WidgetBackground.Transparent }) assertTrue(WidgetOptions(background = b).minOpacity > 0)
    }

    @Test fun playAndButtonColoursKeepContrast() {
        val o = WidgetOptions(playColour = WidgetPlayColour.Cover, buttonColour = WidgetButtonColour.AppIcon)
        // Defaults: 1.6.5's white (null).
        assertEquals(null, WidgetColours.playDisc(WidgetOptions(), 0xFF203040.toInt(), 0xFF3B82F6.toInt()))
        assertEquals(null, WidgetColours.buttons(WidgetOptions(), 0xFF3B82F6.toInt()))
        // No cover: white.
        assertEquals(null, WidgetColours.playDisc(o, null, 0xFF3B82F6.toInt()))
        for (c in listOf(0xFF000000, 0xFF0B0B0E, 0xFF203040, 0xFF3B82F6, 0xFFE8873A, 0xFF7F1D1D, 0xFFF4F4F5).map { it.toInt() }) {
            val disc = WidgetColours.playDisc(o, c, c)!!
            assertTrue("%08x".format(c), WidgetColours.contrast(disc, WidgetColours.GLYPH) >= 4.5)
            val glyph = WidgetColours.buttons(o, c)!!
            assertTrue("%08x".format(c), WidgetColours.contrast(glyph, WidgetColours.CARD) >= 4.5)
        }
        // A colour that already has the contrast is kept as it is.
        assertEquals(0xFFE8873A.toInt(), WidgetColours.playDisc(o, 0xFFE8873A.toInt(), 0))
    }

}
