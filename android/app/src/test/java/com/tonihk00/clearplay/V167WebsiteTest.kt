package com.tonihk00.clearplay

import android.content.Intent
import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureScreenRoboImage
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.LocalSheetHost
import com.tonihk00.clearplay.ui.components.SheetHost
import com.tonihk00.clearplay.ui.settings.GITHUB_URL
import com.tonihk00.clearplay.ui.settings.SettingsActions
import com.tonihk00.clearplay.ui.settings.SettingsScreen
import com.tonihk00.clearplay.ui.settings.SettingsUi
import com.tonihk00.clearplay.ui.settings.WEBSITE_URL
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * 1.6.7 §7: About has a Website button (primary pill, right after View on GitHub) that opens the
 * desktop app's website, like the desktop's Settings → About.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V167WebsiteTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val ui = SettingsUi(
        servers = listOf(com.tonihk00.clearplay.data.api.ServerConfig("http://192.168.1.10:4533", "toni", "t", "s")),
        active = com.tonihk00.clearplay.data.api.ServerConfig("http://192.168.1.10:4533", "toni", "t", "s"),
        version = "1.6.7", versionCode = 67, serverVersion = "Navidrome 0.64.2 (10114574)",
        licence = "MIT licence · Copyright (c) 2026 Victor Alves",
    )

    private fun openAbout() {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalActions provides NoActions) {
                    val haze = rememberHazeState()
                    val host = remember { SheetHost() }.also { it.haze = haze }
                    CompositionLocalProvider(LocalSheetHost provides host) {
                        Box(Modifier.fillMaxSize()) {
                            Box(Modifier.fillMaxSize().hazeSource(haze)) { SettingsScreen(ui, object : SettingsActions {}, 24.dp) }
                            host.Overlay()
                        }
                    }
                }
            }
        }
        rule.mainClock.advanceTimeBy(1_000); rule.waitForIdle()
        rule.onNodeWithText("About Rimelight").performScrollTo().performClick()
        rule.mainClock.advanceTimeBy(1_500); rule.waitForIdle()
        rule.waitUntil(5_000) { rule.onAllNodesWithText("Website").fetchSemanticsNodes().isNotEmpty() }
    }

    private fun desktopUrl(ts: String): String? = Regex("""export const websiteUrl = '([^']+)'""").find(ts)?.groupValues?.get(1)

    @Test fun theUrlIsTheDesktopsWebsiteUrl() {
        // The desktop's src/utils/appName.ts (main), copied unchanged into the test resources.
        val copy = javaClass.classLoader!!.getResource("desktop-appName.ts")!!.readText()
        assertEquals(desktopUrl(copy), WEBSITE_URL)
        // And the checkout's own copy, when this branch has a desktop that defines it.
        val repo = File("../../src/utils/appName.ts").takeIf { it.isFile } ?: File("../src/utils/appName.ts").takeIf { it.isFile }
        repo?.readText()?.let(::desktopUrl)?.let { assertEquals(it, WEBSITE_URL) }
        assertTrue(WEBSITE_URL.startsWith("https://") && WEBSITE_URL != GITHUB_URL)
    }

    @Test fun websiteComesRightAfterGitHubAndOpensTheSite() {
        openAbout()
        captureScreenRoboImage("build/screens/v167-about-website.png")
        fun top(t: String) = rule.onNodeWithText(t).fetchSemanticsNode().boundsInRoot.top
        val order = listOf("View on GitHub", "Website", "Copy debug info", "Share widget log").map { it to top(it) }
        assertEquals(order.toString(), order.sortedBy { it.second }.map { it.first }, order.map { it.first })
        rule.onNodeWithText("Website").performClick()
        rule.mainClock.advanceTimeBy(500); rule.waitForIdle()
        val started = shadowOf(rule.activity.application).nextStartedActivity
        assertNotNull("an activity was started", started)
        assertEquals(Intent.ACTION_VIEW, started.action)
        assertEquals(WEBSITE_URL, started.data?.toString())
        assertTrue("new task", started.flags and Intent.FLAG_ACTIVITY_NEW_TASK != 0)
    }

    @Test fun noBrowserNoCrash() {
        openAbout()
        // Robolectric then throws ActivityNotFoundException for an intent nothing handles, as a phone does.
        shadowOf(rule.activity.application).checkActivities(true)
        val direct = runCatching { rule.activity.startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(WEBSITE_URL))) }
        assertTrue("without a browser, starting the intent throws (${direct.exceptionOrNull()})", direct.exceptionOrNull() is android.content.ActivityNotFoundException)
        rule.onNodeWithText("Website").performClick()
        rule.mainClock.advanceTimeBy(500); rule.waitForIdle()
        assertTrue("About still open", rule.onAllNodesWithText("Copy debug info").fetchSemanticsNodes().isNotEmpty())
    }
}
