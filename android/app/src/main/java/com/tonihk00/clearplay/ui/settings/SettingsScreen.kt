package com.tonihk00.clearplay.ui.settings

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.ui.liquid.supportsRefraction
import com.tonihk00.clearplay.data.Settings
import com.tonihk00.clearplay.data.LiveCoverSettings
import com.tonihk00.clearplay.ui.components.summary
import com.tonihk00.clearplay.data.StreamFormat
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.SectionLabel
import com.tonihk00.clearplay.ui.components.glassPanel
import com.tonihk00.clearplay.ui.player.SleepSheet
import com.tonihk00.clearplay.ui.player.sleepLabel
import com.tonihk00.clearplay.ui.theme.Cp

/** Everything the settings page shows; built by the app, faked in screenshot tests. */
data class SettingsUi(
    /** The app icon in use (Settings → Appearance → App icon). */
    val appIcon: com.tonihk00.clearplay.icon.IconPreset = com.tonihk00.clearplay.icon.IconPresets.byId(null),
    /** Rimelight widgets on the home screen (Settings → Appearance → Widget's summary). */
    val widgetsPlaced: Int = 0,
    val servers: List<ServerConfig> = emptyList(),
    val active: ServerConfig? = null,
    /** Round-trip time per server URL in ms; null while measuring, -1 when unreachable. */
    val latency: Map<String, Long?> = emptyMap(),
    val settings: Settings = Settings(),
    val downloadCount: Int = 0,
    val downloadBytes: Long = 0,
    val imageCacheBytes: Long = 0,
    val sleep: PlayerConnection.Sleep? = null,
    val version: String = "",
    /** Build number shown in About. */
    val versionCode: Long = 0,
    /** "Navidrome 0.64.2 (…)" while connected; null offline. */
    val serverVersion: String? = null,
    /** Summary of the bundled app licence, for About. */
    val licence: String? = null,
    /** Songs found on the phone, or null without permission. */
    val phoneSongs: Int? = null,
    /** Signed in with "Use music on this phone" (no server). */
    val localMode: Boolean = false,
    /** Library scan line ("Scanning… 1 204 items", "Last scan: …"), or null before the first check. */
    val scan: String? = null,
    val scanning: Boolean = false,
    /** Reload library's line ([libraryLine]); null: no such row (no server). */
    val library: String? = null,
)

/** What Settings says about the library kept on this phone, and how reading it goes. */
fun libraryLine(
    progress: com.tonihk00.clearplay.data.library.LibrarySync.Progress,
    /** How many songs are stored; null: nothing yet. */
    songs: Int?,
    online: Boolean,
): String {
    fun n(i: Int) = "%,d".format(java.util.Locale.ROOT, i).replace(',', ' ')
    return when (progress) {
        is com.tonihk00.clearplay.data.library.LibrarySync.Progress.Reading ->
            if (progress.of > 0) "Reading… ${n(progress.songs)} of ${n(progress.of)} songs" else "Reading…"
        com.tonihk00.clearplay.data.library.LibrarySync.Progress.ServerScans -> "Waiting until the server has finished its scan"
        com.tonihk00.clearplay.data.library.LibrarySync.Progress.WaitsForWifi -> "Waiting for Wi-Fi. Tap to load it now"
        com.tonihk00.clearplay.data.library.LibrarySync.Progress.Failed -> "Couldn't read the library. Tap to try again"
        else -> when {
            songs != null -> "${n(songs)} song${if (songs == 1) "" else "s"} listed on this phone"
            online -> "Read it from the server again"
            else -> "Needs your server"
        }
    }
}

interface SettingsActions {
    fun switchServer(s: ServerConfig) {}
    fun removeServer(s: ServerConfig) {}
    fun addServer() {}
    fun signOut() {}
    fun update(change: (Settings) -> Settings) {}
    fun removeAllDownloads() {}
    fun clearImageCache() {}
    fun setSleep(minutes: Int?, endOfSong: Boolean) {}
    fun phoneMusic(on: Boolean) {}
    fun scanLibrary() {}
    /** Reads everything from the server again. */
    fun reloadLibrary() {}
    /** Settings → Live covers (its own page). */
    fun openLiveCovers() {}
    /** Settings → Back up and restore (its own page). */
    fun openBackup() {}
    /** Settings → Appearance → App icon (its own page). */
    fun openAppIcon() {}
    /** Settings → Appearance → Widget (its own page). */
    fun openWidget() {}
}

private val Bitrates = listOf(0, 320, 256, 192, 128, 96)
private fun bitrateLabel(b: Int) = if (b == 0) "Original" else "$b"

fun formatBytes(b: Long): String = when {
    b >= 1L shl 30 -> "%.1f GB".format(b / (1L shl 30).toDouble())
    b >= 1L shl 20 -> "%.0f MB".format(b / (1L shl 20).toDouble())
    b > 0 -> "%.0f KB".format(b / 1024.0)
    else -> "0 MB"
}

