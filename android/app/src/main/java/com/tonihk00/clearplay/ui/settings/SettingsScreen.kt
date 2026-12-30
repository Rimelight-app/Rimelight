package com.tonihk00.clearplay.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.Settings
import com.tonihk00.clearplay.data.LiveCoverSettings
import com.tonihk00.clearplay.ui.components.summary
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.glassPanel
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
    /** Accounts ("address|user") with lyrics imported on this phone: those go when the account does. */
    val importedFor: Set<String> = emptySet(),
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
    /** Opens one of the pages behind the first screen. */
    fun open(page: SettingsPage) {}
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
    /** Settings → Version history (its own page). */
    fun openHistory() {}
}

fun formatBytes(b: Long): String = when {
    b >= 1L shl 30 -> "%.1f GB".format(b / (1L shl 30).toDouble())
    b >= 1L shl 20 -> "%.0f MB".format(b / (1L shl 20).toDouble())
    b > 0 -> "%.0f KB".format(b / 1024.0)
    else -> "0 MB"
}

/** The one line under each door of the first screen: what is set now. */
internal object SettingsLines {
    fun server(ui: SettingsUi): String {
        if (ui.localMode) return "Phone only"
        val active = ui.active ?: return "Not signed in"
        val ms = ui.latency[active.baseUrl]
        return when {
            ms == null -> active.host
            ms < 0 -> "Can't be reached"
            else -> "Connected · $ms ms"
        }
    }

    fun playback(ui: SettingsUi): String = if (ui.localMode) "Sleep timer, sound" else "Source: ${ui.settings.playbackSource.label}"

    fun streaming(s: Settings): String =
        if (s.wifiBitrate == 0 && s.mobileBitrate == 0) "Original quality"
        else "Wi-Fi ${short(s.wifiBitrate)} · Mobile ${short(s.mobileBitrate)}"

    private fun short(b: Int) = if (b == 0) "original" else "$b"

    fun library(ui: SettingsUi): String = ui.library ?: if (ui.settings.phoneMusic && ui.phoneSongs != null) "With this phone's music" else "Music on this phone"
    fun appearance(s: Settings): String = "${s.theme.label} · ${s.backdrop.label}"
    fun storage(ui: SettingsUi): String = "${formatBytes(ui.downloadBytes + ui.imageCacheBytes)} used"
}

/**
 * Settings: seven doors and About, each with what is set now (1.8.1; one page of 26 rows until 1.8.0). Everything
 * else stands on the pages behind them ([SettingsPage]).
 */
