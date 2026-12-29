package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.Settings
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.blurOnce
import com.tonihk00.clearplay.ui.settings.APP_ICON_NOTE
import com.tonihk00.clearplay.ui.settings.AppIconScreen
import com.tonihk00.clearplay.icon.IconPresets
import com.tonihk00.clearplay.ui.settings.SettingsActions
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.assertIsSelected
import com.tonihk00.clearplay.ui.settings.SettingsScreen
import com.tonihk00.clearplay.ui.settings.SettingsUi
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.6.6 §8/§9: Settings → Appearance → App icon: the row, the page, the question; shots next to Live covers. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V166AppIconUiTest {
    @get:Rule val rule = createComposeRule()

    private fun backdrop() = Bitmap.createBitmap(150, 150, Bitmap.Config.ARGB_8888).also { src ->
        Canvas(src).drawRect(0f, 0f, 150f, 150f, Paint().apply {
            shader = LinearGradient(0f, 0f, 150f, 150f, intArrayOf(0xFF6D3BD8.toInt(), 0xFFE0479E.toInt(), 0xFFF25AA8.toInt()), null, Shader.TileMode.CLAMP)
        })
    }.let { blurOnce(it).asImageBitmap() }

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

    /** The new glass icon tile (ui/components/IconTile.kt) on its own: plain, and in use (ring + check). */
    @Test fun theIconTilePreview() {
        val ocean = IconPresets.byId("ocean")
        val night = IconPresets.byId("night")
        show {
            androidx.compose.foundation.layout.Row(Modifier.padding(24.dp)) {
                com.tonihk00.clearplay.ui.components.IconTile(ocean.icon, ocean.name, current = false) {}
                com.tonihk00.clearplay.ui.components.IconTile(night.icon, night.name, current = true) {}
            }
        }
        rule.onNodeWithContentDescription("Ocean, app icon").assertExists().assertIsNotSelected()
        rule.onNodeWithContentDescription("Night, app icon, in use").assertExists().assertIsSelected()
        rule.onRoot().captureRoboImage("build/screens/17f-icon-tile.png")
    }

    @Test fun theAppearancePageHasTheRowUnderLiveCovers() {
        var opened = 0
        show { com.tonihk00.clearplay.ui.settings.SettingsSubpage(com.tonihk00.clearplay.ui.settings.SettingsPage.Appearance, SettingsUi(settings = Settings(), version = "1.6.6", appIcon = IconPresets.byId("night")), object : SettingsActions { override fun openAppIcon() { opened++ } }, 0.dp) {} }
        rule.onNodeWithText("App icon").performScrollTo()
        rule.onNodeWithText("Night").assertExists()
        val live = rule.onNodeWithText("Live covers").fetchSemanticsNode().boundsInRoot
        val icon = rule.onNodeWithText("App icon").fetchSemanticsNode().boundsInRoot
        assertTrue("under Live covers, in the next card", icon.top > live.bottom)
        rule.onRoot().captureRoboImage("build/screens/17a-settings-app-icon-row.png")
        rule.onNodeWithText("App icon").performClick()
        assertEquals(1, opened)
    }

    private fun page(current: String, scale: Float = 1f, picked: MutableList<String> = mutableListOf()) =
        show(scale) { AppIconScreen(IconPresets.byId(current), { picked += it.id }, 0.dp) {} }

    @Test fun thePageWithOriginal() {
        page("original")
        for (g in IconPresets.GROUPS) rule.onNodeWithText(g.uppercase()).assertExists()  // section labels are drawn in capitals
        rule.onNodeWithText(APP_ICON_NOTE).performScrollTo().assertExists()
        assertEquals("Shown on your home screen and app drawer. App info and notifications keep the original icon.", APP_ICON_NOTE)
        rule.onRoot().captureRoboImage("build/screens/17b-app-icon-page-original.png")
    }

    @Test fun thePageWithNight() {
        page("night")
        rule.onNodeWithContentDescription("Night, app icon, in use").performScrollTo().assertIsSelected()
        rule.onRoot().captureRoboImage("build/screens/17c-app-icon-page-night.png")
    }

    @Test fun everyTileHasATalkBackLabel() {
        page("original")
        for (p in IconPresets.ALL) {
            val label = if (p.id == "original") "${p.name}, app icon, in use" else "${p.name}, app icon"
            rule.onNodeWithContentDescription(label).performScrollTo().assertExists()
        }
    }

    @Test fun aTapAsksFirstThenChanges() {
        val picked = mutableListOf<String>()
        page("original", picked = picked)
        rule.onNodeWithContentDescription("Ocean, app icon").performScrollTo().performClick()
        rule.mainClock.advanceTimeBy(800); rule.waitForIdle()
        rule.onNodeWithText("Use Ocean?").assertExists()
        rule.onNodeWithText("Your home-screen icon may need adding again. With themed icons on, Android shows its own version.").assertExists()
        com.github.takahirom.roborazzi.captureScreenRoboImage("build/screens/17d-app-icon-question.png")  // the sheet is its own window
        rule.onNodeWithText("Cancel").performClick()
        rule.mainClock.advanceTimeBy(800); rule.waitForIdle()
        assertEquals(emptyList<String>(), picked)
        rule.onNodeWithContentDescription("Ocean, app icon").performClick()
        rule.mainClock.advanceTimeBy(800); rule.waitForIdle()
        rule.onNodeWithText("Change").performClick()
        rule.mainClock.advanceTimeBy(800); rule.waitForIdle()
        assertEquals(listOf("ocean"), picked)
    }

    @Test fun theLargestFontDoesNotOverlap() {
        page("original", scale = 2f)
        val names = IconPresets.ALL.filter { it.group == "Colour, light disc" }.map { rule.onNodeWithText(it.name).fetchSemanticsNode().boundsInRoot }
        for (i in names.indices) for (j in i + 1 until names.size) {
            assertTrue("$i/$j overlap", !names[i].overlaps(names[j]))
        }
        rule.onRoot().captureRoboImage("build/screens/17e-app-icon-page-font-200.png")
    }
}