@Composable
fun SettingsScreen(ui: SettingsUi, actions: SettingsActions, bottomPadding: Dp) {
    var confirmRemoveAll by remember { mutableStateOf(false) }
    var confirmSignOut by remember { mutableStateOf(false) }
    var sleepSheet by remember { mutableStateOf(false) }
    var dacReport by remember { mutableStateOf<String?>(null) }
    var aboutOpen by remember { mutableStateOf(false) }
    val context = androidx.compose.ui.platform.LocalContext.current
    val s = ui.settings

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState())
            .statusBarsPadding().padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = bottomPadding + 16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text("Settings", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 4.dp, bottom = 6.dp))

        // Servers ---------------------------------------------------------------
        Group("Servers", if (ui.localMode) "Playing music on this phone. Connect a server for your whole library." else "Your Navidrome addresses. Tap one to switch.") {
            ui.servers.forEach { srv ->
                val isActive = ui.active?.let { it.baseUrl == srv.baseUrl && it.user == srv.user } == true
                Row(
                    Modifier.fillMaxWidth().clickable(enabled = !isActive) { actions.switchServer(srv) }.padding(start = 16.dp, end = 6.dp, top = 10.dp, bottom = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CpIcon(R.drawable.ic_server, size = 20.dp, tint = if (isActive) Cp.TextStrong else Cp.TextFaint)
                    Column(Modifier.weight(1f).padding(start = 14.dp)) {
                        Text(srv.baseUrl.removePrefix("http://").removePrefix("https://"), style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        val lat = ui.latency[srv.baseUrl]
                        val latText = when {
                            !ui.latency.containsKey(srv.baseUrl) -> ""
                            lat == null -> " · checking…"
                            lat < 0 -> " · unreachable"
                            else -> " · $lat ms"
                        }
                        Text(srv.user + latText, style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint)
                    }
                    if (isActive) {
                        Text("In use", style = MaterialTheme.typography.labelMedium, color = Cp.TextSoft, modifier = Modifier.padding(end = 10.dp))
                    } else {
                        IconButtonCp(R.drawable.ic_x, "Remove server", { actions.removeServer(srv) }, size = 36.dp, iconSize = 16.dp, tint = Cp.TextFaint)
                    }
                }
                Divider()
            }
            if (!ui.localMode && ui.active != null) {
                ActionRow(
                    R.drawable.ic_refresh_cw, if (ui.scanning) "Scanning…" else "Scan library",
                    ui.scan ?: "Find new and changed music on the server",
                ) { if (!ui.scanning) actions.scanLibrary() }
                Divider()
                if (ui.library != null) {
                    ActionRow(R.drawable.ic_library, "Reload library", ui.library) { actions.reloadLibrary() }
                    Divider()
                }
            }
            ActionRow(R.drawable.ic_plus, "Add a server", "Home, Tailscale or a friend's") { actions.addServer() }
            Divider()
            if (ui.localMode) {
                ActionRow(R.drawable.ic_x, "Back to sign-in", "Leave phone-only mode") { actions.signOut() }
            } else {
                ActionRow(R.drawable.ic_x, "Sign out", ui.active?.let { "${it.user} on ${it.baseUrl.removePrefix("http://").removePrefix("https://")}" }) { confirmSignOut = true }
            }
        }

        // Library ---------------------------------------------------------------
        Group("Library", "Used when the server can't be reached, or without a server.") {
            SwitchRow(
                R.drawable.ic_smartphone, "Music on this phone",
                when (ui.phoneSongs) {
                    null -> "Allow access to show your phone's music"
                    else -> "${ui.phoneSongs} song${if (ui.phoneSongs == 1) "" else "s"} found"
                },
                s.phoneMusic && ui.phoneSongs != null,
            ) { actions.phoneMusic(it) }
        }

        // Streaming -------------------------------------------------------------
        Group("Streaming", "Cap the bitrate to save mobile data. Only songs above the cap are converted.") {
            ChoiceRow(R.drawable.ic_wifi, "On Wi-Fi", Bitrates, s.wifiBitrate, ::bitrateLabel) { b -> actions.update { it.copy(wifiBitrate = b) } }
            Divider()
            ChoiceRow(R.drawable.ic_signal, "On mobile data", Bitrates, s.mobileBitrate, ::bitrateLabel) { b -> actions.update { it.copy(mobileBitrate = b) } }
            if (s.wifiBitrate > 0 || s.mobileBitrate > 0 || s.downloadBitrate > 0) {
                Divider()
                ChoiceRow(R.drawable.ic_sliders_horizontal, "Convert to", StreamFormat.entries, s.format, { it.label }) { f -> actions.update { it.copy(format = f) } }
            }
        }

        // Downloads -------------------------------------------------------------
        Group("Downloads", "Songs you download play without a connection.") {
            ChoiceRow(R.drawable.ic_download, "Download quality", Bitrates, s.downloadBitrate, ::bitrateLabel) { b -> actions.update { it.copy(downloadBitrate = b) } }
            Divider()
            SwitchRow(R.drawable.ic_wifi, "Download on Wi-Fi only", "Waits for Wi-Fi before downloading", s.downloadWifiOnly) { v -> actions.update { it.copy(downloadWifiOnly = v) } }
            Divider()
            InfoRow(R.drawable.ic_hard_drive, "Storage used", "${ui.downloadCount} song${if (ui.downloadCount == 1) "" else "s"} · ${formatBytes(ui.downloadBytes)}")
            if (ui.downloadCount > 0) {
                Divider()
                ActionRow(R.drawable.ic_trash_2, "Remove all downloads", null, danger = true) { confirmRemoveAll = true }
            }
        }

        // Player ----------------------------------------------------------------
        Group("Player", null) {
            if (!ui.localMode) {
                ChoiceRow(
                    R.drawable.ic_server, "Playback source", com.tonihk00.clearplay.data.PlaybackSource.entries, s.playbackSource, { it.label },
                    note = s.playbackSource.detail,
                ) { v -> actions.update { it.copy(playbackSource = v) } }
                Divider()
            }
            val bitPerfectNote = when {
                !com.tonihk00.clearplay.player.AudioPath.supported -> "Needs Android 14 or newer"
                else -> "For USB DACs: sends each song's exact samples at its own rate, past the Android mixer. " +
                    "Set the volume on the DAC; other apps' sounds are muted on it while music plays. " +
                    "Phones without bit-perfect support (e.g. Samsung) get the next best: Android's mixer is set to each song's rate, so nothing is resampled." +
                    (if (s.wifiBitrate > 0 || s.mobileBitrate > 0) " Bitrate caps are skipped while a DAC is plugged in." else "") +
                    (if (s.downloadBitrate > 0) " Downloads are saved converted (Download quality), so they play bit-perfect only at Original." else "")
            }
            SwitchRow(
                R.drawable.ic_audio_lines, "Bit-perfect USB output", bitPerfectNote, s.bitPerfect,
                enabled = com.tonihk00.clearplay.player.AudioPath.supported || s.bitPerfect,
            ) { v -> actions.update { it.copy(bitPerfect = v) } }
            Divider()
            if (s.bitPerfect) {
                ActionRow(R.drawable.ic_info, "USB DAC details", "The formats Android reports for your DAC") {
                    dacReport = com.tonihk00.clearplay.player.usbAudioReport(context)
                }
                Divider()
            }
            ActionRow(R.drawable.ic_moon, "Sleep timer", sleepLabel(ui.sleep) ?: "Off") { sleepSheet = true }
            Divider()
            SwitchRow(R.drawable.ic_activity, "Scrobble plays", "Send plays to Navidrome (and on to Last.fm or ListenBrainz)", s.scrobble) { v -> actions.update { it.copy(scrobble = v) } }
            if (!ui.localMode) {
                Divider()
                SwitchRow(R.drawable.ic_signal, "Continue on other devices", CONTINUE_NOTE, s.syncQueue) { v -> actions.update { it.copy(syncQueue = v) } }
                Divider()
                SwitchRow(R.drawable.ic_radio, "Keep playing similar music", SIMILAR_NOTE, s.similarMusic) { v -> actions.update { it.copy(similarMusic = v) } }
            }
        }

        // Appearance ------------------------------------------------------------
        Group("Appearance", null) {
            val liquid = s.theme == AppTheme.LiquidGlass
            val note = if (liquid && s.liveBlur && !supportsRefraction()) {
                "This phone can't bend glass, so Liquid Glass shows frosted glass."
            } else null
            ChoiceRow(R.drawable.ic_moon, "Theme", AppTheme.entries, s.theme, { it.label }, note) { theme ->
                actions.update { it.copy(theme = theme) }
            }
            Divider()
            ChoiceRow(R.drawable.ic_palette, "Background", Backdrop.entries, s.backdrop, { it.label }) { b -> actions.update { it.copy(backdrop = b) } }
            Divider()
            val blurNote = if (liquid) "Liquid glass on the bars, pills and menus. Turn off on slower phones."
                else "Frosted mini player and tab bar. Turn off on slower phones."
            SwitchRow(R.drawable.ic_sparkles, "Live glass blur", blurNote, s.liveBlur) { v -> actions.update { it.copy(liveBlur = v) } }
            Divider()
            ActionRow(R.drawable.ic_film, "Live covers", s.liveCovers.summary()) { actions.openLiveCovers() }
            Divider()
            ActionRow(R.drawable.ic_smartphone, "App icon", ui.appIcon.name, trailing = {
                com.tonihk00.clearplay.ui.components.AdaptiveIcon(ui.appIcon.icon, 24.dp)
            }) { actions.openAppIcon() }
            Divider()
            ActionRow(R.drawable.ic_layout_panel_top, "Widget", com.tonihk00.clearplay.widget.WidgetPlacement.summary(ui.widgetsPlaced)) { actions.openWidget() }
        }

        // Storage ---------------------------------------------------------------
        Group("Storage", null) {
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 10.dp, bottom = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                CpIcon(R.drawable.ic_image, size = 20.dp, tint = Cp.TextSoft)
                Column(Modifier.weight(1f).padding(start = 14.dp)) {
                    Text("Cover cache", style = MaterialTheme.typography.titleMedium)
                    Text(formatBytes(ui.imageCacheBytes), style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint)
                }
                SmallButton("Clear") { actions.clearImageCache() }
            }
            Divider()
            ActionRow(R.drawable.ic_settings, "Back up and restore", "Save your settings to a file") { actions.openBackup() }
        }

        // About -----------------------------------------------------------------
        Group("About", null) {
            ActionRow(R.drawable.ic_info, "About Rimelight", "Version ${ui.version}") { aboutOpen = true }
        }
    }

    if (aboutOpen) AboutDialog(AboutInfo(ui.version, ui.versionCode, ui.serverVersion, ui.licence)) { aboutOpen = false }
    if (sleepSheet) SleepSheet(ui.sleep, actions::setSleep) { sleepSheet = false }
    if (confirmRemoveAll) {
        Confirm("Remove all downloads?", "${ui.downloadCount} songs (${formatBytes(ui.downloadBytes)}) will be deleted from this phone. They stay on your server.", "Remove") {
            if (it) actions.removeAllDownloads()
            confirmRemoveAll = false
        }
    }
    dacReport?.let { DacReport(it) { dacReport = null } }
    if (confirmSignOut) {
        Confirm("Sign out?", "This server is removed from the app and the queue stops. Downloads stay.", "Sign out") {
            if (it) actions.signOut()
            confirmSignOut = false
        }
    }
}

/** The bottom line of Settings → Live covers. */
const val LIVE_COVERS_NOTE =
    "Live covers come from an online service, which gets the album and artist name. Slower phones can turn them off here."

const val LIVE_GRID_NOTE = "Higher numbers use more battery, and slower phones may stutter."

/**
 * Settings → Live covers: a switch per place (no master switch: all off is off), how many play
 * at once in the Albums grid (only while that is on), and mobile data.
 */
@Composable
fun LiveCoversScreen(settings: LiveCoverSettings, update: ((LiveCoverSettings) -> LiveCoverSettings) -> Unit, bottomPadding: Dp, onBack: () -> Unit) {
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                .statusBarsPadding().padding(start = 16.dp, end = 16.dp, top = 64.dp, bottom = bottomPadding + 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Live covers", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 4.dp, bottom = 6.dp))
            Group("Where they play", "Albums with an animated cover play it here, like Rimelight on the computer.") {
                SwitchRow(R.drawable.ic_disc_3, "Album page", "The cover of the album you opened", settings.albumPage) { v -> update { it.copy(albumPage = v) } }
                Divider()
                SwitchRow(R.drawable.ic_music, "Now playing bar", "The small cover in the mini player", settings.nowPlayingBar) { v -> update { it.copy(nowPlayingBar = v) } }
                Divider()
                SwitchRow(R.drawable.ic_audio_lines, "Full player", "The big cover while a song plays", settings.fullPlayer) { v -> update { it.copy(fullPlayer = v) } }
                Divider()
                SwitchRow(R.drawable.ic_library, "Albums grid", "Library → Albums", settings.albumsGrid) { v -> update { it.copy(albumsGrid = v) } }
                if (settings.albumsGrid) {
                    Divider()
                    CountRow(settings.gridCount) { n -> update { it.copy(gridCount = n) } }
                }
            }
            Group("Data", null) {
                SwitchRow(R.drawable.ic_signal, "Use mobile data", "Off: on mobile data or a metered Wi-Fi, covers stay still.", settings.mobileData) { v -> update { it.copy(mobileData = v) } }
            }
            Text(LIVE_COVERS_NOTE, style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 4.dp))
        }
        com.tonihk00.clearplay.ui.library.BackButton(onBack)
    }
}

