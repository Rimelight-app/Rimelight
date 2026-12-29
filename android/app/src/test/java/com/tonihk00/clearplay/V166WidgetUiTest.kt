package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.Settings
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.GlassPreviewFrame
import com.tonihk00.clearplay.ui.components.GlassSlider
import com.tonihk00.clearplay.ui.components.blurOnce
import com.tonihk00.clearplay.ui.settings.SettingsActions
import com.tonihk00.clearplay.ui.settings.SettingsScreen
import com.tonihk00.clearplay.ui.settings.SettingsUi
import com.tonihk00.clearplay.ui.settings.WIDGET_NOTE
import com.tonihk00.clearplay.ui.settings.WidgetEditorScreen
import com.tonihk00.clearplay.ui.settings.WidgetScreen
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import com.tonihk00.clearplay.widget.PlacedWidget
import com.tonihk00.clearplay.widget.WidgetBackground
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetOptions
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSize
import com.tonihk00.clearplay.widget.WidgetSnapshot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.6.6 §9: Settings → Appearance → Widget: the row, the page, the editor in each size; shots next to Live covers. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V166WidgetUiTest {
    @get:Rule val rule = createComposeRule()

    private val key = "toni@http://192.168.1.10:4533"
    private val songs = FakeServer.album("al1").song
    private val accent = 0xFF3B82F6.toInt()

    private fun backdrop() = Bitmap.createBitmap(150, 150, Bitmap.Config.ARGB_8888).also { src ->
        Canvas(src).drawRect(0f, 0f, 150f, 150f, Paint().apply {
            shader = LinearGradient(0f, 0f, 150f, 150f, intArrayOf(0xFF6D3BD8.toInt(), 0xFFE0479E.toInt(), 0xFFF25AA8.toInt()), null, Shader.TileMode.CLAMP)
        })
    }.let { blurOnce(it).asImageBitmap() }

    private fun model(): WidgetModel {
        val view = WidgetRules.view(
            WidgetRules.Account.Server, key,
            WidgetSnapshot(key, songs[1], songs[2], playing = false, positionMs = 61_000, durationMs = 200_000),
            null, online = true, serviceRunning = true,
        )
        val cover = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFFE8873A.toInt()) }
        return WidgetModel(view, cover, 0xFF8A4B2A.toInt())
    }

    private val large = PlacedWidget(17, WidgetSize.Large, DpSize(320.dp, 190.dp), 4, 2)
    private val wide = PlacedWidget(18, WidgetSize.Wide, DpSize(320.dp, 80.dp), 4, 1)
    private val small = PlacedWidget(19, WidgetSize.Small, DpSize(150.dp, 150.dp), 2, 2)

    private fun show(scale: Float = 1f, content: @Composable () -> Unit) {
        val blur = backdrop()
        rule.setContent {
            val d = androidx.compose.ui.platform.LocalDensity.current
            CompositionLocalProvider(androidx.compose.ui.platform.LocalDensity provides androidx.compose.ui.unit.Density(d.density, scale)) {
                ClearPlayTheme(reduceMotion = true) {
                    CompositionLocalProvider(LocalActions provides NoActions) {
                        Box(Modifier.fillMaxSize()) {
                            BackdropLayer(blur)
                            content()
                        }
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(1_500)
        rule.waitForIdle()
    }

    @Test fun theAppearanceGroupHasOneNewRowAfterAppIcon() {
        var opened = 0
        show { com.tonihk00.clearplay.ui.settings.SettingsSubpage(com.tonihk00.clearplay.ui.settings.SettingsPage.Appearance, SettingsUi(settings = Settings(), version = "1.6.6", widgetsPlaced = 2), object : SettingsActions { override fun openWidget() { opened++ } }, 0.dp) {} }
        rule.onNodeWithText("Widget").performScrollTo()
        rule.onNodeWithText("2 on your home screen").assertExists()
        val icon = rule.onNodeWithText("App icon").fetchSemanticsNode().boundsInRoot
        val widget = rule.onNodeWithText("Widget").fetchSemanticsNode().boundsInRoot
        assertTrue("right after App icon", widget.top > icon.bottom && widget.top - icon.bottom < 120f)
        rule.onRoot().captureRoboImage("build/screens/18a-settings-widget-row.png")
        rule.onNodeWithText("Widget").performClick()
        assertEquals(1, opened)
        assertEquals("Not on your home screen", com.tonihk00.clearplay.widget.WidgetPlacement.summary(0))
        assertEquals("1 on your home screen", com.tonihk00.clearplay.widget.WidgetPlacement.summary(1))
    }

    @Test fun nonePlaced() {
        var added = 0
        show { WidgetScreen(emptyList(), model(), emptyMap(), accent, canPin = true, onAdd = { added++ }, onOpen = {}, bottomPadding = 0.dp) {} }
        rule.onNodeWithText("Add Rimelight to your home screen").assertExists()
        rule.onNodeWithContentDescription("Widget preview").assertExists()
        rule.onRoot().captureRoboImage("build/screens/18b-widget-page-none.png")
        rule.onNodeWithText("Add widget").performClick()
        assertEquals(1, added)
    }

    @Test fun nonePlacedWithoutPinning() {
        show { WidgetScreen(emptyList(), model(), emptyMap(), accent, canPin = false, onAdd = {}, onOpen = {}, bottomPadding = 0.dp) {} }
        rule.onNodeWithText("Long-press your home screen → Widgets → Rimelight").assertExists()
        rule.onAllNodesWithText("Add widget").assertCountEquals(0)
    }

    @Test fun twoPlaced() {
        val opened = mutableListOf<Int>()
        show {
            WidgetScreen(listOf(large, small), model(), mapOf(19 to WidgetOptions(background = WidgetBackground.Black)), accent, canPin = true,
                onAdd = {}, onOpen = { opened += it }, bottomPadding = 0.dp) {}
        }
        rule.onNodeWithText("ON YOUR HOME SCREEN").assertExists()
        rule.onNodeWithText("Large · 4×2").assertExists()
        rule.onNodeWithText(WIDGET_NOTE).performScrollTo().assertExists()
        rule.onRoot().captureRoboImage("build/screens/18c-widget-page-two.png")
        rule.onNodeWithText("Small · 2×2").performClick()
        assertEquals(listOf(19), opened)
    }

    private fun editor(w: PlacedWidget, scale: Float = 1f, start: WidgetOptions = WidgetOptions(), changes: MutableList<WidgetOptions> = mutableListOf()) = show(scale) {
        var o by remember { mutableStateOf(start) }
        WidgetEditorScreen(w, model(), o, accent, onChange = { o = it; changes += it }, bottomPadding = 0.dp) {}
    }

    @Test fun theEditorInEachSizeShowsOnlyItsOptions() {
        editor(large)
        for (t in listOf("Heart", "Time and progress", "Up next and album", "Shuffle button", "Button colour", "Opacity", "Text size")) rule.onNodeWithText(t).performScrollTo().assertExists()
        rule.onAllNodesWithText("Title").assertCountEquals(0)
        rule.onRoot().captureRoboImage("build/screens/18d-widget-editor-large.png")
    }

    @Test fun theEditorWide() {
        editor(wide)
        for (t in listOf("Heart", "Shuffle button", "Button colour")) rule.onNodeWithText(t).performScrollTo().assertExists()
        for (t in listOf("Time and progress", "Up next and album", "Title")) rule.onAllNodesWithText(t).assertCountEquals(0)
        rule.onRoot().captureRoboImage("build/screens/18e-widget-editor-wide.png")
    }

    @Test fun theEditorSmall() {
        editor(small)
        rule.onNodeWithText("Title").performScrollTo().assertExists()
        for (t in listOf("Heart", "Time and progress", "Up next and album", "Shuffle button", "Button colour")) rule.onAllNodesWithText(t).assertCountEquals(0)
        rule.onRoot().captureRoboImage("build/screens/18f-widget-editor-small.png")
    }

    @Test fun changesApplyAtOnceAndResetGoesBack() {
        val changes = mutableListOf<WidgetOptions>()
        editor(large, changes = changes)
        rule.onNodeWithText("Black").performScrollTo().performClick()
        rule.onNodeWithText("Heart").performScrollTo().performClick()
        assertEquals(WidgetOptions(background = WidgetBackground.Black, heart = false), changes.last())
        rule.onNodeWithText("Reset to default").performScrollTo().performClick()
        assertEquals(WidgetOptions(), changes.last())
    }

    @Test fun theOpacitySliderTalksAndStopsAtItsMinimum() {
        val changes = mutableListOf<WidgetOptions>()
        editor(large, changes = changes)
        val slider = rule.onNodeWithContentDescription("Opacity").performScrollTo()
        assertEquals("82 percent", slider.fetchSemanticsNode().config[SemanticsProperties.StateDescription])
        slider.performSemanticsAction(SemanticsActions.SetProgress) { it(5f) }
        assertEquals(WidgetOptions.MIN_OPACITY, changes.last().opacity)
        // Transparent may go to 0.
        rule.onNodeWithText("Transparent").performScrollTo().performClick()
        rule.onNodeWithContentDescription("Opacity").performSemanticsAction(SemanticsActions.SetProgress) { it(0f) }
        assertEquals(WidgetOptions(background = WidgetBackground.Transparent, opacity = 0), changes.last())
    }

    @Test fun theLargestFontDoesNotOverlap() {
        editor(large, scale = 2f)
        rule.onNodeWithText("Heart").performScrollTo()
        // All three read at the same scroll position (bounds move with the scroll).
        val rows = listOf("Heart", "Time and progress", "Up next and album").map { rule.onNodeWithText(it).fetchSemanticsNode().boundsInRoot }
        for (i in rows.indices) for (j in i + 1 until rows.size) assertTrue("$i/$j overlap", !rows[i].overlaps(rows[j]))
        rule.onRoot().captureRoboImage("build/screens/18g-widget-editor-font-200.png")
    }

    /** The new components on their own: the glass slider at 30 / 82 / 100 and the glass preview frame. */
    @Test fun theNewComponents() {
        show {
            Column(Modifier.padding(24.dp)) {
                for (v in listOf(30, 82, 100)) GlassSlider(v, 20..100, "Opacity $v") {}
                GlassPreviewFrame(Modifier.padding(top = 16.dp)) { Text("Preview") }
            }
        }
        rule.onNodeWithContentDescription("Opacity 82").assertExists()
        rule.onRoot().captureRoboImage("build/screens/18h-glass-slider-and-frame.png")
    }
}