@Composable
fun SettingsScreen(ui: SettingsUi, actions: SettingsActions, bottomPadding: Dp) {
    var aboutOpen by remember { mutableStateOf(false) }
    val s = ui.settings
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState())
            .statusBarsPadding().padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = bottomPadding + 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Settings", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 4.dp, bottom = 4.dp))
        @Composable fun door(icon: Int, page: SettingsPage, line: String) = ActionRow(icon, page.title, line, opens = true) { actions.open(page) }
        Group(null) { door(R.drawable.ic_server, SettingsPage.Server, SettingsLines.server(ui)) }
        Group(null) {
            door(R.drawable.ic_audio_lines, SettingsPage.Playback, SettingsLines.playback(ui))
            Divider(icon = true)
            door(R.drawable.ic_signal, SettingsPage.Streaming, SettingsLines.streaming(s))
            Divider(icon = true)
            door(R.drawable.ic_library, SettingsPage.Library, SettingsLines.library(ui))
        }
        Group(null) {
            door(R.drawable.ic_palette, SettingsPage.Appearance, SettingsLines.appearance(s))
            Divider(icon = true)
            door(R.drawable.ic_hard_drive, SettingsPage.Storage, SettingsLines.storage(ui))
        }
        Group(null) {
            ActionRow(R.drawable.ic_info, "About Rimelight", "Version ${ui.version}", opens = true) { aboutOpen = true }
            Divider(icon = true)
            ActionRow(R.drawable.ic_history, "Version history", "What changed in every version", opens = true) { actions.openHistory() }
        }
    }
    if (aboutOpen) AboutDialog(AboutInfo(ui.version, ui.versionCode, ui.serverVersion, ui.licence)) { aboutOpen = false }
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
    SettingsFrame("Live covers", bottomPadding, onBack) {
        Group("Where they play", "Albums with an animated cover play it here, like Rimelight on the computer.") {
            SwitchRow("Album page", "The cover of the album you opened", settings.albumPage) { v -> update { it.copy(albumPage = v) } }
            Divider()
            SwitchRow("Now playing bar", "The small cover in the mini player", settings.nowPlayingBar) { v -> update { it.copy(nowPlayingBar = v) } }
            Divider()
            SwitchRow("Full player", "The big cover while a song plays", settings.fullPlayer) { v -> update { it.copy(fullPlayer = v) } }
            Divider()
            SwitchRow("Albums grid", "Library → Albums", settings.albumsGrid) { v -> update { it.copy(albumsGrid = v) } }
            if (settings.albumsGrid) {
                Divider()
                CountRow(settings.gridCount) { n -> update { it.copy(gridCount = n) } }
            }
        }
        Group("Data", "Off: on mobile data or a metered Wi-Fi, covers stay still.") {
            SwitchRow("Use mobile data", null, settings.mobileData) { v -> update { it.copy(mobileData = v) } }
        }
        Note(LIVE_COVERS_NOTE)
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
    SettingsFrame("Back up and restore", bottomPadding, onBack) {
        Group("Settings file", "Your settings in one small file, to keep or to set up a new phone.") {
            ActionRow(null, "Save settings to a file", "Choose where to keep it") { onSave() }
            Divider()
            ActionRow(null, "Restore from a file", "Shows what will change first") { onRestore() }
        }
        Note(BACKUP_NOTE)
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
    SettingsFrame("Widget", bottomPadding, onBack) {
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
                    Text("Long-press your home screen → Widgets → Rimelight", style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft,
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
        Note(WIDGET_NOTE)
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
            ChoiceRow("Style", com.tonihk00.clearplay.widget.WidgetBackground.entries, o.background, { it.label }) { b ->
                val next = o.copy(background = b)
                onChange(next.copy(opacity = next.opacity.coerceAtLeast(next.minOpacity)))
            }
            Divider()
            Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 8.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Opacity", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    Text("${o.opacity} %", style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft)
                }
                com.tonihk00.clearplay.ui.components.GlassSlider(o.opacity, o.minOpacity..100, "Opacity", Modifier.padding(top = 4.dp)) { v ->
                    if (v != o.opacity) onChange(o.copy(opacity = v))
                }
            }
        }
        Group("Show", null) {
            if (small) {
                SwitchRow("Title", "Off: the cover and the play button only", o.title) { v -> onChange(o.copy(title = v)) }
            } else {
                SwitchRow("Heart", null, o.heart) { v -> onChange(o.copy(heart = v)) }
            }
            if (large) {
                Divider()
                SwitchRow("Time and progress", null, o.time) { v -> onChange(o.copy(time = v)) }
                Divider()
                SwitchRow("Up next and album", null, o.upNext) { v -> onChange(o.copy(upNext = v)) }
            }
        }
        Group("Controls", null) {
            if (!small) {
                SwitchRow("Shuffle button", null, o.shuffle) { v -> onChange(o.copy(shuffle = v)) }
                Divider()
            }
            ChoiceRow("Play button colour", com.tonihk00.clearplay.widget.WidgetPlayColour.entries, o.playColour, { it.label }) { c -> onChange(o.copy(playColour = c)) }
            if (!small) {
                Divider()
                ChoiceRow("Button colour", com.tonihk00.clearplay.widget.WidgetButtonColour.entries, o.buttonColour, { it.label }) { c -> onChange(o.copy(buttonColour = c)) }
            }
        }
        Group("Look", null) {
            ChoiceRow("Text size", com.tonihk00.clearplay.widget.WidgetTextSize.entries, o.textSize, { it.label }) { t -> onChange(o.copy(textSize = t)) }
        }
        Column(Modifier.fillMaxWidth().glassPanel()) {
            ActionRow(null, "Reset to default", null) { onChange(com.tonihk00.clearplay.widget.WidgetOptions()) }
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
    SettingsFrame(widget.label, bottomPadding, onBack) {
        WidgetEditor(widget, model, o, accent, onChange)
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
    SettingsFrame("App icon", bottomPadding, onBack) {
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
        Note(APP_ICON_NOTE)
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
            com.tonihk00.clearplay.ui.components.Answers("Change", onDismiss, onYes = onChange)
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
                Text(it, style = MaterialTheme.typography.bodySmall, color = com.tonihk00.clearplay.ui.components.LocalSheetFaint.current, modifier = Modifier.padding(top = 10.dp))
            }
            com.tonihk00.clearplay.ui.components.Answers("Restore", onDismiss, onYes = onRestore)
        }
    }
}

/** "Playing at once in the grid": − n + (1–8), and one help line. */
@Composable
private fun CountRow(count: Int, onChange: (Int) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 14.dp, top = 12.dp, bottom = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Playing at once in the grid", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).padding(end = 8.dp))
            StepButton("−", "Fewer", count > LiveCoverSettings.MIN_GRID) { onChange(count - 1) }
            Text(
                count.toString(),
                Modifier.width(32.dp).semantics { contentDescription = "$count at once" }.testTag("liveGridCount"),
                style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center,
            )
            StepButton("+", "More", count < LiveCoverSettings.MAX_GRID) { onChange(count + 1) }
        }
        Text(LIVE_GRID_NOTE, style = MaterialTheme.typography.bodySmall, color = Cp.TextSoft, modifier = Modifier.padding(top = 6.dp))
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