/** The bottom line of Settings → Back up and restore. */
const val BACKUP_NOTE = "Passwords aren't saved. A backup from Rimelight on your computer restores the settings both apps share."

/**
 * Settings → Back up and restore: save the settings to a file (the system's file picker) and
 * restore them from one, after a preview ([RestorePreviewSheet]). Styled like the Live covers page.
 */
@Composable
fun BackupScreen(onSave: () -> Unit, onRestore: () -> Unit, bottomPadding: Dp, onBack: () -> Unit) {
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                .statusBarsPadding().padding(start = 16.dp, end = 16.dp, top = 64.dp, bottom = bottomPadding + 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Back up and restore", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 4.dp, bottom = 6.dp))
            Group("Settings file", "Your settings in one small file, to keep or to set up a new phone.") {
                ActionRow(R.drawable.ic_download, "Save settings to a file", "Choose where to keep it") { onSave() }
                Divider()
                ActionRow(R.drawable.ic_refresh_cw, "Restore from a file", "Shows what will change first") { onRestore() }
            }
            Text(BACKUP_NOTE, style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 4.dp))
        }
        com.tonihk00.clearplay.ui.library.BackButton(onBack)
    }
}

/** The bottom line of Settings → Widget. */
const val WIDGET_NOTE = "Each widget on your home screen has its own look. Long-press a widget to change it there too."

