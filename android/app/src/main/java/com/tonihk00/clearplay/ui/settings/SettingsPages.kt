package com.tonihk00.clearplay.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.data.LyricsDisplay
import com.tonihk00.clearplay.data.PlaybackSource
import com.tonihk00.clearplay.data.StreamFormat
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.player.AudioPath
import com.tonihk00.clearplay.ui.components.AdaptiveIcon
import com.tonihk00.clearplay.ui.components.Answers
import com.tonihk00.clearplay.ui.components.ChoiceSheet
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.GlassSheet
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.QuestionSheet
import com.tonihk00.clearplay.ui.components.SheetSide
import com.tonihk00.clearplay.ui.components.SheetTitle
import com.tonihk00.clearplay.ui.components.countOf
import com.tonihk00.clearplay.ui.components.summary
import com.tonihk00.clearplay.ui.liquid.LiquidTokens
import com.tonihk00.clearplay.ui.liquid.canBlur
import com.tonihk00.clearplay.ui.liquid.supportsRefraction
import com.tonihk00.clearplay.ui.player.SleepSheet
import com.tonihk00.clearplay.ui.player.sleepLabel
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.widget.WidgetPlacement

/** The pages behind the first Settings screen (1.8.1). Every setting stands on exactly one of them. */
enum class SettingsPage(val route: String, val title: String) {
    Server("settings/server", "Server"),
    Playback("settings/playback", "Playback"),
    BitPerfect("settings/bitperfect", "Bit-perfect USB output"),
    Streaming("settings/streaming", "Streaming and downloads"),
    Library("settings/library", "Library"),
    Appearance("settings/appearance", "Appearance"),
    Storage("settings/storage", "Storage and backup"),
}

@Composable
fun SettingsSubpage(page: SettingsPage, ui: SettingsUi, actions: SettingsActions, bottomPadding: Dp, onBack: () -> Unit) {
    SettingsFrame(page.title, bottomPadding, onBack) {
        when (page) {
            SettingsPage.Server -> ServerPage(ui, actions)
            SettingsPage.Playback -> PlaybackPage(ui, actions)
            SettingsPage.BitPerfect -> BitPerfectPage(ui, actions)
            SettingsPage.Streaming -> StreamingPage(ui, actions)
            SettingsPage.Library -> LibraryPage(ui, actions)
            SettingsPage.Appearance -> AppearancePage(ui, actions)
            SettingsPage.Storage -> StoragePage(ui, actions)
        }
    }
}

// ---------------------------------------------------------------------------------------- Server

@Composable
private fun ServerPage(ui: SettingsUi, actions: SettingsActions) {
    var signOut by rememberSaveable { mutableStateOf(false) }
    var remove by remember { mutableStateOf<ServerConfig?>(null) }
    fun imported(s: ServerConfig?) = s != null && "${s.baseUrl}|${s.user}" in ui.importedFor
    Group(null, if (ui.localMode) "Playing music on this phone. Connect a server for your whole library." else if (ui.servers.size > 1) "Tap a server to switch to it." else null) {
        ui.servers.forEach { srv ->
            ServerRow(srv, ui.active?.let { it.baseUrl == srv.baseUrl && it.user == srv.user } == true, ui.latency, actions) { if (imported(srv)) remove = srv else actions.removeServer(srv) }
            Divider()
        }
        ActionRow(null, "Add a server", "Home, Tailscale or a friend's", opens = true) { actions.addServer() }
    }
    Group(null) {
        if (ui.localMode) ActionRow(null, "Back to sign-in", "Leave phone-only mode") { actions.signOut() }
        else ActionRow(null, "Sign out", ui.active?.let { "${it.user} on ${it.host}" }, danger = true) { signOut = true }
    }
    if (signOut) QuestionSheet("Sign out", "Sign out?", "This server is removed from the app and the queue stops. Downloads stay." + if (imported(ui.active)) " Lyrics you imported for this account are deleted." else "", "Sign out", danger = true, onDismiss = { signOut = false }) {
        signOut = false
        actions.signOut()
    }
    remove?.let { s ->
        QuestionSheet("Remove server", "Remove ${s.host}?", "Lyrics you imported for ${s.user} on this server are deleted, too.", "Remove", danger = true, onDismiss = { remove = null }) {
            remove = null
            actions.removeServer(s)
        }
    }
}

