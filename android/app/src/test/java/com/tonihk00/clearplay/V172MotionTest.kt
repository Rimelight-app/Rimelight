package com.tonihk00.clearplay

import android.provider.Settings
import androidx.compose.material3.Text
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LiquidTheme
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** 1.7.2 (M0): "Remove animations" is followed while the app runs. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V172MotionTest {
    @get:Rule val rule = createComposeRule()
    private val resolver get() = RuntimeEnvironment.getApplication().contentResolver

    private fun scale(x: Float) {
        Settings.Global.putFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, x)
        resolver.notifyChange(Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE), null)
        rule.waitForIdle()
    }

    @After fun back() { Settings.Global.putFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) }

    @Test fun theSettingIsFollowedWhileRunning() {
        scale(1f)
        rule.setContent { ClearPlayTheme { Text(if (LocalReduceMotion.current) "reduced" else "moving") } }
        rule.onNodeWithText("moving").assertIsDisplayed()
        scale(0f)
        rule.onNodeWithText("reduced").assertIsDisplayed()
        scale(.5f)
        rule.onNodeWithText("moving").assertIsDisplayed()
    }

    @Test fun withoutMotionTheThemeChangesInOneStep() {
        var theme by mutableStateOf(AppTheme.Glass)
        rule.mainClock.autoAdvance = false
        rule.setContent { ClearPlayTheme(reduceMotion = true) { LiquidTheme(theme, true) { Text(if (LocalLiquidMode.current == LiquidMode.Off) "glass" else "liquid") } } }
        rule.onNodeWithText("glass").assertIsDisplayed()
        rule.runOnUiThread { theme = AppTheme.LiquidGlass; androidx.compose.runtime.snapshots.Snapshot.sendApplyNotifications() }
        repeat(3) { rule.mainClock.advanceTimeByFrame() }
        rule.onNodeWithText("liquid").assertIsDisplayed()
    }
}