/**
 * Settings → Appearance → Widget (1.6.6 §9), styled like the Live covers page. None placed: one glass panel
 * with a preview of the current song and "Add widget" ([canPin]; otherwise how to add one). Placed: one row
 * per widget, its tiny preview at the start; a tap opens its editor ([onOpen]).
 */
@Composable
fun WidgetScreen(
    placed: List<com.tonihk00.clearplay.widget.PlacedWidget>,
    model: com.tonihk00.clearplay.widget.WidgetModel,
    options: Map<Int, com.tonihk00.clearplay.widget.WidgetOptions>,
    accent: Int,
    canPin: Boolean,
    onAdd: () -> Unit,
    onOpen: (Int) -> Unit,
    bottomPadding: Dp,
    onBack: () -> Unit,
) {
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                .statusBarsPadding().padding(start = 16.dp, end = 16.dp, top = 64.dp, bottom = bottomPadding + 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Widget", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 4.dp, bottom = 6.dp))
            if (placed.isEmpty()) {
                Column(Modifier.fillMaxWidth().glassPanel().padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    com.tonihk00.clearplay.ui.components.GlassPreviewFrame {
                        com.tonihk00.clearplay.widget.WidgetLivePreview(model, com.tonihk00.clearplay.widget.WidgetOptions(), accent,
                            androidx.compose.ui.unit.DpSize(320.dp, 190.dp))
                    }
                    Text("Add Rimelight to your home screen", style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center,
                        modifier = Modifier.padding(top = 14.dp))
                    if (canPin) {
                        Spacer(Modifier.height(12.dp))
                        SmallButton("Add widget") { onAdd() }
                    } else {
                        Text("Long-press your home screen → Widgets → Rimelight", style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint,
                            textAlign = TextAlign.Center, modifier = Modifier.padding(top = 6.dp))
                    }
                }
            } else {
                Group("On your home screen", null) {
                    placed.forEachIndexed { i, w ->
                        if (i > 0) Divider()
                        Row(
                            Modifier.fillMaxWidth().clickable(role = Role.Button) { onOpen(w.id) }.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            // A tiny preview: the widget at its size, scaled to 64 dp wide.
                            Box(Modifier.width(64.dp).heightIn(max = 64.dp), contentAlignment = Alignment.Center) {
                                com.tonihk00.clearplay.widget.WidgetLivePreview(model, options[w.id] ?: com.tonihk00.clearplay.widget.WidgetOptions(), accent, w.size)
                            }
                            Text(w.label, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).padding(start = 14.dp))
                            CpIcon(R.drawable.ic_chevron_right, size = 18.dp, tint = Cp.TextFaint)
                        }
                    }
                }
            }
            Text(WIDGET_NOTE, style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 4.dp))
        }
        com.tonihk00.clearplay.ui.library.BackButton(onBack)
    }
}

