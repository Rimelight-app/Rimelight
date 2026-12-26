package com.tonihk00.clearplay

import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.SoftwareKeyboardController
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.dp
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.tonihk00.clearplay.ui.components.GlassSheet
import com.tonihk00.clearplay.ui.components.LocalSheetHost
import com.tonihk00.clearplay.ui.components.SheetHost
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.8.0 (G): Back in a sheet with a text field puts the keyboard away first. It took the sheet and the typed name with it. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h640dp-mdpi")
class V180SheetKeyboardTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private var open by mutableStateOf(true)
    private var hidden = 0
    private val host = SheetHost()
    private val keyboard = object : SoftwareKeyboardController {
        override fun show() = Unit
        override fun hide() { hidden++; ime(0) }
    }

    private fun show(field: Boolean = true) {
        rule.setContent {
            ClearPlayTheme(reduceMotion = false) {
                CompositionLocalProvider(LocalSheetHost provides host, LocalSoftwareKeyboardController provides keyboard) {
                    if (open) GlassSheet("New playlist", { open = false }, keyboard = field) { Text("Name", Modifier.height(200.dp)) }
                    host.Overlay()
                }
            }
        }
        rule.waitForIdle()
    }

    private fun ime(height: Int, visible: Boolean = height > 0) {
        ViewCompat.dispatchApplyWindowInsets(rule.activity.window.decorView, WindowInsetsCompat.Builder().setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, height)).setVisible(WindowInsetsCompat.Type.ime(), visible).build())
    }
    private fun keyboard(height: Int, visible: Boolean = height > 0) { rule.runOnUiThread { ime(height, visible) }; rule.waitForIdle() }
    private fun back() { rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }; rule.waitForIdle() }
    private fun key(code: Int) {
        rule.runOnUiThread { for (a in listOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) rule.activity.window.decorView.dispatchKeyEvent(KeyEvent(a, code)) }
        rule.waitForIdle()
    }

    @Test fun backPutsTheKeyboardAwayFirst() {
        show(); keyboard(300)
        back(); assertEquals("only the keyboard goes", 1 to true, hidden to open)
        back(); assertEquals("then the sheet", 1 to false, hidden to open)
    }

    @Test fun soDoTheKeys() {
        show(); keyboard(300)
        key(KeyEvent.KEYCODE_ESCAPE); assertEquals(1 to true, hidden to open)
        keyboard(300)
        key(KeyEvent.KEYCODE_BACK); assertEquals(2 to true, hidden to open)
        key(KeyEvent.KEYCODE_ESCAPE); assertEquals(2 to false, hidden to open)
    }

    /** A floating keyboard takes no room from the page. */
    @Test fun aFloatingKeyboardToo() {
        show(); keyboard(0, visible = true)
        back(); assertEquals(1 to true, hidden to open)
        back(); assertEquals(1 to false, hidden to open)
    }

    @Test fun withoutAKeyboardItClosesAtOnce() {
        show(); back()
        assertEquals(0 to false, hidden to open)
    }

    /** A sheet without a text field: the keyboard belongs to the page below. */
    @Test fun aSheetWithoutAFieldClosesAtOnce() {
        show(field = false); keyboard(300); back()
        assertEquals(0 to false, hidden to open)
    }
}
