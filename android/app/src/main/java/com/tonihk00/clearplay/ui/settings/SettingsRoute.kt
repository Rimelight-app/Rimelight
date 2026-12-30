package com.tonihk00.clearplay.ui.settings

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import coil3.SingletonImageLoader
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import kotlinx.coroutines.launch

/**
 * The first Settings screen ([page] null) or one of its pages, wired to the app. What has to be asked for (the servers'
 * answer times, the scan, the caches' size) is asked for only where it is shown.
 */
@Composable
internal fun SettingsRoute(page: SettingsPage?, client: SubsonicClient?, bottom: Dp, sleep: PlayerConnection.Sleep?, onLogout: () -> Unit, onAddServer: () -> Unit, onLiveCovers: () -> Unit, onBackup: () -> Unit, onAppIcon: () -> Unit, onWidget: () -> Unit, onHistory: () -> Unit, onOpen: (SettingsPage) -> Unit, onBack: () -> Unit) {
    val app = ClearPlayApp.instance
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val servers by app.servers.servers.collectAsState(emptyList())
    val settings by app.settings.state.collectAsState()
    val dlSongs by app.downloads.songs.collectAsState()
    val dlBytes by app.downloads.bytes.collectAsState()
    val phoneSongs by app.phone.songs.collectAsState()
    val online by app.connection.online.collectAsState()
    val appIcon by app.appIcon.collectAsState()
    // Read when Settings shows and each time the app comes back to the front (from the home screen).
    var widgetsPlaced by remember { mutableStateOf(com.tonihk00.clearplay.widget.WidgetPlacement.placed(context).size) }
    androidx.lifecycle.compose.LifecycleResumeEffect(Unit) {
        widgetsPlaced = com.tonihk00.clearplay.widget.WidgetPlacement.placed(context).size
        onPauseOrDispose { }
    }
    // What takes a moment to find out stays while the page is in the back stack: on Back its lines are there at once.
    val cache = com.tonihk00.clearplay.ui.screenCache()
    @Suppress("UNCHECKED_CAST")
    fun <T> kept(name: String, start: T) = cache.map.getOrPut("settings:$name") { mutableStateOf(start) } as androidx.compose.runtime.MutableState<T>
    var latency by remember { kept("latency", emptyMap<String, Long?>()) }
    var scanText by remember { mutableStateOf<String?>(null) }
    var scanning by remember { mutableStateOf(false) }
    fun describe(st: com.tonihk00.clearplay.data.api.ScanStatus) =
        st.lastScan?.let { "Last scan ${it.take(16).replace('T', ' ')} · ${"%,d".format(st.count).replace(',', ' ')} items" }
    if (page == SettingsPage.Library) LaunchedEffect(client) { scanText = runCatching { client?.scanStatus()?.let(::describe) }.getOrNull() }
    var imageBytes by remember { kept("covers", 0L) }
    val loader = SingletonImageLoader.get(context)
    val askPhone = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        app.phone.refresh()
        scope.launch { app.settings.update { s -> s.copy(phoneMusic = true) } }
    }

    // The first screen says how the server in use answers, the Server page how each of them does.
    val asked = when (page) {
        SettingsPage.Server -> servers
        null -> listOfNotNull(client?.server)
        else -> emptyList()
    }
    LaunchedEffect(asked) {
        latency = asked.associate { it.baseUrl to latency[it.baseUrl] }
        asked.forEach { srv ->
            launch {
                val t0 = System.nanoTime()
                val ok = runCatching { SubsonicClient(srv).ping() }.isSuccess
                latency = latency + (srv.baseUrl to if (ok) (System.nanoTime() - t0) / 1_000_000 else -1L)
            }
        }
    }
    fun coverBytes() = (loader.diskCache?.size ?: 0L) + (app.fullCovers.diskCache?.size ?: 0L)
    if (page == null || page == SettingsPage.Storage) LaunchedEffect(Unit) {
        imageBytes = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { coverBytes() }
    }

    val actions = remember(client) {
        object : SettingsActions {
            override fun open(page: SettingsPage) = onOpen(page)
            override fun switchServer(s: com.tonihk00.clearplay.data.api.ServerConfig) {
                scope.launch {
                    app.player.reset()
                    app.servers.saveAndActivate(s)
                }
            }
            override fun removeServer(s: com.tonihk00.clearplay.data.api.ServerConfig) { app.forgetLibrary(s); scope.launch { app.servers.remove(s) } }
            override fun addServer() = onAddServer()
            override fun signOut() = onLogout()
            override fun update(change: (com.tonihk00.clearplay.data.Settings) -> com.tonihk00.clearplay.data.Settings) {
                scope.launch { app.settings.update(change) }
            }
            override fun removeAllDownloads() = app.downloads.removeAll()
            override fun openLiveCovers() = onLiveCovers()
            override fun openBackup() = onBackup()
            override fun openAppIcon() = onAppIcon()
            override fun openWidget() = onWidget()
            override fun openHistory() = onHistory()
            override fun clearImageCache() {
                loader.memoryCache?.clear()
                // Found live-cover streams and their cached video (the desktop clears them here too).
                val live = app.liveCoversOrNull()?.also { it.clear() }
                imageBytes = 0L
                // The files: off the main thread, and to the end also when Settings is left at once.
                app.appScope.launch {
                    val left = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                        loader.diskCache?.clear()
                        app.fullCovers.diskCache?.clear()
                        app.covers.ahead.forget()
                        if (live == null) com.tonihk00.clearplay.live.LiveCovers.clearDisk(app)
                        coverBytes()
                    }
                    imageBytes = left
                }
            }
            override fun setSleep(minutes: Int?, endOfSong: Boolean) = app.player.setSleepTimer(minutes, endOfSong)
            override fun scanLibrary() {
                val c = client ?: return
                scope.launch {
                    scanning = true
                    runCatching {
                        var st = c.startScan()
                        while (st.scanning) {
                            scanText = "Scanning… ${"%,d".format(st.count).replace(',', ' ')} items found"
                            kotlinx.coroutines.delay(1000)
                            st = c.scanStatus()
                        }
                        scanText = "Scan finished · ${"%,d".format(st.count).replace(',', ' ')} items"
                        app.libraryEvent(com.tonihk00.clearplay.data.library.SyncRules.Event.scanFinished)
                    }.onFailure { e ->
                        scanText = if (e is com.tonihk00.clearplay.data.api.SubsonicException && e.code == 50) {
                            "Only an admin account can start a scan"
                        } else {
                            com.tonihk00.clearplay.ui.login.friendlyError(e)
                        }
                    }
                    scanning = false
                }
            }
            override fun reloadLibrary() = app.libraryEvent(com.tonihk00.clearplay.data.library.SyncRules.Event.reload)
            override fun phoneMusic(on: Boolean) {
                if (on && !app.phone.hasPermission()) askPhone.launch(app.phone.permission)
                else scope.launch { app.settings.update { s -> s.copy(phoneMusic = on) } }
            }
        }
    }
    val library = (com.tonihk00.clearplay.ui.LocalLibrary.current as? com.tonihk00.clearplay.data.library.AppLibrary)?.let { l ->
        val progress by l.sync.progress.collectAsState()
        val stored by l.sync.state.collectAsState()
        libraryLine(progress, stored?.songs, online)
    }
    var licence by remember { kept<String?>("licence", null) }
    if (page == null) LaunchedEffect(Unit) {
        if (licence == null) licence = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { readAppLicence(app) }
    }
    var importedFor by remember { mutableStateOf(emptySet<String>()) }
    if (page == SettingsPage.Server) LaunchedEffect(servers) {
        importedFor = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { servers.map { "${it.baseUrl}|${it.user}" }.filter(app.ownLyrics::hasImports).toSet() }
    }
    // The Settings choice stays on the outgoing theme until its frame has been captured.
    val shown = if (LocalLiquidMode.current == LiquidMode.Off) AppTheme.Glass else AppTheme.LiquidGlass
    val ui = SettingsUi(
        appIcon = appIcon,
        widgetsPlaced = widgetsPlaced,
        servers = servers, active = client?.server, latency = latency,
        settings = if (shown == settings.theme) settings else settings.copy(theme = shown),
        downloadCount = dlSongs.size, downloadBytes = dlBytes, imageCacheBytes = imageBytes,
        sleep = sleep, version = com.tonihk00.clearplay.BuildConfigInfo.versionName,
        versionCode = com.tonihk00.clearplay.BuildConfigInfo.versionCode,
        serverVersion = client?.takeIf { online }?.let { serverLabel(it.serverType, it.serverVersion) },
        licence = licence,
        phoneSongs = if (app.phone.hasPermission()) phoneSongs.size else null,
        localMode = client == null,
        scan = scanText,
        scanning = scanning,
        library = library,
        importedFor = importedFor,
    )
    if (page == null) SettingsScreen(ui, actions, bottom) else SettingsSubpage(page, ui, actions, bottom, onBack)
}