/**
 * One widget's editor (1.6.6 §7/§9): the live preview in a glass frame at its real size, then Background,
 * Show, Controls and Look. Options [widget]'s size doesn't use are hidden. Every change applies at once
 * ([onChange]); "Reset to default" at the bottom.
 */
@Composable
fun WidgetEditor(
    widget: com.tonihk00.clearplay.widget.PlacedWidget,
    model: com.tonihk00.clearplay.widget.WidgetModel,
    o: com.tonihk00.clearplay.widget.WidgetOptions,
    accent: Int,
    onChange: (com.tonihk00.clearplay.widget.WidgetOptions) -> Unit,
) {
    val kind = widget.kind
    val small = kind == com.tonihk00.clearplay.widget.WidgetSize.Small
    val large = kind == com.tonihk00.clearplay.widget.WidgetSize.Large
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        com.tonihk00.clearplay.ui.components.GlassPreviewFrame {
            com.tonihk00.clearplay.widget.WidgetLivePreview(model, o, accent, widget.size)
        }
        Group("Background", null) {
            ChoiceRow(R.drawable.ic_image, "Style", com.tonihk00.clearplay.widget.WidgetBackground.entries, o.background, { it.label }) { b ->
                val next = o.copy(background = b)
                onChange(next.copy(opacity = next.opacity.coerceAtLeast(next.minOpacity)))
            }
            Divider()
            Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    CpIcon(R.drawable.ic_sliders_horizontal, size = 20.dp, tint = Cp.TextSoft)
                    Text("Opacity", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).padding(start = 14.dp))
                    Text("${o.opacity} %", style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint)
                }
                com.tonihk00.clearplay.ui.components.GlassSlider(o.opacity, o.minOpacity..100, "Opacity", Modifier.padding(start = 30.dp, top = 4.dp)) { v ->
                    if (v != o.opacity) onChange(o.copy(opacity = v))
                }
            }
        }
        Group("Show", null) {
            if (small) {
                SwitchRow(R.drawable.ic_music, "Title", "Off: the cover and the play button only", o.title) { v -> onChange(o.copy(title = v)) }
            } else {
                SwitchRow(R.drawable.ic_heart, "Heart", null, o.heart) { v -> onChange(o.copy(heart = v)) }
            }
            if (large) {
                Divider()
                SwitchRow(R.drawable.ic_timer, "Time and progress", null, o.time) { v -> onChange(o.copy(time = v)) }
                Divider()
                SwitchRow(R.drawable.ic_list_end, "Up next and album", null, o.upNext) { v -> onChange(o.copy(upNext = v)) }
            }
        }
        Group("Controls", null) {
            if (!small) {
                SwitchRow(R.drawable.ic_shuffle, "Shuffle button", null, o.shuffle) { v -> onChange(o.copy(shuffle = v)) }
                Divider()
            }
            ChoiceRow(R.drawable.ic_play_filled, "Play button colour", com.tonihk00.clearplay.widget.WidgetPlayColour.entries, o.playColour, { it.label }) { c -> onChange(o.copy(playColour = c)) }
            if (!small) {
                Divider()
                ChoiceRow(R.drawable.ic_palette, "Button colour", com.tonihk00.clearplay.widget.WidgetButtonColour.entries, o.buttonColour, { it.label }) { c -> onChange(o.copy(buttonColour = c)) }
            }
        }
        Group("Look", null) {
            ChoiceRow(R.drawable.ic_sliders_horizontal, "Text size", com.tonihk00.clearplay.widget.WidgetTextSize.entries, o.textSize, { it.label }) { t -> onChange(o.copy(textSize = t)) }
        }
        Column(Modifier.fillMaxWidth().glassPanel()) {
            ActionRow(R.drawable.ic_refresh_cw, "Reset to default", null) { onChange(com.tonihk00.clearplay.widget.WidgetOptions()) }
        }
    }
}

