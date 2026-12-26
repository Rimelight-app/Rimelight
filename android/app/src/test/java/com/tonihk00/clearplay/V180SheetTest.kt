package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.components.GlassSheet
import com.tonihk00.clearplay.ui.components.LocalSheetHost
import com.tonihk00.clearplay.ui.components.SheetGlass
import com.tonihk00.clearplay.ui.components.SheetHost
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.8.0 (F2): one sheet that leads to another ("Add to playlist", then "New playlist"), and lists in sheets. */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h640dp-mdpi")
class V180SheetTest(private val mode: LiquidMode) {
    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0}") fun modes() = listOf(LiquidMode.Off, LiquidMode.Frosted)
    }
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private var sheet by mutableStateOf<String?>(null)
    private var closed = 0
    private val host = SheetHost()

    private fun show() {
        rule.mainClock.autoAdvance = false
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalLiquidMode provides mode, LocalSheetHost provides host) {
                    Box(Modifier.fillMaxSize().background(androidx.compose.ui.graphics.Color.White))
                    when (sheet) {
                        "one" -> GlassSheet("one", { closed++; sheet = null }, glass = SheetGlass.Menu) { LazyColumn(Modifier.height(200.dp)) { items(3) { Text("Row $it", Modifier.fillMaxWidth().padding(20.dp)) } } }
                        "two" -> GlassSheet("two", { closed++; sheet = null }) { Text("Second", Modifier.height(300.dp)) }
                    }
                    host.Overlay()
                }
            }
        }
        rule.mainClock.advanceTimeBy(500)
    }

    private fun to(s: String?) = rule.runOnUiThread { sheet = s; androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications() }

    /** The page above the sheet: 255 while nothing covers it. */
    private fun light(): Int {
        val v = rule.activity.window.decorView
        val b = Bitmap.createBitmap(v.width, v.height, Bitmap.Config.ARGB_8888)
        rule.runOnUiThread { v.draw(Canvas(b)) }
        return Color.red(b.getPixel(v.width / 2, 40))
    }

    private fun film(frames: Int = 40) = List(frames) { rule.mainClock.advanceTimeByFrame(); light() }

    @Test fun thePageStaysDarkBetweenTwoSheets() {
        show()
        assertEquals(255, light())
        to("one"); val up = film()
        assertTrue("it darkens step by step: $up", up.first() > 240 && up.last() in 135..145)
        rule.mainClock.advanceTimeBy(1_000)
        val rest = light()
        to("two"); val next = film()
        assertTrue("the page lights up between them: $next", next.all { it <= rest + 2 })
        rule.mainClock.advanceTimeBy(1_000)
        assertTrue(rule.onAllNodesWithText("Second").fetchSemanticsNodes().single().boundsInRoot.top < 400f)
        // It closes like any other.
        rule.runOnUiThread { rule.onNode(hasContentDescription("Close sheet")).fetchSemanticsNode().config[SemanticsActions.OnClick].action!!() }
        val down = film()
        assertTrue("$down", down[1] in 141..200 && down.last() == 255); assertEquals(1, closed)
        rule.mainClock.advanceTimeBy(1_000); Thread.sleep(60)
        to("one"); assertTrue("one that comes later darkens it step by step again", film(3).first() > 240)
    }

    /** The second one comes up by itself; it doesn't just stand where the first one was. */
    @Test fun theSecondSheetComesUpToo() {
        show(); to("one"); rule.mainClock.advanceTimeBy(1_500)
        fun top() = rule.onAllNodesWithText("Second").fetchSemanticsNodes().firstOrNull()?.positionOnScreen?.y
        to("two")
        val tops = List(40) { rule.mainClock.advanceTimeByFrame(); top() }.filterNotNull()
        assertTrue("$tops", tops.first() > tops.last() + 5)
    }

    @Test fun aListInASheetIsPulledDownToClose() {
        show(); to("one"); rule.mainClock.advanceTimeBy(1_500)
        val at = rule.onAllNodesWithText("Row 1").fetchSemanticsNodes().single().boundsInRoot.center
        rule.onRoot().performTouchInput { down(at) }
        repeat(8) { rule.onRoot().performTouchInput { moveBy(Offset(0f, 20f)) }; rule.mainClock.advanceTimeByFrame() }
        rule.onRoot().performTouchInput { up() }
        rule.mainClock.advanceTimeBy(1_000)
        assertEquals("closed", 1, closed)
    }
}
