package com.tonihk00.clearplay

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.shell.DockPreview
import com.tonihk00.clearplay.ui.shell.Tab
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** 1.8.0: in Liquid Glass too the names under the tabs keep clear of each other and of the bar's round ends, at any text size. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
class V180TabLabelsTest {
    @get:Rule val rule = createComposeRule()

    private fun labels(): Map<Tab, Pair<Float, Float>> {
        rule.setContent { ClearPlayTheme { CompositionLocalProvider(LocalLiquidMode provides LiquidMode.Frosted) { DockPreview(PlayerState(), 0) } } }
        val cells = rule.onAllNodes(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab), useUnmergedTree = true).fetchSemanticsNodes().map { it.boundsInRoot }.sortedBy { it.left }
        assertEquals(4, cells.size)
        val dp = rule.density.density
        return Tab.entries.associateWith { t ->
            val text = rule.onNode(hasText(t.label), useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
            val cell = cells[t.ordinal]
            minOf(text.left - cell.left, cell.right - text.right) / dp to text.height / dp
        }
    }

    @Test fun atTheLargestTextSize() {
        RuntimeEnvironment.setFontScale(2f)
        val l = labels()
        l.forEach { (t, at) -> assertTrue("${t.label} is ${at.first} dp from its neighbour", at.first >= 7f) }
        assertEquals("all of one size: $l", 1, l.values.map { it.second }.distinct().size)
    }

    @Test fun atTheUsualSizeNothingChanges() {
        val l = labels()
        assertTrue("$l", l.values.all { it.first > 15f && it.second in 14f..17f })
    }
}