internal val ServerConfig.host get() = baseUrl.removePrefix("http://").removePrefix("https://")

@Composable
private fun ServerRow(srv: ServerConfig, inUse: Boolean, latency: Map<String, Long?>, actions: SettingsActions, onRemove: () -> Unit) {
    val lat = latency[srv.baseUrl]
    val time = when {
        !latency.containsKey(srv.baseUrl) -> ""
        lat == null -> " · checking…"
        lat < 0 -> " · unreachable"
        else -> " · $lat ms"
    }
    Row(
        Modifier.fillMaxWidth().clickable(enabled = !inUse, role = Role.Button) { actions.switchServer(srv) }.heightIn(min = 64.dp).padding(start = 16.dp, end = 6.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(srv.host, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(srv.user + time, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (inUse) Text("In use", style = MaterialTheme.typography.labelMedium, color = Cp.TextSoft, modifier = Modifier.padding(start = 10.dp, end = 10.dp))
        else IconButtonCp(R.drawable.ic_x, "Remove server", onRemove, size = 48.dp, iconSize = 16.dp, tint = Cp.TextSoft)
    }
}

// ---------------------------------------------------------------------------------------- Playback

/** The desktop's wording (Settings → Queue; Last.fm or Deezer since Android 1.6.6 / desktop 0.6.8). */
const val SIMILAR_NOTE =
    "When the last song in the queue starts, Rimelight adds similar songs (from Navidrome's Last.fm or " +
        "Deezer data, or random songs of the same genre when neither is set up)."

const val CONTINUE_NOTE =
    "Saves your queue and position to Navidrome when the song changes or you pause, so Rimelight on your computer " +
        "(or another app such as Symfonium) can continue it. Shuffle library and similar-music refills don't carry over."

@Composable
private fun PlaybackPage(ui: SettingsUi, actions: SettingsActions) {
    val s = ui.settings
    var source by rememberSaveable { mutableStateOf(false) }
    var sleep by rememberSaveable { mutableStateOf(false) }
    var lyrics by rememberSaveable { mutableStateOf(false) }
    Group(null) {
        if (!ui.localMode) {
            ActionRow(null, "Playback source", s.playbackSource.label, opens = true) { source = true }
            Divider()
        }
        ActionRow(null, "Sleep timer", sleepLabel(ui.sleep) ?: "Off", opens = true) { sleep = true }
        Divider()
        ActionRow(null, "Lyrics", s.lyrics.label, opens = true) { lyrics = true }
        Divider()
        ActionRow(null, "Bit-perfect USB output", bitPerfectLine(s.bitPerfect), opens = true) { actions.open(SettingsPage.BitPerfect) }
        Divider()
        SwitchRow("Scrobble plays", "To Navidrome, Last.fm or ListenBrainz", s.scrobble) { v -> actions.update { it.copy(scrobble = v) } }
    }
    if (!ui.localMode) {
        Group(null, CONTINUE_NOTE) {
            SwitchRow("Continue on other devices", null, s.syncQueue) { v -> actions.update { it.copy(syncQueue = v) } }
        }
        Group(null, SIMILAR_NOTE) {
            SwitchRow("Keep playing similar music", null, s.similarMusic) { v -> actions.update { it.copy(similarMusic = v) } }
        }
    }
    if (source) ChoiceSheet("Playback source", PlaybackSource.entries, s.playbackSource, { it.label }, { source = false }, detail = { it.detail }) { v -> actions.update { it.copy(playbackSource = v) } }
    if (lyrics) ChoiceSheet("Lyrics", LyricsDisplay.entries, s.lyrics, { it.label }, { lyrics = false }, below = "How they light up while a song plays", detail = { it.detail }) { v -> actions.update { it.copy(lyrics = v) } }
    if (sleep) SleepSheet(ui.sleep, actions::setSleep) { sleep = false }
}

private fun bitPerfectLine(on: Boolean) = if (!AudioPath.supported) "Needs Android 14 or newer" else if (on) "On" else "Off"

@Composable
private fun BitPerfectPage(ui: SettingsUi, actions: SettingsActions) {
    val s = ui.settings
    val context = androidx.compose.ui.platform.LocalContext.current
    var report by remember { mutableStateOf<String?>(null) }
    Group(null) {
        SwitchRow("Bit-perfect USB output", if (AudioPath.supported) "For USB DACs" else "Needs Android 14 or newer", s.bitPerfect, enabled = AudioPath.supported || s.bitPerfect) { v -> actions.update { it.copy(bitPerfect = v) } }
        if (s.bitPerfect) {
            Divider()
            ActionRow(null, "USB DAC details", "The formats Android reports", opens = true) { report = com.tonihk00.clearplay.player.usbAudioReport(context) }
        }
    }
    Note("Sends each song's exact samples to a USB DAC at the song's own rate, past the Android mixer.")
    Note("Set the volume on the DAC. Other apps' sounds are muted on it while music plays.")
    Note("Phones without bit-perfect support (such as Samsung's) get the next best: Android's mixer is set to each song's rate, so nothing is resampled.")
    if (s.wifiBitrate > 0 || s.mobileBitrate > 0) Note("Bitrate caps are skipped while a DAC is plugged in.")
    if (s.downloadBitrate > 0) Note("Downloads are saved converted (Download quality), so they play bit-perfect only at Original.")
    report?.let { DacReport(it) { report = null } }
}

/** What Android reports for the USB DAC, with a Copy button for bug reports. */
@Composable
private fun DacReport(text: String, onClose: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    GlassSheet("USB DAC details", onClose) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = 14.dp)) {
            SheetTitle("USB DAC details")
            // (The report scrolls, the buttons stay.)
            Text(
                text, Modifier.weight(1f, fill = false).heightIn(max = 380.dp).verticalScroll(rememberScrollState()).padding(horizontal = SheetSide),
                style = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace), color = Cp.TextStrong,
            )
            Box(Modifier.padding(horizontal = SheetSide)) {
                Answers("Copy", onClose, no = "Close") {
                    context.getSystemService(android.content.ClipboardManager::class.java)?.setPrimaryClip(android.content.ClipData.newPlainText("USB DAC details", text))
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------- Streaming and downloads

private val Bitrates = listOf(0, 320, 256, 192, 128, 96)
internal fun bitrateLabel(b: Int) = if (b == 0) "Original" else "$b kbps"

private enum class Quality(val title: String) { Wifi("On Wi-Fi"), Mobile("On mobile data"), Download("Download quality") }

@Composable
private fun StreamingPage(ui: SettingsUi, actions: SettingsActions) {
    val s = ui.settings
    var quality by rememberSaveable { mutableStateOf<Quality?>(null) }
    var format by rememberSaveable { mutableStateOf(false) }
    Group("Streaming", "Only songs above the limit are converted.") {
        ActionRow(null, Quality.Wifi.title, bitrateLabel(s.wifiBitrate), opens = true) { quality = Quality.Wifi }
        Divider()
        ActionRow(null, Quality.Mobile.title, bitrateLabel(s.mobileBitrate), opens = true) { quality = Quality.Mobile }
        if (s.wifiBitrate > 0 || s.mobileBitrate > 0 || s.downloadBitrate > 0) {
            Divider()
            ActionRow(null, "Convert to", s.format.label, opens = true) { format = true }
        }
    }
    Group("Downloads", "Songs you download play without a connection.") {
        ActionRow(null, Quality.Download.title, bitrateLabel(s.downloadBitrate), opens = true) { quality = Quality.Download }
        Divider()
        SwitchRow("Download on Wi-Fi only", null, s.downloadWifiOnly) { v -> actions.update { it.copy(downloadWifiOnly = v) } }
    }
    quality?.let { q ->
        val now = when (q) { Quality.Wifi -> s.wifiBitrate; Quality.Mobile -> s.mobileBitrate; Quality.Download -> s.downloadBitrate }
        ChoiceSheet(q.title, Bitrates, now, ::bitrateLabel, { quality = null }, detail = { if (it == 0) "The file as it is on your server" else null }) { b ->
            actions.update { when (q) { Quality.Wifi -> it.copy(wifiBitrate = b); Quality.Mobile -> it.copy(mobileBitrate = b); Quality.Download -> it.copy(downloadBitrate = b) } }
        }
    }
    if (format) ChoiceSheet("Convert to", StreamFormat.entries, s.format, { it.label }, { format = false }) { f -> actions.update { it.copy(format = f) } }
}

// ---------------------------------------------------------------------------------------- Library

@Composable
private fun LibraryPage(ui: SettingsUi, actions: SettingsActions) {
    if (!ui.localMode && ui.active != null) Group("On your server") {
        ActionRow(null, if (ui.scanning) "Scanning…" else "Scan library", ui.scan ?: "Find new and changed music on the server") { if (!ui.scanning) actions.scanLibrary() }
        if (ui.library != null) {
            Divider()
            ActionRow(null, "Reload library", ui.library) { actions.reloadLibrary() }
        }
    }
    Group("On this phone", "Used when the server can't be reached, or without a server.") {
        SwitchRow("Music on this phone", ui.phoneSongs?.let { countOf(it, "song") + " found" } ?: "Needs access to your music", ui.settings.phoneMusic && ui.phoneSongs != null) { actions.phoneMusic(it) }
    }
}

// ---------------------------------------------------------------------------------------- Appearance

@Composable
private fun AppearancePage(ui: SettingsUi, actions: SettingsActions) {
    val s = ui.settings
    val liquid = s.theme == AppTheme.LiquidGlass
    val note = when {
        !canBlur() -> "Live glass blur needs Android 12 or later."
        liquid && s.liveBlur && !supportsRefraction() -> "This phone can't bend glass, so Liquid Glass shows frosted glass."
        liquid -> "Liquid glass on the bars, pills and menus. Turn off on slower phones."
        else -> "Frosted mini player and tab bar. Turn off on slower phones."
    }
    Group(null, note) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp)) {
            Text("Theme", style = MaterialTheme.typography.titleMedium)
            Row(Modifier.fillMaxWidth().padding(top = 10.dp).selectableGroup(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for (t in AppTheme.entries) ThemeTile(t, t == s.theme, Modifier.weight(1f)) { actions.update { it.copy(theme = t) } }
            }
        }
        Divider()
        SegmentRow("Background", Backdrop.entries, s.backdrop, { it.label }) { b -> actions.update { it.copy(backdrop = b) } }
        if (canBlur()) Divider()
        if (canBlur()) SwitchRow("Live glass blur", null, s.liveBlur) { v -> actions.update { it.copy(liveBlur = v) } }
    }
    Group("Covers") {
        ActionRow(null, "Live covers", s.liveCovers.summary(), opens = true) { actions.openLiveCovers() }
    }
    Group("Home screen") {
        ActionRow(null, "App icon", ui.appIcon.name, opens = true, trailing = { AdaptiveIcon(ui.appIcon.icon, 28.dp) }) { actions.openAppIcon() }
        Divider()
        ActionRow(null, "Widget", WidgetPlacement.summary(ui.widgetsPlaced), opens = true) { actions.openWidget() }
    }
}

/** A theme as a small drawn picture (no live glass) with its name; the one in use has a white edge. */
@Composable
private fun ThemeTile(theme: AppTheme, on: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val shape = RoundedCornerShape(14.dp)
    Column(
        modifier.clip(shape).background(if (on) Color.White.copy(alpha = 0.12f) else Cp.GlassFill).border(if (on) 1.5.dp else 1.dp, if (on) Color.White.copy(alpha = 0.85f) else Cp.GlassStroke, shape)
            .selectable(selected = on, role = Role.RadioButton) { if (!on) onClick() }.padding(6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Box(
            Modifier.fillMaxWidth().height(84.dp).clip(RoundedCornerShape(9.dp)).background(Brush.linearGradient(listOf(Color(0xFF6D4BC4), Color(0xFFB4527E), Color(0xFFD98A4A)))),
            contentAlignment = Alignment.BottomCenter,
        ) {
            // A page's lines, of which the bar at the bottom shows its own glass.
            Column(Modifier.fillMaxWidth().padding(10.dp).align(Alignment.TopStart), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Box(Modifier.size(width = 46.dp, height = 6.dp).clip(CircleShape).background(Color.White.copy(alpha = .85f)))
                Box(Modifier.size(width = 72.dp, height = 5.dp).clip(CircleShape).background(Color.White.copy(alpha = .45f)))
            }
            val bar = RoundedCornerShape(if (theme == AppTheme.LiquidGlass) 13.dp else 8.dp)
            Row(
                Modifier.fillMaxWidth().padding(8.dp).height(28.dp).clip(bar).then(
                    if (theme == AppTheme.LiquidGlass) Modifier.background(Brush.verticalGradient(listOf(Color.White.copy(alpha = .30f), Color.White.copy(alpha = .06f), Color.White.copy(alpha = .16f)))).border(1.dp, LiquidTokens.rim, bar)
                    else Modifier.background(Color(0xFF3A2C46).copy(alpha = .78f)).background(Cp.GlassFillStrong).border(1.dp, Color.White.copy(alpha = .14f), bar),
                ).padding(horizontal = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(16.dp).clip(RoundedCornerShape(5.dp)).background(Color.White.copy(alpha = .55f)))
                Box(Modifier.padding(start = 7.dp).weight(1f).height(4.dp).clip(CircleShape).background(Color.White.copy(alpha = .75f)))
                CpIcon(R.drawable.ic_play_filled, Modifier.padding(start = 8.dp), size = 12.dp, tint = Color.White)
            }
        }
        Text(theme.label, Modifier.padding(top = 8.dp, bottom = 4.dp), style = MaterialTheme.typography.labelLarge, color = if (on) Cp.TextStrong else Cp.TextSoft, textAlign = TextAlign.Center)
    }
}

// ---------------------------------------------------------------------------------------- Storage and backup

@Composable
private fun StoragePage(ui: SettingsUi, actions: SettingsActions) {
    var removeAll by rememberSaveable { mutableStateOf(false) }
    Group(null) {
        InfoRow("Downloads", "${countOf(ui.downloadCount, "song")} · ${formatBytes(ui.downloadBytes)}")
        if (ui.downloadCount > 0) {
            Divider()
            ActionRow(null, "Remove all downloads", null, danger = true) { removeAll = true }
        }
    }
    Group(null) { InfoRow("Cover cache", formatBytes(ui.imageCacheBytes)) { SmallButton("Clear") { actions.clearImageCache() } } }
    Group(null) { ActionRow(null, "Back up and restore", "Save your settings to a file", opens = true) { actions.openBackup() } }
    if (removeAll) QuestionSheet(
        "Remove all downloads", "Remove all downloads?", "${countOf(ui.downloadCount, "song")} (${formatBytes(ui.downloadBytes)}) will be deleted from this phone. They stay on your server.",
        "Remove", danger = true, onDismiss = { removeAll = false },
    ) {
        removeAll = false
        actions.removeAllDownloads()
    }
}
