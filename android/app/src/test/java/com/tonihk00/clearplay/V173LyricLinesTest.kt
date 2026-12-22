package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.ui.player.SyncedLyrics
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.7.3 (U7): lines of any script, short or wrapped, at any text size: whole, and each of their rows seeks to them. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w320dp-h720dp-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class V173LyricLinesTest {
    @get:Rule val rule = createComposeRule()

    private val texts = listOf(
        "Кръв и сос по новите маратонки, а навън е още тъмно и студено",
        "I keep on running, running, running back to you every single night",
        "¿Dónde estás, corazón? ¡Ay, qué dolor me das!",
        "أنا قلبي دليلي and I follow قالي حتحبي",
        "夜空ノムコウにはもう明日が待っている、そんな気がした",
        "ÉÀÜÖŇ ŻÓŁĆ ĂÎȘȚ — ÇA VA, ÇA VIENT",
        "love 💔 love 👩‍👩‍👧‍👦 love 🇧🇬 tonight and every other night",
        "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft",
        "First row by the author\nsecond row by the author",
        "",
        "Oh",
    )
    private val lines = texts.mapIndexed { i, t -> LyricLine((i + 1) * 10_000L, t) }
    private var font by mutableFloatStateOf(1f)
    private var direction by mutableStateOf(LayoutDirection.Ltr)
    private var at = 0L
    private var shown by mutableStateOf(0)
    private val seeks = ArrayList<Long>()

    private fun show() {
        rule.setContent {
            val d = LocalDensity.current
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalDensity provides Density(d.density, font), LocalLayoutDirection provides direction) {
                    androidx.compose.runtime.key(shown) {
                        Box(Modifier.fillMaxSize().testTag("box")) {
                            SyncedLyrics(lines, { at }, playing = false, onSeek = { seeks += it }, fixedPositionMs = at)
                        }
                    }
                }
            }
        }
        rule.waitForIdle()
    }

    private fun text(i: Int) = texts[i].ifBlank { "♪" }
    private fun node(i: Int): SemanticsNode = rule.onNode(hasText(text(i))).fetchSemanticsNode()
    private fun layout(i: Int): TextLayoutResult {
        val out = ArrayList<TextLayoutResult>()
        node(i).config.getOrNull(SemanticsActions.GetTextLayoutResult)!!.action!!(out)
        return out.single()
    }

    /** Line [i] at its place: every row of it seeks to it. */
    private fun everyRowSeeks(i: Int) {
        at = lines[i].timeMs!! + 1; shown++
        rule.waitForIdle()
        rule.onNodeWithTag("box").captureToImage() // drawn: taps go by the offset last drawn
        val l = layout(i)
        assertFalse("${text(i)} is cut", l.hasVisualOverflow)
        assertEquals("no hyphens or dots put in", text(i), l.layoutInput.text.text)
        val h = rule.onNodeWithTag("box").fetchSemanticsNode().size.height
        // The line's middle sits at 30 % of the height; its rows around it.
        for (row in 0 until l.lineCount) {
            val y = h * .30f + (l.getLineTop(row) + l.getLineBottom(row)) / 2 - l.size.height / 2f
            if (y < 1 || y > h - 1) continue
            seeks.clear()
            rule.onNodeWithTag("box").performTouchInput { click(Offset(width / 3f, y)) }
            rule.waitForIdle()
            assertEquals("${text(i)}, row ${row + 1} of ${l.lineCount}", listOf(lines[i].timeMs!!), seeks)
        }
    }

    @Test fun everyRowOfEveryScriptSeeksToItsLine() {
        show()
        assertTrue("some of them wrap", texts.indices.count { layout(it).lineCount > 1 } >= 6)
        texts.indices.forEach(::everyRowSeeks)
    }

    @Test fun alsoAfterTheTextSizeOrDirectionChanges() {
        show()
        font = 2f; rule.waitForIdle()
        texts.indices.forEach(::everyRowSeeks)
        direction = LayoutDirection.Rtl; font = 1.3f; rule.waitForIdle()
        texts.indices.forEach(::everyRowSeeks)
    }

    @Test fun theAuthorsRowsStay() {
        show()
        val l = layout(8)
        val first = l.getLineForOffset(texts[8].indexOf('\n'))
        assertEquals("the second row starts a new one", first + 1, l.getLineForOffset(texts[8].indexOf('\n') + 1))
    }
}
