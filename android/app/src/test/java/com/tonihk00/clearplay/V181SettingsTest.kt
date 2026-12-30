package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.data.PlaybackSource
import com.tonihk00.clearplay.data.Settings
import com.tonihk00.clearplay.data.StreamFormat
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.components.LocalSheetHost
import com.tonihk00.clearplay.ui.components.SheetHost
import com.tonihk00.clearplay.ui.liquid.blurs
import com.tonihk00.clearplay.ui.liquid.canBlur
import com.tonihk00.clearplay.ui.settings.SettingsActions
import com.tonihk00.clearplay.ui.settings.SettingsLines
import com.tonihk00.clearplay.ui.settings.SettingsPage
import com.tonihk00.clearplay.ui.settings.SettingsScreen
import com.tonihk00.clearplay.ui.settings.SettingsSubpage
import com.tonihk00.clearplay.ui.settings.SettingsUi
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

/** 1.8.1: Settings is a short first screen and seven pages; no setting is lost, each has one place and writes what it always wrote. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V181SettingsTest {
    @get:Rule val rule = createComposeRule()

    private val home = ServerConfig("http://192.168.1.10:4533", "toni", "t", "s")
    private val away = ServerConfig("http://music.tailnet.ts.net:4533", "toni", "t", "s")
    private var ui by mutableStateOf(SettingsUi(
        servers = listOf(home, away), active = home, latency = mapOf(home.baseUrl to 12L, away.baseUrl to -1L), settings = Settings(),
        downloadCount = 18, downloadBytes = 142L shl 20, imageCacheBytes = 23L shl 20, version = "1.8.1", library = "1 242 songs listed on this phone", phoneSongs = 3,
    ))
    private var page by mutableStateOf<SettingsPage?>(null)
    private val did = ArrayList<String>()
    private val actions = object : SettingsActions {
        override fun open(page: SettingsPage) { did += "open $page" }
        override fun update(change: (Settings) -> Settings) { ui = ui.copy(settings = change(ui.settings)) }
        override fun signOut() { did += "signOut" }
        override fun addServer() { did += "addServer" }
        override fun switchServer(s: ServerConfig) { did += "switch ${s.baseUrl}" }
        override fun removeServer(s: ServerConfig) { did += "remove ${s.baseUrl}" }
        override fun removeAllDownloads() { did += "removeAll" }
        override fun clearImageCache() { did += "clear" }
        override fun scanLibrary() { did += "scan" }
        override fun reloadLibrary() { did += "reload" }
        override fun phoneMusic(on: Boolean) { did += "phone $on" }
        override fun setSleep(minutes: Int?, endOfSong: Boolean) { did += "sleep $minutes $endOfSong" }
        override fun openLiveCovers() { did += "live" }
        override fun openBackup() { did += "backup" }
        override fun openAppIcon() { did += "icon" }
        override fun openWidget() { did += "widget" }
        override fun openHistory() { did += "history" }
    }

    private fun show(first: SettingsPage?, bottom: Int = 0) {
        page = first
        val host = SheetHost()
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalActions provides NoActions, LocalSheetHost provides host) {
                    Box(Modifier.fillMaxSize()) {
                        val p = page
                        if (p == null) SettingsScreen(ui, actions, bottom.dp) else androidx.compose.runtime.key(p) { SettingsSubpage(p, ui, actions, bottom.dp) { did += "back" } }
                        host.Overlay()
                    }
                }
            }
        }
        rule.waitForIdle()
    }

    private fun go(p: SettingsPage?) { rule.runOnIdle { page = p }; rule.waitForIdle() }
    private fun count(text: String) = rule.onAllNodesWithText(text).fetchSemanticsNodes().size
    private fun tap(text: String) { rule.onNode(hasText(text) and hasClickAction()).performClick(); rule.waitForIdle() }

    @Test fun theFirstScreenNeedsNoScrolling() {
        // 170 dp: a song in the mini player over the tab bar.
        show(null, bottom = 170)
        val range = rule.onNode(hasScrollAction()).fetchSemanticsNode().config[androidx.compose.ui.semantics.SemanticsProperties.VerticalScrollAxisRange]
        assertEquals("nothing to scroll", 0f, range.maxValue(), 0f)
        for (p in SettingsPage.entries.filter { it != SettingsPage.BitPerfect }) tap(p.title)
        tap("Version history"); assertEquals("history", did.removeAt(did.lastIndex))
        assertEquals(SettingsPage.entries.filter { it != SettingsPage.BitPerfect }.map { "open $it" }, did)
        for (t in listOf("Connected · 12 ms", "Source: Auto", "Original quality", "1 242 songs listed on this phone", "Glass · Balanced", "165 MB used", "Version 1.8.1")) assertEquals(t, 1, count(t))
    }

    @Test fun everySettingStandsOnExactlyOnePage() {
        ui = ui.copy(settings = Settings(mobileBitrate = 192, bitPerfect = true))
        show(SettingsPage.Server)
        val all = listOf(
            "Add a server", "Sign out", "Scan library", "Reload library", "Music on this phone", "On Wi-Fi", "On mobile data", "Convert to", "Download quality",
            "Download on Wi-Fi only", "Downloads", "Remove all downloads", "Playback source", "Lyrics", "USB DAC details", "Sleep timer", "Scrobble plays",
            "Continue on other devices", "Keep playing similar music", "Theme", "Background", "Live glass blur", "Live covers", "App icon", "Widget", "Cover cache", "Back up and restore",
        )
        val found = all.associateWith { ArrayList<SettingsPage>() }
        for (p in SettingsPage.entries) { go(p); for (t in all) if (rule.onAllNodesWithText(t).fetchSemanticsNodes().isNotEmpty()) found.getValue(t) += p }
        for ((t, on) in found) assertEquals("$t is on $on", 1, on.size)
        go(SettingsPage.BitPerfect)
        assertEquals("its title and its switch", 2, count("Bit-perfect USB output"))
    }

    @Test fun rowsAreAsHighAsTheirLinesAndNothingElse() {
        show(null)
        val density = rule.density.density
        val seen = HashMap<Boolean, MutableSet<Int>>()
        for (p in listOf<SettingsPage?>(null) + SettingsPage.entries) {
            go(p)
            for (n in rule.onAllNodes(hasClickAction()).fetchSemanticsNodes()) {
                val texts = n.config.getOrElseNullable(androidx.compose.ui.semantics.SemanticsProperties.Text) { null }.orEmpty()
                val b = n.boundsInRoot
                if (b.width < 300 * density) continue
                seen.getOrPut(texts.size > 1) { sortedSetOf() } += Math.round(b.height / density)
            }
        }
        assertEquals("a title", setOf(56), seen[false])
        assertEquals("a title and a line", setOf(64), seen[true])
    }

    @Test fun eachChoiceWritesWhatItAlwaysWrote() {
        show(SettingsPage.Streaming)
        tap("On Wi-Fi"); tap("320 kbps")
        assertEquals(Settings(wifiBitrate = 320), ui.settings)
        assertEquals("the sheet closed", 0, count("96 kbps"))
        tap("On mobile data"); tap("128 kbps")
        tap("Download quality"); tap("256 kbps")
        tap("Convert to"); tap("MP3")
        tap("Download on Wi-Fi only")
        val streaming = Settings(wifiBitrate = 320, mobileBitrate = 128, downloadBitrate = 256, format = StreamFormat.Mp3).let { it.copy(downloadWifiOnly = !it.downloadWifiOnly) }
        assertEquals(streaming, ui.settings)
        assertEquals("Wi-Fi 320 · Mobile 128", SettingsLines.streaming(ui.settings))

        go(SettingsPage.Playback)
        tap("Playback source"); rule.onNodeWithText("Downloaded songs always play from this phone", substring = true).performClick(); rule.waitForIdle()
        for (t in listOf("Scrobble plays", "Continue on other devices", "Keep playing similar music")) { rule.onNodeWithText(t).performScrollTo(); tap(t) }
        val d = streaming
        assertEquals(d.copy(playbackSource = PlaybackSource.Downloads, scrobble = !d.scrobble, syncQueue = !d.syncQueue, similarMusic = !d.similarMusic), ui.settings)
        // 1.8.2: word by word where there are times for words, or whole lines.
        val lines = ui.settings
        tap("Lyrics"); rule.onNodeWithText("Lines").performClick(); rule.waitForIdle()
        assertEquals(lines.copy(lyrics = com.tonihk00.clearplay.data.LyricsDisplay.Lines), ui.settings)
        tap("Sleep timer"); rule.onNodeWithContentDescription("45 minutes").performClick(); rule.waitForIdle()
        assertEquals(listOf("sleep 45 false"), did)

        go(SettingsPage.Appearance)
        val before = ui.settings
        tap("Dim"); tap("Live glass blur")
        assertEquals(before.copy(backdrop = Backdrop.Dim, liveBlur = !before.liveBlur), ui.settings)
    }

    /** Android 8 to 11 can't blur: no switch that does nothing, the solid glass, and the choice is kept for a newer Android. */
    @Test fun aPhoneThatCantBlurSaysSo() {
        val sdk = android.os.Build.VERSION.SDK_INT
        assertTrue(Settings(liveBlur = true).blurs()); assertFalse(Settings(liveBlur = false).blurs()); assertTrue(canBlur(31)); assertFalse(canBlur(30))
        try {
            org.robolectric.util.ReflectionHelpers.setStaticField(android.os.Build.VERSION::class.java, "SDK_INT", 30)
            assertFalse(Settings(liveBlur = true).blurs())
            show(SettingsPage.Appearance)
            assertEquals(0, count("Live glass blur")); assertEquals(1, count("Live glass blur needs Android 12 or later."))
            tap("Liquid Glass"); assertEquals(1, count("Live glass blur needs Android 12 or later."))
            assertEquals(Settings().copy(theme = AppTheme.LiquidGlass), ui.settings)
        } finally { org.robolectric.util.ReflectionHelpers.setStaticField(android.os.Build.VERSION::class.java, "SDK_INT", sdk) }
    }

    @Test fun whatCantBeUndoneAsksFirst() {
        show(SettingsPage.Server)
        tap("Sign out")
        assertTrue(did.isEmpty()); assertEquals(1, count("Sign out?"))
        tap("Cancel")
        assertTrue("nothing happened", did.isEmpty()); assertEquals(0, count("Sign out?"))
        tap("Sign out")
        val yes = rule.onAllNodes(hasText("Sign out") and hasClickAction()); val nodes = yes.fetchSemanticsNodes()
        yes[nodes.indices.maxBy { nodes[it].boundsInRoot.top }].performClick(); rule.waitForIdle()
        assertEquals(listOf("signOut"), did)
        go(SettingsPage.Storage)
        tap("Remove all downloads"); assertEquals(listOf("signOut"), did)
        tap("Remove"); assertEquals(listOf("signOut", "removeAll"), did)
        tap("Clear"); assertEquals("clear", did.last())
    }

    @Test fun serversAreSwitchedAndRemoved() {
        show(SettingsPage.Server)
        assertEquals(1, count("toni · 12 ms")); assertEquals(1, count("toni · unreachable")); assertEquals(1, count("In use"))
        tap("music.tailnet.ts.net:4533"); rule.onNodeWithContentDescription("Remove server").performClick(); rule.waitForIdle(); tap("Add a server")
        assertEquals(listOf("switch ${away.baseUrl}", "remove ${away.baseUrl}", "addServer"), did)
    }

    @Test fun withoutAServerOnlyWhatWorksIsShown() {
        ui = SettingsUi(localMode = true, settings = Settings(), version = "1.8.1")
        show(null)
        assertEquals(1, count("Phone only"))
        val gone = listOf("Sign out", "Scan library", "Reload library", "Playback source", "Continue on other devices", "Keep playing similar music")
        for (p in SettingsPage.entries) { go(p); for (t in gone) assertEquals("$t on $p", 0, count(t)) }
        go(SettingsPage.Server); tap("Back to sign-in"); tap("Add a server")
        assertEquals(listOf("signOut", "addServer"), did)
        go(SettingsPage.Library); tap("Music on this phone"); assertEquals("phone true", did.last())
    }

    @Test fun theLinesSayWhatIsSetNow() {
        assertEquals("Can't be reached", SettingsLines.server(ui.copy(latency = mapOf(home.baseUrl to -1L))))
        assertEquals("192.168.1.10:4533", SettingsLines.server(ui.copy(latency = mapOf(home.baseUrl to null))))
        assertEquals("Wi-Fi original · Mobile 96", SettingsLines.streaming(Settings(mobileBitrate = 96)))
    }
}
