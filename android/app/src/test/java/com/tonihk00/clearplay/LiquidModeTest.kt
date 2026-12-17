package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.Settings
import com.tonihk00.clearplay.data.SettingsBackup
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.canRefract
import com.tonihk00.clearplay.ui.liquid.liquidMode
import org.junit.Assert.assertEquals
import org.junit.Test

class LiquidModeTest {
    @Test fun hardwareAndLiveBlurAreBothRequired() {
        assertEquals(AppTheme.Glass, Settings().theme)
        for (api in listOf(26, 31, 32, 33, 37)) {
            for (hardware in listOf(false, true)) {
                val capable = canRefract(api, hardware)
                assertEquals(api >= 33 && hardware, capable)
                for (blur in listOf(false, true)) {
                    assertEquals(LiquidMode.Off, liquidMode(AppTheme.Glass, blur, capable))
                    val expected = if (api >= 33 && hardware && blur) LiquidMode.Full else LiquidMode.Frosted
                    assertEquals(expected, liquidMode(AppTheme.LiquidGlass, blur, capable))
                }
            }
        }
    }

    @Test fun previewAndBackupAreAndroidOnly() {
        val glass = Settings()
        val liquid = glass.copy(theme = AppTheme.LiquidGlass)
        val change = SettingsBackup.Change("android.appearance.theme", "Theme", "Glass", "Liquid Glass")
        assertEquals(listOf(change), SettingsBackup.changes(glass, liquid))
        for (theme in AppTheme.entries) {
            val file = SettingsBackup.export(glass.copy(theme = theme), null, "1.7.0", "2026-12-17T00:00:00Z")
            val current = if (theme == AppTheme.Glass) liquid else glass
            val result = SettingsBackup.parse(file.encodeToByteArray(), current, true, true) as SettingsBackup.Result.Ok
            assertEquals(glass.copy(theme = theme), result.restore.settings)
            assertEquals(0, result.restore.skipped)
            assertEquals("android.appearance.theme", result.restore.changes.single().key)
        }
        val desktop = """{"format":"rimelight-settings","version":1,"desktop":{"appearance":{"theme":"liquid-glass"}}}"""
        val parsed = SettingsBackup.parse(desktop.encodeToByteArray(), glass, true, true) as SettingsBackup.Result.Ok
        assertEquals(glass, parsed.restore.settings)
        assertEquals(0, parsed.restore.skipped)
    }
}
