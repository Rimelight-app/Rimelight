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
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.Settings
import com.tonihk00.clearplay.data.SettingsBackup
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.blurOnce
import com.tonihk00.clearplay.ui.settings.BACKUP_NOTE
import com.tonihk00.clearplay.ui.settings.BackupScreen
import com.tonihk00.clearplay.ui.settings.RestorePreviewSheet
import com.tonihk00.clearplay.ui.settings.SettingsActions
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

/** 1.6.5 §5: the Settings row, the Back up and restore page and the restore preview (UI and shots). */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V165BackupUiTest {
    @get:Rule val rule = createComposeRule()

    private fun backdrop() = Bitmap.createBitmap(150, 150, Bitmap.Config.ARGB_8888).also { src ->
        Canvas(src).drawRect(0f, 0f, 150f, 150f, Paint().apply {
            shader = LinearGradient(0f, 0f, 150f, 150f, intArrayOf(0xFF6D3BD8.toInt(), 0xFFE0479E.toInt(), 0xFFF25AA8.toInt()), null, Shader.TileMode.CLAMP)
        })
    }.let { blurOnce(it).asImageBitmap() }

    /** The composition's view: the sheet is drawn in this window (GlassSheet), so it's captured from it. */
    private var hostView: android.view.View? = null

    private fun show(content: @Composable () -> Unit) {
        val blur = backdrop()
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalActions provides NoActions) {
                    Box(Modifier.fillMaxSize()) {
                        val v = androidx.compose.ui.platform.LocalView.current
                        androidx.compose.runtime.SideEffect { hostView = v }
                        BackdropLayer(blur)
                        content()
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(1_500)
        rule.waitForIdle()
    }

    private val ui = SettingsUi(
        servers = listOf(ServerConfig("http://192.168.1.10:4533", "toni", "t", "s")),
        active = ServerConfig("http://192.168.1.10:4533", "toni", "t", "s"),
        settings = Settings(),
        downloadCount = 18, downloadBytes = 142L shl 20, imageCacheBytes = 23L shl 20, version = "1.6.5",
    )

    @Test fun theStorageGroupHasTheRow() {
        var opened = 0
        show { com.tonihk00.clearplay.ui.settings.SettingsSubpage(com.tonihk00.clearplay.ui.settings.SettingsPage.Storage, ui, object : SettingsActions { override fun openBackup() { opened++ } }, 0.dp) {} }
        rule.onNodeWithText("Back up and restore").performScrollTo()
        rule.onNodeWithText("Save your settings to a file").assertExists()
        rule.waitForIdle()
        rule.onRoot().captureRoboImage("build/screens/15a-settings-backup-row.png")
        rule.onNodeWithText("Back up and restore").performClick()
        assertEquals(1, opened)
    }

    @Test fun thePage() {
        var saved = 0; var restored = 0; var back = 0
        show { BackupScreen({ saved++ }, { restored++ }, 0.dp) { back++ } }
        rule.onNodeWithText("Save settings to a file").assertExists()
        rule.onNodeWithText("Restore from a file").assertExists()
        rule.onNodeWithText(BACKUP_NOTE).assertExists()
        assertEquals("Passwords aren't saved. A backup from Rimelight on your computer restores the settings both apps share.", BACKUP_NOTE)
        rule.onRoot().captureRoboImage("build/screens/15b-backup-page.png")
        rule.onNodeWithText("Save settings to a file").performClick()
        rule.onNodeWithText("Restore from a file").performClick()
        assertEquals(1, saved); assertEquals(1, restored); assertEquals(0, back)
    }

    /** A file that changes three settings and has two it can't use. */
    private fun restore(): SettingsBackup.Restore {
        val file = """
            {"format":"rimelight-settings","version":1,"exportedAt":"2026-12-01T18:30:00Z",
             "from":{"app":"Rimelight","version":"0.6.5","platform":"windows"},
             "shared":{"streaming":{"wifiMaxBitRate":192,"format":"mp3"},"appearance":{"backdrop":"neon"},
                       "playback":{"similarMusic":true,"continueOnOtherDevices":"yes"}},
             "desktop":{"theme":"dark"}}
        """.trimIndent()
        val r = SettingsBackup.parse(file.toByteArray(), Settings(), signedIn = true, bitPerfectAvailable = false)
        return (r as SettingsBackup.Result.Ok).restore
    }

    @Test fun thePreviewListsTheChangesAndCancelChangesNothing() {
        val r = restore()
        val current = Settings()
        var store = current
        var dismissed = 0
        show { RestorePreviewSheet(r, onRestore = { store = r.settings }, onDismiss = { dismissed++ }) }
        rule.mainClock.advanceTimeBy(1_000)
        rule.onNodeWithText(r.question).assertExists()
        assertTrue(r.question.startsWith("Restore settings from Rimelight 0.6.5, "))
        rule.onNodeWithText("3 settings will change.").assertExists()
        rule.onNodeWithText("2 settings in the file couldn't be used.").assertExists()
        r.changes.forEach { rule.onNodeWithText("${it.label}: ${it.from} → ${it.to}").assertExists() }
        // Not onRoot(): Roborazzi takes the sheet's dialog semantics (for TalkBack) for a Dialog window
        // and looks for one; the sheet is in the app's own window, so that window is captured.
        rule.waitForIdle()
        hostView!!.rootView.captureRoboImage("build/screens/15c-restore-preview.png")
        rule.onNodeWithText("Cancel").performClick()
        rule.waitForIdle()
        assertEquals(1, dismissed)
        assertEquals(current, store)
    }

    @Test fun restoreAppliesTheFile() {
        val r = restore()
        var store = Settings()
        show { RestorePreviewSheet(r, onRestore = { store = r.settings }, onDismiss = {}) }
        rule.mainClock.advanceTimeBy(1_000)
        rule.onNodeWithText("Restore").performClick()
        rule.waitForIdle()
        assertEquals(192, store.wifiBitrate)
        assertEquals("mp3", store.format.param)
        assertTrue(store.similarMusic)
    }
}