/** Settings → Widget → one widget: its editor on the Live covers page's layout. */
@Composable
fun WidgetEditorScreen(
    widget: com.tonihk00.clearplay.widget.PlacedWidget,
    model: com.tonihk00.clearplay.widget.WidgetModel,
    o: com.tonihk00.clearplay.widget.WidgetOptions,
    accent: Int,
    onChange: (com.tonihk00.clearplay.widget.WidgetOptions) -> Unit,
    bottomPadding: Dp,
    onBack: () -> Unit,
) {
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                .statusBarsPadding().padding(start = 16.dp, end = 16.dp, top = 64.dp, bottom = bottomPadding + 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(widget.label, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 4.dp, bottom = 6.dp))
            WidgetEditor(widget, model, o, accent, onChange)
        }
        com.tonihk00.clearplay.ui.library.BackButton(onBack)
    }
}

/** The bottom line of Settings → App icon. */
const val APP_ICON_NOTE = "Shown on your home screen and app drawer. App info and notifications keep the original icon."

/**
 * Settings → Appearance → App icon (1.6.6 §8/§9): the 25 presets in their five groups, a grid of 64 dp
 * tiles (5 per row) in each glass panel; the one in use has a ring. A tap asks first (a GlassSheet);
 * [onPick] switches the launcher entry. Styled like the Live covers page.
 */
@Composable
fun AppIconScreen(current: com.tonihk00.clearplay.icon.IconPreset, onPick: (com.tonihk00.clearplay.icon.IconPreset) -> Unit, bottomPadding: Dp, onBack: () -> Unit) {
    var asking by remember { mutableStateOf<com.tonihk00.clearplay.icon.IconPreset?>(null) }
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                .statusBarsPadding().padding(start = 16.dp, end = 16.dp, top = 64.dp, bottom = bottomPadding + 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("App icon", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 4.dp, bottom = 6.dp))
            for (group in com.tonihk00.clearplay.icon.IconPresets.GROUPS) {
                Group(group, null) {
                    // A grid of 5 columns; the tiles are 64 dp where a fifth of the panel allows it.
                    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 8.dp)) {
                        val cell = maxWidth / 5
                        val icon = minOf(64.dp, cell - 8.dp)
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            for (row in com.tonihk00.clearplay.icon.IconPresets.ALL.filter { it.group == group }.chunked(5)) {
                                Row(Modifier.fillMaxWidth()) {
                                    for (p in row) {
                                        Box(Modifier.width(cell), contentAlignment = Alignment.TopCenter) {
                                            com.tonihk00.clearplay.ui.components.IconTile(p.icon, p.name, current = p.id == current.id, size = icon) {
                                                if (p.id != current.id) asking = p
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            Text(APP_ICON_NOTE, style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, modifier = Modifier.padding(start = 4.dp, end = 4.dp, top = 4.dp))
        }
        com.tonihk00.clearplay.ui.library.BackButton(onBack)
    }
    asking?.let { p -> AppIconSheet(p, onChange = { asking = null; onPick(p) }, onDismiss = { asking = null }) }
}

/** The question before an icon switch, in the app's glass (never a system dialog). */
@Composable
fun AppIconSheet(p: com.tonihk00.clearplay.icon.IconPreset, onChange: () -> Unit, onDismiss: () -> Unit) {
    com.tonihk00.clearplay.ui.components.GlassSheet("App icon", onDismiss) {
        Column(
            Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(start = 22.dp, end = 22.dp, top = 18.dp, bottom = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            com.tonihk00.clearplay.ui.components.AdaptiveIcon(p.icon, 96.dp)
            Text("Use ${p.name}?", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 14.dp))
            Text(
                "Your home-screen icon may need adding again. With themed icons on, Android shows its own version.",
                style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                modifier = Modifier.padding(top = 6.dp),
            )
            Row(Modifier.fillMaxWidth().padding(top = 18.dp), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                SmallButton("Cancel") { onDismiss() }
                Spacer(Modifier.width(10.dp))
                SmallButton("Change") { onChange() }
            }
        }
    }
}

/**
 * The restore preview: what the file changes, then Restore / Cancel. Frosted glass in the app's
 * own window (GlassSheet, like the song menu): nothing is written before Restore.
 */
@Composable
fun RestorePreviewSheet(restore: com.tonihk00.clearplay.data.SettingsBackup.Restore, onRestore: () -> Unit, onDismiss: () -> Unit) {
    com.tonihk00.clearplay.ui.components.GlassSheet("Restore settings", onDismiss) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(start = 22.dp, end = 22.dp, top = 18.dp, bottom = 14.dp)) {
            Text(restore.question, style = MaterialTheme.typography.titleLarge)
            Text(restore.summary, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, modifier = Modifier.padding(top = 6.dp))
            if (restore.changes.isNotEmpty()) {
                // (Where there is little room the list gives way, not the buttons.)
                Column(Modifier.weight(1f, fill = false).padding(top = 10.dp).heightIn(max = 280.dp).verticalScroll(rememberScrollState())) {
                    restore.changes.forEach { c ->
                        Text(
                            "${c.label}: ${c.from} → ${c.to}",
                            style = MaterialTheme.typography.bodyMedium,
                            modifier = Modifier.padding(vertical = 3.dp),
                        )
                    }
                }
            }
            restore.prefill?.let { srv ->
                val who = srv.username.takeIf { it.isNotEmpty() }?.let { " as $it" }.orEmpty()
                Text(
                    "Then sign in to ${srv.url.removePrefix("https://").removePrefix("http://")}$who: you type the password.",
                    style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, modifier = Modifier.padding(top = 10.dp),
                )
            }
            restore.skippedLine?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, modifier = Modifier.padding(top = 10.dp))
            }
            Row(Modifier.fillMaxWidth().padding(top = 18.dp), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
                SmallButton("Cancel") { onDismiss() }
                Spacer(Modifier.width(10.dp))
                SmallButton("Restore") { onRestore() }
            }
        }
    }
}

/** "Playing at once in the grid": − n + (1–8), and one help line. */
@Composable
private fun CountRow(count: Int, onChange: (Int) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 14.dp, top = 12.dp, bottom = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            CpIcon(R.drawable.ic_sliders_horizontal, size = 20.dp, tint = Cp.TextSoft)
            Text("Playing at once in the grid", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).padding(start = 14.dp, end = 8.dp))
            StepButton("−", "Fewer", count > LiveCoverSettings.MIN_GRID) { onChange(count - 1) }
            Text(
                count.toString(),
                Modifier.width(32.dp).semantics { contentDescription = "$count at once" }.testTag("liveGridCount"),
                style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center,
            )
            StepButton("+", "More", count < LiveCoverSettings.MAX_GRID) { onChange(count + 1) }
        }
        Text(LIVE_GRID_NOTE, style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, modifier = Modifier.padding(start = 34.dp, top = 6.dp))
    }
}

@Composable
private fun StepButton(text: String, label: String, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.size(34.dp).clip(CircleShape).background(Cp.GlassFillStrong).border(1.dp, Cp.GlassStroke, CircleShape)
            .clickable(enabled = enabled, role = Role.Button, onClickLabel = label, onClick = onClick)
            .semantics { contentDescription = label }
            .then(if (enabled) Modifier else Modifier.alpha(0.4f)),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, style = MaterialTheme.typography.titleMedium, color = Cp.TextStrong)
    }
}

@Composable
private fun Group(title: String, description: String?, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.padding(top = 8.dp)) {
        SectionLabel(title, Modifier.padding(start = 4.dp))
        if (description != null) {
            Text(description, style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, modifier = Modifier.padding(start = 4.dp, top = 4.dp, end = 4.dp))
        }
        Spacer(Modifier.height(8.dp))
        Column(Modifier.fillMaxWidth().glassPanel(), content = content)
    }
}

@Composable
private fun Divider() = HorizontalDivider(color = Cp.Border, modifier = Modifier.padding(start = 50.dp))

@Composable
private fun ActionRow(icon: Int, title: String, subtitle: String?, danger: Boolean = false, trailing: (@Composable () -> Unit)? = null, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).padding(horizontal = 16.dp, vertical = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CpIcon(icon, size = 20.dp, tint = if (danger) Cp.Destructive.copy(alpha = 0.9f) else Cp.TextSoft)
        Column(Modifier.weight(1f).padding(start = 14.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium, color = if (danger) Cp.Destructive.copy(alpha = 0.95f) else Cp.TextStrong)
            if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (trailing != null) Box(Modifier.padding(start = 10.dp)) { trailing() }
    }
}

@Composable
private fun InfoRow(icon: Int, title: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
        CpIcon(icon, size = 20.dp, tint = Cp.TextSoft)
        Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).padding(start = 14.dp))
        Text(value, style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint)
    }
}

/** The desktop's wording (Settings → Queue; Last.fm or Deezer since Android 1.6.6 / desktop 0.6.8). */
const val SIMILAR_NOTE =
    "When the last song in the queue starts, Rimelight adds similar songs (from Navidrome's Last.fm or " +
        "Deezer data, or random songs of the same genre when neither is set up)."

const val CONTINUE_NOTE =
    "Saves your queue and position to Navidrome when the song changes or you pause, so Rimelight on your computer " +
        "(or another app such as Symfonium) can continue it. Shuffle library and similar-music refills don't carry over."

@Composable
private fun SwitchRow(icon: Int, title: String, subtitle: String?, checked: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().toggleable(value = checked, enabled = enabled, role = Role.Switch) { onChange(it) }
            .then(if (enabled) Modifier else Modifier.alpha(0.5f)).padding(start = 16.dp, end = 14.dp, top = 12.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CpIcon(icon, size = 20.dp, tint = Cp.TextSoft)
        Column(Modifier.weight(1f).padding(start = 14.dp, end = 12.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            if (subtitle != null) Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint)
        }
        GlassSwitch(checked)
    }
}

/** The desktop switch: white track when on, faint glass track with a white thumb when off. */
@Composable
fun GlassSwitch(checked: Boolean) {
    val track by animateColorAsState(if (checked) Cp.Primary else Color.White.copy(alpha = 0.14f), tween(Cp.ControlMs), label = "track")
    val thumb by animateColorAsState(if (checked) Cp.OnPrimary else Color.White, tween(Cp.ControlMs), label = "thumb")
    val x by animateDpAsState(if (checked) 20.dp else 0.dp, tween(Cp.ControlMs, easing = Cp.EaseOutSoft), label = "x")
    Box(Modifier.size(width = 46.dp, height = 26.dp).clip(CircleShape).background(track).border(1.dp, Cp.GlassStroke, CircleShape).padding(3.dp)) {
        Box(Modifier.offset(x = x).size(20.dp).clip(CircleShape).background(thumb))
    }
}

/** Title with a row of pill choices underneath (selected = white pill). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun <T> ChoiceRow(icon: Int, title: String, options: List<T>, selected: T, label: (T) -> String, note: String? = null, onSelect: (T) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            CpIcon(icon, size = 20.dp, tint = Cp.TextSoft)
            Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(start = 14.dp))
        }
        Spacer(Modifier.height(10.dp))
        FlowRow(Modifier.padding(start = 34.dp), horizontalArrangement = Arrangement.spacedBy(5.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            options.forEach { o ->
                val on = o == selected
                val bg by animateColorAsState(if (on) Cp.Primary else Cp.GlassFill, tween(Cp.ControlMs), label = "chip")
                Text(
                    label(o),
                    Modifier.clip(CircleShape).background(bg).border(1.dp, if (on) Color.Transparent else Cp.GlassStroke, CircleShape)
                        .selectable(selected = on, role = Role.RadioButton) { onSelect(o) }
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    style = MaterialTheme.typography.labelMedium,
                    color = if (on) Cp.OnPrimary else Cp.TextSoft,
                    fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium,
                )
            }
        }
        if (note != null) {
            Text(note, style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, modifier = Modifier.padding(start = 34.dp, top = 8.dp))
        }
    }
}

/** The placing screen's "Done" (the settings pages' small glass button). */
@Composable
fun DoneButton(onClick: () -> Unit) = SmallButton("Done", onClick)

@Composable
private fun SmallButton(text: String, onClick: () -> Unit) {
    Text(
        text,
        Modifier.clip(CircleShape).background(Cp.GlassFillStrong).border(1.dp, Cp.GlassStroke, CircleShape)
            .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 14.dp, vertical = 7.dp),
        style = MaterialTheme.typography.labelLarge,
        color = Cp.TextSoft,
    )
}

/** What Android reports for the USB DAC, with a Copy button for bug reports. */
@Composable
private fun DacReport(text: String, onClose: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    AlertDialog(
        onDismissRequest = onClose,
        containerColor = Color(0xFF16161C),
        title = { Text("USB DAC details", style = MaterialTheme.typography.titleLarge) },
        text = {
            Text(
                text, Modifier.verticalScroll(rememberScrollState()),
                style = MaterialTheme.typography.bodySmall.copy(fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace),
                color = Cp.TextSoft,
            )
        },
        confirmButton = { TextButton(onClose) { Text("Close", color = Cp.TextSoft) } },
        dismissButton = {
            TextButton({
                context.getSystemService(android.content.ClipboardManager::class.java)
                    ?.setPrimaryClip(android.content.ClipData.newPlainText("USB DAC details", text))
            }) { Text("Copy", color = Cp.TextSoft) }
        },
    )
}

@Composable
private fun Confirm(title: String, text: String, confirm: String, onResult: (Boolean) -> Unit) {
    AlertDialog(
        onDismissRequest = { onResult(false) },
        containerColor = Color(0xFF16161C),
        title = { Text(title, style = MaterialTheme.typography.titleLarge) },
        text = { Text(text, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft) },
        confirmButton = { TextButton({ onResult(true) }) { Text(confirm, color = Cp.Destructive) } },
        dismissButton = { TextButton({ onResult(false) }) { Text("Cancel", color = Cp.TextSoft) } },
    )
}
