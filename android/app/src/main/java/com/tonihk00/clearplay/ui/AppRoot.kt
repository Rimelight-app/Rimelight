package com.tonihk00.clearplay.ui

import androidx.compose.foundation.layout.isImeVisible
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LiquidTheme
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import androidx.activity.compose.BackHandler
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import coil3.SingletonImageLoader
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.Session
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.components.sideInsets
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.CoverBackdrop
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.ToastHost
import com.tonihk00.clearplay.ui.components.ToastState
import com.tonihk00.clearplay.ui.components.coverRequest
import com.tonihk00.clearplay.ui.components.GlassTint
import com.tonihk00.clearplay.ui.components.liveGlass
import com.tonihk00.clearplay.ui.library.AlbumScreen
import com.tonihk00.clearplay.ui.library.ArtistScreen
import com.tonihk00.clearplay.ui.library.BackButton
import com.tonihk00.clearplay.ui.library.GenreScreen
import com.tonihk00.clearplay.ui.library.LibraryScreen
import com.tonihk00.clearplay.ui.library.PlaylistScreen
import com.tonihk00.clearplay.ui.login.LoginScreen
import com.tonihk00.clearplay.ui.player.FullPlayer
import com.tonihk00.clearplay.ui.player.LyricsState
import com.tonihk00.clearplay.ui.player.MiniPlayer
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.player.SongMenu
import com.tonihk00.clearplay.ui.search.SearchScreen
import com.tonihk00.clearplay.ui.settings.SettingsScreen
import com.tonihk00.clearplay.ui.stats.StatsScreen
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.glass.hazeGlassContainer
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.first
import java.net.URLDecoder
import java.net.URLEncoder

/** Asks for the audio permission, then switches to "music on this phone". */
@Composable
fun rememberUsePhone(onDone: () -> Unit = {}): () -> Unit {
    val app = ClearPlayApp.instance
    val scope = rememberCoroutineScope()
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        app.phone.refresh()
        scope.launch { app.servers.setLocalMode(true); onDone() }
    }
    return {
        if (app.phone.hasPermission()) scope.launch { app.phone.refresh(); app.servers.setLocalMode(true); onDone() }
        else launcher.launch(app.phone.permission)
    }
}

@Composable
fun AppRoot() {
    val app = ClearPlayApp.instance
    val session by app.session.collectAsState()
    val settings by app.settings.state.collectAsState()
    val scope = rememberCoroutineScope()
    val usePhone = rememberUsePhone()
    // A shortcut used while signed out: the login screen shows and the shortcut is dropped.
    LaunchedEffect(session) {
        if (session is Session.LoggedOut) {
            app.shortcutRequests.collect { app.shortcutRequests.resetReplayCache() }
        }
    }
    CompositionLocalProvider(LocalBackdropMode provides settings.backdrop) {
        LiquidTheme(settings.theme, settings.liveBlur) {
            when (val s = session) {
                Session.Loading -> BackdropLayer(null)
                Session.LoggedOut -> Box(Modifier.fillMaxSize()) {
                    BackdropLayer(null)
                    LoginScreen(onLoggedIn = { app.servers.saveAndActivate(it) }, onUsePhone = usePhone)
                }
                is Session.Active -> CompositionLocalProvider(LocalClient provides s.client, LocalEdits provides app.edits) {
                    MainScaffold(app.player, s.client) {
                        scope.launch {
                            app.player.reset()
                            app.queueStore.clear()
                            app.libraryCache.clear(s.client.server)
                            app.forgetLibrary(s.client.server)
                            app.servers.remove(s.client.server)
                        }
                    }
                }
                Session.Local -> CompositionLocalProvider(LocalClient provides null, LocalEdits provides app.edits) {
                    MainScaffold(app.player, null) {
                        scope.launch {
                            app.player.reset()
                            app.queueStore.clear()
                            app.servers.setLocalMode(false)
                        }
                    }
                }
            }
        }
    }
}

private class PlayerControlsImpl(private val p: PlayerConnection) : PlayerControls {
    override fun togglePlay() = p.togglePlay()
    override fun next() = p.next()
    override fun previous() = p.previous()
    override fun seekTo(ms: Long) = p.seekTo(ms)
    override fun toggleShuffle() = p.toggleShuffle()
    override fun cycleRepeat() = p.cycleRepeat()
    override fun skipTo(index: Int) = p.skipTo(index)
    override fun removeAt(index: Int, id: String?) = p.removeAt(index, id)
    override val removed get() = p.removed
    override fun undoRemove(which: PlayerConnection.Removed) = p.undoRemove(which)
    override fun dismissUndo() = p.dismissUndo()
    override fun move(from: Int, to: Int) = p.move(from, to)
    override fun clearQueue() = p.clearQueue()
    override fun position(): Long = p.positionMs
    override val timing get() = p.timing
    override fun setSleep(minutes: Int?, endOfSong: Boolean) = p.setSleepTimer(minutes, endOfSong)
}

/** The queue menu's server actions (Continue on other devices), with a toast for the result. */
private class QueueServerControls(
    private val base: PlayerControls,
    private val scope: kotlinx.coroutines.CoroutineScope,
    private val toast: (String) -> Unit,
    override val hasServer: Boolean,
) : PlayerControls by base {
    private val handoff get() = ClearPlayApp.instance.handoff
    override fun loadQueueFromServer() {
        scope.launch { toast(if (handoff.loadFromServer()) "Queue loaded from your server" else "No saved queue on your server") }
    }
    override fun saveQueueToServer() {
        scope.launch { toast(if (handoff.saveToServer()) "Queue saved to your server" else "Couldn't save the queue") }
    }
}

private enum class Tab(val route: String, val label: String, val icon: Int) {
    Library("library", "Library", R.drawable.ic_library),
    Search("search", "Search", R.drawable.ic_search),
    Stats("stats", "Stats", R.drawable.ic_chart_line),
    Settings("settings", "Settings", R.drawable.ic_settings),
}

private fun plural(n: Int, one: String) = "$n $one${if (n == 1) "" else "s"}"

@Composable
private fun MainScaffold(player: PlayerConnection, client: SubsonicClient?, onLogout: () -> Unit) {
    val app = ClearPlayApp.instance
    val context = LocalContext.current
    // Only while the app is on screen: with the screen off or the app in the background the
    // composition kept following every song change and loaded each song's lyrics (2 requests a
    // song) for a screen nobody saw. Back on screen, the state is current again at once.
    val state by player.state.collectAsStateWithLifecycle()
    val nav = rememberNavController()
    val scope = rememberCoroutineScope()
    val hazeState = rememberHazeState()
    val reduce = LocalReduceMotion.current
    val toast = remember { ToastState() }
    val controls = remember(player, client) { QueueServerControls(PlayerControlsImpl(player), scope, toast::show, client != null) }
    // Library's tab lives here, so a shortcut can open Library at Downloads.
    var libraryTab by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableIntStateOf(0) }
    val settings by app.settings.state.collectAsState()
    val haze = if (settings.liveBlur) hazeState else null
    // The song menu and sleep timer draw here, above the page, dock and full player (GlassSheet).
    val sheetHost = remember { com.tonihk00.clearplay.ui.components.SheetHost() }
    sheetHost.haze = haze
    val dlStates by app.downloads.states.collectAsState()
    val dlSongsRaw by app.downloads.songs.collectAsState()
    val dlPending by app.downloads.pending.collectAsState()
    val lastUrl by app.lastServerUrl.collectAsState()
    val dlSongs = remember(dlSongsRaw, lastUrl) { dlSongsRaw.map(app::withOfflineCover) }
    val library by app.library.collectAsState()
    val online by app.connection.online.collectAsState()
    val loginRefused by app.connection.loginRefused.collectAsState()
    val sleep by player.sleep.collectAsState()
    var fullOpen by remember { mutableStateOf(false) }
    val playerVisibility = remember { androidx.compose.animation.core.MutableTransitionState(false) }
    var revealing by remember { mutableStateOf(false) }
    val flight = com.tonihk00.clearplay.ui.player.LocalArtFlight.current ?: remember { com.tonihk00.clearplay.ui.player.ArtFlight() }
    val closeSlide = remember(flight) { flight.closeSpec<androidx.compose.ui.unit.IntOffset>(BackMotion.MS, BackMotion.Easing) }
    val closeFade = remember(flight) { flight.closeSpec<Float>(250, androidx.compose.animation.core.FastOutSlowInEasing) }
    val closeShown = remember(flight) { flight.closeSpec<Float>(BackMotion.MS, BackMotion.Easing) }
    var menuSong by remember { mutableStateOf<Song?>(null) }
    var addingServer by remember { mutableStateOf(false) }
    // A settings backup restored in phone-only mode: sign-in opens with its address and user name.
    var loginPrefill by remember { mutableStateOf<com.tonihk00.clearplay.data.SettingsBackup.Server?>(null) }
    var dockHeight by remember { mutableStateOf(0.dp) }
    // 1.6.7 §1: the Continue pill's settled height plus its gap (0 without a pill): set by
    // HandoffPills once the pill has finished appearing and once it has finished leaving.
    var pillInset by remember { mutableStateOf(0.dp) }
    val density = LocalDensity.current
    player.library = { app.library.value }

    suspend fun songsOf(albums: List<Album>): List<Song> {
        val lib = app.library.value ?: return emptyList()
        return coroutineScope {
            albums.map { a -> async { a.song.ifEmpty { runCatching { lib.album(a.id).song }.getOrDefault(emptyList()) } } }.awaitAll().flatten()
        }
    }

    val actions = remember(nav, player, client) {
        object : UiActions {
            override fun openAlbum(id: String) { fullOpen = false; nav.navigate("album/${URLEncoder.encode(id, "UTF-8")}") }
            override fun openArtist(id: String) { fullOpen = false; nav.navigate("artist/${URLEncoder.encode(id, "UTF-8")}") }
            override fun openPlaylist(id: String) = nav.navigate("playlist/${URLEncoder.encode(id, "UTF-8")}")
            override fun openGenre(name: String) = nav.navigate("genre/${URLEncoder.encode(name, "UTF-8")}")
            override fun openDecade(start: Int) = nav.navigate("decade/$start")
            override fun play(songs: List<Song>, index: Int, shuffle: Boolean, queue: String?) = player.play(songs, index, shuffle, queue)
            override fun togglePlay() = player.togglePlay()
            override fun playNext(songs: List<Song>) {
                player.playNext(songs)
                toast.show(if (songs.size == 1) "Playing next: ${songs[0].title}" else "${plural(songs.size, "song")} play next")
            }
            override fun addToQueue(songs: List<Song>) {
                player.addToQueue(songs)
                toast.show(if (songs.size == 1) "Added to queue: ${songs[0].title}" else "${plural(songs.size, "song")} added to queue")
            }
            override fun shuffleLibrary() {
                player.shuffleLibrary()
                toast.show("Shuffling your library")
            }
            /** The radio still waiting for its songs: a newer Start radio replaces it (the last tap wins). */
            private var radioJob: kotlinx.coroutines.Job? = null

            override fun startRadio(seed: com.tonihk00.clearplay.player.Radio.Seed) {
                val source = app.similarSource() ?: return
                radioJob?.cancel()
                radioJob = scope.launch {
                    // Like the desktop: the radio turns on Keep playing similar music, then plays (Radio.start,
                    // shared with Android Auto's Start radio rows).
                    val started = com.tonihk00.clearplay.player.Radio.start(
                        source, seed,
                        similarOn = { app.settings.update { it.copy(similarMusic = true) } },
                    ) { songs, title -> player.play(songs, 0, queue = title) }
                    if (!started) toast.show(com.tonihk00.clearplay.player.Radio.nothingFound(seed))
                }
            }
            override fun songMenu(song: Song) { menuSong = song }
            override fun toggleLike(song: Song) {
                if (client == null) return toast.show("Likes need your server")
                app.toggleLike(song)
            }
            override fun rate(song: Song, stars: Int) {
                if (client == null) return toast.show("Ratings need your server")
                app.rate(song, stars)
            }
            override fun download(songs: List<Song>) {
                val c = client
                if (c == null || !app.connection.online.value) return toast.show("Downloading needs your server")
                val st = app.settings.state.value
                app.downloads.download(c, songs, st.downloadBitrate, st.format.param)
                toast.show(if (st.downloadWifiOnly && !isUnmetered(context)) "Will download on Wi-Fi" else "Downloading ${plural(songs.size, "song")}")
            }
            override fun removeDownload(songs: List<Song>) {
                app.downloads.remove(songs.map { it.id })
                toast.show("Removed ${plural(songs.size, "download")}")
            }
            override fun albums(albums: List<Album>, action: AlbumBulk) {
                scope.launch {
                    val songs = songsOf(albums)
                    if (songs.isEmpty()) return@launch toast.show("Nothing to play")
                    when (action) {
                        AlbumBulk.Play -> player.play(songs)
                        AlbumBulk.Shuffle -> player.play(songs, shuffle = true)
                        AlbumBulk.PlayNext -> playNext(songs)
                        AlbumBulk.AddToQueue -> addToQueue(songs)
                        AlbumBulk.Download -> download(songs)
                        AlbumBulk.RemoveDownload -> removeDownload(songs.filter { dlStates[it.id] != null })
                    }
                }
            }
        }
    }

    // Launcher shortcuts (also the one that started the app: replayed once to this collector).
    val shortcutActions = remember(player) {
        com.tonihk00.clearplay.ShortcutActions(
            signedIn = { true },
            whenConnected = { block -> player.whenConnected { block() } },
            shuffleLibrary = { actions.shuffleLibrary() },
            resume = { player.resume() },
            openDownloads = {
                fullOpen = false
                libraryTab = com.tonihk00.clearplay.ui.library.DownloadsTabIndex
                nav.navigate(Tab.Library.route) {
                    popUpTo(Tab.Library.route) { inclusive = false }
                    launchSingleTop = true
                }
            },
            onNothingToResume = { toast.show("Nothing to resume") },
        )
    }
    // "Couldn't play …" and other playback messages from the player service.
    LaunchedEffect(toast) { app.playbackMessages.collect { toast.show(it) } }
    // The home-screen widget's cover or title: the full player, once the player knows its song.
    LaunchedEffect(Unit) {
        app.openPlayerRequests.collect {
            app.openPlayerRequests.resetReplayCache()
            // With the app killed nothing is loaded yet: the saved queue, paused (as Resume does).
            kotlinx.coroutines.withTimeoutOrNull(5_000) {
                while (player.state.value.current == null) {
                    player.resume(play = false)
                    if (player.state.value.current == null) kotlinx.coroutines.delay(300)
                }
            }?.let { fullOpen = true }
        }
    }
    LaunchedEffect(shortcutActions) {
        app.shortcutRequests.collect { action ->
            app.shortcutRequests.resetReplayCache()
            shortcutActions.handle(action)
        }
    }

    // Lyrics for the current song: what the server answers (a downloaded song's saved copy follows
    // it: LyricsSync), or the copy saved with a download when there is no answer.
    // Asked again each time a song starts (state.starts), also the same song played again or
    // repeated (1.6.7 §2), not on pause/resume or a seek. The same song keeps its lyrics on screen
    // while asking (no Loading in between); only the new answer replaces them.
    var lyrics by remember { mutableStateOf<LyricsState>(LyricsState.None) }
    var lyricsFor by remember { mutableStateOf<String?>(null) }
    val current = state.current
    LaunchedEffect(current?.id, state.starts, library, online) {
        if (current == null) { lyrics = LyricsState.None; lyricsFor = null; return@LaunchedEffect }
        if (lyricsFor != current.id) lyrics = LyricsState.Loading
        lyricsFor = current.id
        val lib = library
        val asked = lib?.serverAnswers == true
        val result = lib?.lyrics(current) ?: com.tonihk00.clearplay.data.api.LyricsResult.Failed(null)
        val l = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            com.tonihk00.clearplay.data.LyricsSync.resolve(
                result, remote = asked, downloaded = app.downloads.states.value[current.id]?.done == true,
                saved = app.downloads.lyrics, id = current.id,
            )
        }
        lyrics = l?.let { LyricsState.Ready(it) } ?: LyricsState.None
    }
    // Warm the big cover as soon as a song starts, so the full player opens without a blink.
    LaunchedEffect(current?.coverArt) {
        current?.coverArt?.let { art ->
            listOf(150, 600).forEach { size -> coverRequest(context, client, art, size)?.let { SingletonImageLoader.get(context).enqueue(it) } }
        }
    }

    val playingId = current?.id
    // What the pages need from here, in one stable holder: the NavHost's builder must never
    // change (a new builder rebuilds the graph, and one rebuilt in the middle of a page's
    // slide-out left the slide unfinished, so Back and the tabs stopped working).
    val pages = remember(nav) { PageArgs() }
    val logoutNow by androidx.compose.runtime.rememberUpdatedState(onLogout)
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    var miniHeight by remember { mutableStateOf(0.dp) }
    pages.bottom = dockHeight + pillInset + (if (liquid && current != null) miniHeight else 0.dp)
    pages.playingId = playingId
    pages.client = client
    pages.sleep = sleep
    pages.libraryTab = libraryTab
    pages.onLibraryTab = { libraryTab = it }
    pages.onLogout = { logoutNow() }
    pages.onAddServer = { addingServer = true }
    pages.onOpenLiveCovers = { nav.navigate("settings/livecovers") { launchSingleTop = true } }
    pages.onOpenBackup = { nav.navigate("settings/backup") { launchSingleTop = true } }
    pages.onOpenAppIcon = { nav.navigate("settings/appicon") { launchSingleTop = true } }
    pages.onOpenWidget = { nav.navigate("settings/widget") { launchSingleTop = true } }
    pages.onOpenWidgetEditor = { id -> nav.navigate("settings/widget/$id") { launchSingleTop = true } }
    pages.toast = toast::show
    pages.onSignInPrefill = { loginPrefill = it; addingServer = true }
    pages.covered = fullOpen || sheetHost.showing || addingServer
    // Live covers: what covers their places now.
    val liveScene = remember { com.tonihk00.clearplay.ui.components.LiveScene() }
    liveScene.pageCovered = fullOpen || sheetHost.showing || addingServer
    @OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
    val imeUp = androidx.compose.foundation.layout.WindowInsets.isImeVisible
    liveScene.barShown = !fullOpen && !imeUp
    // A place switched off lets go of its player at once; all four off: the engine goes too.
    com.tonihk00.clearplay.ui.components.LiveCoverSwitches(settings.liveCovers, app::liveCoversOrNull, app::closeLiveCovers)
    val streamCap = remember(settings, online) { app.streamBitrate().takeIf { it > 0 }?.let { it to settings.format.param } }

    CompositionLocalProvider(
        LocalActions provides actions,
        LocalDownloadStates provides dlStates,
        com.tonihk00.clearplay.ui.LocalPendingDownloads provides remember(dlPending, client, online) {
            com.tonihk00.clearplay.ui.PendingWork(dlPending, client?.takeIf { online }?.let { c -> { app.downloads.retryFailed(c) } })
        },
        LocalPlaybackSource provides settings.playbackSource,
        LocalNowPlaying provides NowPlaying(current?.albumId, state.isPlaying),
        LocalDownloadedSongs provides dlSongs,
        LocalLibrary provides library,
        LocalOnline provides (client == null || online),
        com.tonihk00.clearplay.ui.LocalLoginRefused provides (client != null && loginRefused),
        LocalToast provides toast::show,
        LocalConnectionLost provides { app.connection.recheck() },
        com.tonihk00.clearplay.ui.components.LocalSheetHost provides sheetHost,
        com.tonihk00.clearplay.ui.LocalLogInAgain provides { addingServer = true },
        com.tonihk00.clearplay.ui.components.LocalLiveSettings provides settings.liveCovers,
        com.tonihk00.clearplay.ui.components.LocalLiveScene provides liveScene,
        com.tonihk00.clearplay.ui.player.LocalArtFlight provides flight,
    ) {
        Box(Modifier.fillMaxSize()) {
            // Everything under the dock is a Haze source, so the bars can blur it. The dock (and
            // the toast / pills above it) and the full player are sources too, on higher layers:
            // the bars blur only the page (zIndex 0), a sheet blurs everything under it.
            // While the fullscreen player covers them, the page and dock are hidden from TalkBack;
            // while a sheet shows, everything under it is (it is a dialog).
            val sheetShowing = sheetHost.showing
            sheetHost.overFullPlayer = fullOpen && current != null
            val hidden = if (fullOpen || sheetShowing) Modifier.clearAndSetSemantics {} else Modifier
            // While the player fully covers the app, don't draw the page or the blurred bars at
            // all (they redrew on every progress tick behind an opaque screen). They come back
            // the moment the player starts moving.
            playerVisibility.targetState = fullOpen && current != null
            com.tonihk00.clearplay.ui.player.UndoTimeout(controls)
            // The cover that travels between the mini player and the full player.
            val flightSong = current?.let { "${it.id}|${it.coverArt}|${client?.server?.baseUrl}" }
            androidx.compose.runtime.SideEffect { flight.song = flightSong }
            val coverKeys = remember(context, client, current?.coverArt) { coverMemoryKeys(context, client, current?.coverArt) }
            val covers = {
                val song = current
                if (reduce || imeUp || song == null || liveCoverOf(app, settings.liveCovers, song)) {
                    com.tonihk00.clearplay.ui.player.ArtFlight.Covers(flightSong, emptyList(), best = true)
                } else coversInMemory(context, flightSong, coverKeys)
            }
            val openFromMini = { flight.opening(covers); fullOpen = true }
            val covered = playerVisibility.currentState && playerVisibility.isIdle && playerVisibility.targetState && !revealing
            liveScene.barDrawn = !covered && !imeUp
            val skipDraw = Modifier.drawWithContent { if (!covered) drawContent() }
            val pageBackdrop = com.tonihk00.clearplay.ui.components.rememberBlurredCover(current?.coverArt)
            sheetHost.backdrop = pageBackdrop
            // Liquid: keep the full-page input allocated across press/release (Auto would tear down
            // the shared layer every time the active lens, a second consumer, disappears), except
            // while the page scrolls (HazePage).
            val pageMotion = com.tonihk00.clearplay.ui.liquid.rememberPageMotion()
            val overPage = sheetShowing || menuSong != null
            androidx.compose.runtime.SideEffect { pageMotion.overlay(overPage) }
            com.tonihk00.clearplay.ui.liquid.HazePage(
                hazeState, LocalLiquidMode.current != LiquidMode.Off && haze != null, pageMotion,
                modifier = Modifier.fillMaxSize().then(skipDraw), after = hidden,
            ) {
                com.tonihk00.clearplay.ui.components.BackdropLayer(pageBackdrop, Modifier.underPages(nav))
                CompositionLocalProvider(
                    com.tonihk00.clearplay.ui.components.LocalPageBackdrop provides pageBackdrop,
                    com.tonihk00.clearplay.ui.liquid.LocalPageMotion provides pageMotion,
                ) {
                    AppNavHost(nav, pages)
                }
            }
            // The mini player and tab bar set the pages' bottom padding; the Continue pill adds its
            // height only once it has settled (shown, then gone: twice per pill). The toast and the
            // pill's animations must not change the padding (and with it the NavHost) every frame,
            // which left a page transition unfinished: Back and the tabs then did nothing.
            // Keep the regular navigation bar and its mobile lens outside the clear cluster.
            val cluster = if (LocalLiquidMode.current == LiquidMode.Full && !reduce && current != null) {
                Modifier.hazeGlassContainer(mergeDistance = PillGap)
            } else Modifier
            Column(
                Modifier.align(Alignment.BottomCenter).then(skipDraw).hazeSource(hazeState, zIndex = 1f)
                    .then(hidden).sideInsets().padding(bottom = dockHeight).then(cluster),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                // The queue itself offers Undo; here it is for a queue that is gone with its last song.
                if (current == null) com.tonihk00.clearplay.ui.player.UndoPill(controls, Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp))
                ToastHost(toast, haze, Modifier.padding(bottom = 8.dp))
                if (client != null) {
                    com.tonihk00.clearplay.ui.player.HandoffPills(
                        app.handoff, haze, onError = toast::show,
                        modifier = Modifier.padding(horizontal = 10.dp).padding(bottom = if (liquid) PillGap else 0.dp),
                        onSettledHeight = { px -> pillInset = if (px == 0) 0.dp else with(density) { px.toDp() } + PillGap },
                    )
                }
                if (liquid) {
                    MiniPlayer(state, controls, openFromMini, haze,
                        Modifier.onSizeChanged { miniHeight = with(density) { it.height.toDp() } }
                            .padding(horizontal = 10.dp).padding(bottom = PillGap))
                }
            }
            Box(Modifier.align(Alignment.BottomCenter).then(skipDraw).hazeSource(hazeState, zIndex = 1f).then(hidden).onSizeChanged { dockHeight = with(density) { it.height.toDp() } }) {
                CompositionLocalProvider(com.tonihk00.clearplay.ui.liquid.LocalPageMotion provides pageMotion) {
                    Box(Modifier.then(com.tonihk00.clearplay.ui.liquid.dockPresses(pageMotion))) {
                        Dock(nav, state, controls, haze, onOpen = openFromMini)
                    }
                }
            }
            AnimatedVisibility(
                playerVisibility,
                enter = slideInVertically(tween(if (reduce) 0 else Cp.ScreenMs, easing = Cp.EaseOutSoft)) { it } + fadeIn(tween(if (reduce) 0 else 200)),
                // Closing (its button, Back, the back gesture once the finger lifts): BackMotion.
                exit = if (reduce) slideOutVertically(BackMotion.spec(true)) { it } + fadeOut(tween(0))
                else slideOutVertically(closeSlide) { it } + fadeOut(closeFade),
            ) {
                // The same timing as the slide above, so the travelling cover and the player move as one.
                val shown = transition.animateFloat(
                    { if (targetState == androidx.compose.animation.EnterExitState.Visible) tween(if (reduce) 0 else Cp.ScreenMs, easing = Cp.EaseOutSoft) else if (reduce) tween(0) else closeShown },
                    label = "player shown",
                ) { if (it == androidx.compose.animation.EnterExitState.Visible) 1f else 0f }
                androidx.compose.runtime.DisposableEffect(flight, shown) {
                    flight.shown = shown
                    onDispose { flight.end(); flight.shown = null; flight.sheet = null; flight.pull = { 0f } }
                }
                Box(Modifier.hazeSource(hazeState, zIndex = 2f).then(if (sheetShowing) Modifier.clearAndSetSemantics {} else Modifier)) {
                    FullPlayer(state, controls, lyrics, onClose = { flight.closing(covers); flight.closed(); fullOpen = false },
                        // The page's blurred cover: the same song, so nothing is loaded and blurred twice.
                        backdrop = { com.tonihk00.clearplay.ui.components.BackdropLayer(pageBackdrop, dim = 0.05f, kept = true) }, sleep = sleep, streamCap = streamCap, onReveal = { revealing = it }, liveBlur = haze != null, open = fullOpen, onPull = { if (fullOpen) flight.closing(covers) })
                }
            }
            com.tonihk00.clearplay.ui.player.ArtFlightOverlay(flight, covers)
            menuSong?.let { SongMenu(it) { menuSong = null } }
            sheetHost.Overlay()
            if (addingServer) {
                BackHandler { addingServer = false; loginPrefill = null }
                Box(Modifier.fillMaxSize()) {
                    BackdropLayer(null, dim = 0.1f)
                    LoginScreen(
                        onLoggedIn = { srv ->
                            player.reset()
                            client?.let { app.libraryCache.clear(it.server) }
                            app.servers.saveAndActivate(srv)
                            addingServer = false
                            loginPrefill = null
                        },
                        initialUrl = loginPrefill?.url.orEmpty(),
                        initialUser = loginPrefill?.username.orEmpty(),
                    )
                    BackButton({ addingServer = false; loginPrefill = null })
                }
            }
        }
    }
}

/** A live cover is known for [song] and shows in the mini or the full player: that one is not copied. */
private fun liveCoverOf(app: ClearPlayApp, on: com.tonihk00.clearplay.data.LiveCoverSettings, song: com.tonihk00.clearplay.data.api.Song): Boolean {
    if (!on.nowPlayingBar && !on.fullPlayer) return false
    val q = com.tonihk00.clearplay.live.LiveCoverRules.forSong(song) ?: return false
    return app.liveCoversOrNull()?.known(q) != null
}

/** The names of [coverArt]'s sizes in the memory cache, biggest first. */
private fun coverMemoryKeys(context: android.content.Context, client: SubsonicClient?, coverArt: String?): List<coil3.memory.MemoryCache.Key?> =
    listOf(600, 300, 150).map { px ->
        coverArt?.let { com.tonihk00.clearplay.ui.components.coverRequest(context, client, it, px) }?.memoryCacheKey?.let { coil3.memory.MemoryCache.Key(it) }
    }

/** The covers under [keys] that are decoded already. Never loads anything. */
private fun coversInMemory(context: android.content.Context, song: String?, keys: List<coil3.memory.MemoryCache.Key?>): com.tonihk00.clearplay.ui.player.ArtFlight.Covers {
    val cache = coil3.SingletonImageLoader.get(context).memoryCache
    val found = keys.map { key -> (key?.let { cache?.get(it) }?.image as? coil3.BitmapImage)?.bitmap }
    return com.tonihk00.clearplay.ui.player.ArtFlight.Covers(song, found.filterNotNull(), best = found.first() != null)
}

private fun isUnmetered(context: android.content.Context): Boolean {
    val cm = context.getSystemService(android.net.ConnectivityManager::class.java) ?: return true
    return cm.getNetworkCapabilities(cm.activeNetwork)?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ?: false
}

/** Values the pages read (state, so only the pages recompose when they change, never the NavHost's graph). */
@androidx.compose.runtime.Stable
/** Room left between a page's last row and the Continue pill above the dock (1.6.7 §1). */
private val PillGap = 8.dp

private class PageArgs {
    var bottom by mutableStateOf(0.dp)
    var playingId by mutableStateOf<String?>(null)
    var client by mutableStateOf<SubsonicClient?>(null)
    var sleep by mutableStateOf<PlayerConnection.Sleep?>(null)
    var libraryTab by mutableStateOf(0)
    var onLibraryTab: (Int) -> Unit = {}
    var onLogout: () -> Unit = {}
    var onAddServer: () -> Unit = {}
    var onOpenLiveCovers: () -> Unit = {}
    var onOpenBackup: () -> Unit = {}
    var onOpenAppIcon: () -> Unit = {}
    var onOpenWidget: () -> Unit = {}
    var onOpenWidgetEditor: (Int) -> Unit = {}
    var toast: (String) -> Unit = {}
    var onSignInPrefill: (com.tonihk00.clearplay.data.SettingsBackup.Server) -> Unit = {}
    /** The full player, a sheet or the login covers the pages: Back belongs to that, not to a page. */
    var covered by mutableStateOf(false)
}

private fun dec(s: String?) = URLDecoder.decode(s.orEmpty(), "UTF-8")

/**
 * For what lies under the pages: drawn only while more than one page shows, i.e. while they cross-fade
 * or slide. Every page is an opaque sheet with the same backdrop (Page), so under a page at rest the
 * window's own was never seen. The GPU still filled the window with it (four layers), and each
 * glass's input with its part, on every scrolled frame. Read while drawing: nothing recomposes.
 */
@Composable
internal fun Modifier.underPages(nav: androidx.navigation.NavController): Modifier {
    val shown = nav.visibleEntries.collectAsState()
    return drawWithContent { if (shown.value.size != 1) drawContent() }
}

@Composable
private fun AppNavHost(nav: NavHostController, p: PageArgs) {
    val reduce = LocalReduceMotion.current
    val t = if (reduce) 0 else Cp.ScreenMs
    // Going back (the arrow, and the gesture once the finger lifts): BackMotion's timing.
    val back = if (reduce) 0 else BackMotion.MS
    val safe = rememberSafeBack(nav)
    val dispatcher = androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner.current?.navigationEventDispatcher
    val fingerDown = remember(dispatcher) {
        { dispatcher?.transitionState?.value is androidx.navigationevent.NavigationEventTransitionState.InProgress }
    }
    NavHost(
        nav, startDestination = Tab.Library.route,
        // Pages are opaque sheets (each paints the blurred cover). Opening one slides it in
        // from the right while the page below drifts a little left; going back (also the
        // Android back swipe, which follows the finger) slides it off to the right. Bottom-tab
        // switches simply cross-fade. Nothing scales.
        enterTransition = {
            if (isTabSwitch(initialState.destination.route, targetState.destination.route)) fadeIn(tween(t * 2 / 3))
            else slideInHorizontally(tween(t, easing = Cp.EaseOutSoft)) { it }
        },
        exitTransition = {
            if (isTabSwitch(initialState.destination.route, targetState.destination.route)) fadeOut(tween(t / 2))
            else slideOutHorizontally(tween(t, easing = Cp.EaseOutSoft)) { -it / 4 }
        },
        popEnterTransition = {
            if (isTabSwitch(initialState.destination.route, targetState.destination.route)) fadeIn(tween(t * 2 / 3))
            else slideInHorizontally(tween(back, easing = BackMotion.Easing)) { -it / 4 }
        },
        popExitTransition = {
            if (isTabSwitch(initialState.destination.route, targetState.destination.route)) fadeOut(tween(t / 2))
            else slideOutHorizontally(tween(back, easing = BackMotion.Easing)) { it }
        },
        // The Android back swipe has its own animations, which by default shrink the page.
        // Use the same slide: the page follows the finger off to the right and, once the finger
        // lifts, finishes (or returns) like the arrow: gestureSpec, BackMotion's timing.
        predictivePopEnterTransition = {
            if (reduce) slideInHorizontally(tween(0, easing = LinearEasing)) { -it / 4 }
            else slideInHorizontally(gestureSpec(fingerDown)) { -it / 4 }
        },
        predictivePopExitTransition = {
            if (reduce) slideOutHorizontally(tween(0, easing = LinearEasing)) { it }
            else slideOutHorizontally(gestureSpec(fingerDown)) { it }
        },
    ) {
        composable(Tab.Library.route) {
            val libraryHaze = com.tonihk00.clearplay.ui.liquid.surfaceHaze()
            TabPage(libraryHaze) {
                LibraryScreen(p.bottom, p.playingId, tab = p.libraryTab,
                    onTab = { p.onLibraryTab(it) }, libraryHaze = libraryHaze)
            }
        }
        composable(Tab.Search.route) { TabPage { SearchScreen(p.bottom, p.playingId) } }
        composable(Tab.Stats.route) { TabPage { StatsScreen(p.bottom) } }
        composable(Tab.Settings.route) { TabPage { SettingsRoute(p.client, p.bottom, p.sleep, { p.onLogout() }, { p.onAddServer() }, { p.onOpenLiveCovers() }, { p.onOpenBackup() }, { p.onOpenAppIcon() }, { p.onOpenWidget() }) } }
        composable("settings/appicon") {
            com.tonihk00.clearplay.ui.components.Page {
                val app = ClearPlayApp.instance
                val icon by app.appIcon.collectAsState()
                val scope = rememberCoroutineScope()
                com.tonihk00.clearplay.ui.settings.AppIconScreen(icon, { preset ->
                    scope.launch {
                        app.switchAppIcon(preset)
                        p.toast("Icon changed")
                    }
                }, p.bottom) { safe.back() }
            }
        }
        composable("settings/widget") {
            com.tonihk00.clearplay.ui.components.Page {
                val app = ClearPlayApp.instance
                val ctx = androidx.compose.ui.platform.LocalContext.current
                val icon by app.appIcon.collectAsState()
                val options by app.widgetOptions.all.collectAsState()
                val model by com.tonihk00.clearplay.widget.WidgetRepo.model.collectAsState()
                var placed by remember { mutableStateOf(com.tonihk00.clearplay.widget.WidgetPlacement.placed(ctx)) }
                // The list follows the home screen while the page is open (a widget added through "Add widget",
                // or removed meanwhile): read again every second, nothing else.
                LaunchedEffect(Unit) {
                    com.tonihk00.clearplay.widget.WidgetRepo.ensure(ctx)()
                    while (true) {
                        kotlinx.coroutines.delay(1_000)
                        placed = com.tonihk00.clearplay.widget.WidgetPlacement.placed(ctx)
                    }
                }
                com.tonihk00.clearplay.ui.settings.WidgetScreen(
                    placed, model ?: com.tonihk00.clearplay.widget.WidgetModel(com.tonihk00.clearplay.widget.WidgetView.NothingYet), options, icon.accent.toInt(),
                    canPin = remember { com.tonihk00.clearplay.widget.WidgetPlacement.canPin(ctx) },
                    onAdd = { com.tonihk00.clearplay.widget.WidgetPlacement.requestPin(ctx) },
                    onOpen = { id -> p.onOpenWidgetEditor(id) },
                    bottomPadding = p.bottom,
                ) { safe.back() }
            }
        }
        composable("settings/widget/{id}") { entry ->
            com.tonihk00.clearplay.ui.components.Page {
                val app = ClearPlayApp.instance
                val ctx = androidx.compose.ui.platform.LocalContext.current
                val id = entry.arguments?.getString("id")?.toIntOrNull() ?: -1
                val icon by app.appIcon.collectAsState()
                val options by app.widgetOptions.all.collectAsState()
                val model by com.tonihk00.clearplay.widget.WidgetRepo.model.collectAsState()
                val widget = remember(id) { com.tonihk00.clearplay.widget.WidgetPlacement.byId(ctx, id) }
                LaunchedEffect(Unit) { com.tonihk00.clearplay.widget.WidgetRepo.ensure(ctx)() }
                if (widget == null) {
                    // Removed from the home screen meanwhile.
                    LaunchedEffect(Unit) { safe.back() }
                } else {
                    com.tonihk00.clearplay.ui.settings.WidgetEditorScreen(
                        widget, model ?: com.tonihk00.clearplay.widget.WidgetModel(com.tonihk00.clearplay.widget.WidgetView.NothingYet),
                        options[id] ?: com.tonihk00.clearplay.widget.WidgetOptions(), icon.accent.toInt(),
                        onChange = { o -> com.tonihk00.clearplay.widget.WidgetRepo.setOptions(app, id, o) },
                        bottomPadding = p.bottom,
                    ) { safe.back() }
                }
            }
        }
        composable("settings/backup") {
            com.tonihk00.clearplay.ui.components.Page { BackupRoute(p.client, p.bottom, { p.onSignInPrefill(it) }) { safe.back() } }
        }
        composable("settings/livecovers") {
            com.tonihk00.clearplay.ui.components.Page {
                val app = ClearPlayApp.instance
                val s by app.settings.state.collectAsState()
                val scope = rememberCoroutineScope()
                com.tonihk00.clearplay.ui.settings.LiveCoversScreen(
                    s.liveCovers,
                    { change -> scope.launch { app.settings.update { it.copy(liveCovers = change(it.liveCovers)) } } },
                    p.bottom,
                ) { safe.back() }
            }
        }
        composable("album/{id}", listOf(navArgument("id") { type = NavType.StringType })) {
            com.tonihk00.clearplay.ui.components.Page {
                AlbumScreen(dec(it.arguments?.getString("id")), p.bottom, p.playingId) { safe.back() }
            }
        }
        composable("artist/{id}", listOf(navArgument("id") { type = NavType.StringType })) {
            com.tonihk00.clearplay.ui.components.Page {
                ArtistScreen(dec(it.arguments?.getString("id")), p.bottom) { safe.back() }
            }
        }
        composable("playlist/{id}", listOf(navArgument("id") { type = NavType.StringType })) {
            com.tonihk00.clearplay.ui.components.Page {
                PlaylistScreen(dec(it.arguments?.getString("id")), p.bottom, p.playingId) { safe.back() }
            }
        }
        composable("decade/{start}", listOf(navArgument("start") { type = NavType.IntType })) {
            com.tonihk00.clearplay.ui.components.Page {
                com.tonihk00.clearplay.ui.library.DecadeScreen(it.arguments?.getInt("start") ?: 2000, p.bottom) { safe.back() }
            }
        }
        composable("genre/{name}", listOf(navArgument("name") { type = NavType.StringType })) {
            com.tonihk00.clearplay.ui.components.Page {
                GenreScreen(dec(it.arguments?.getString("name")), p.bottom, p.playingId) { safe.back() }
            }
        }
    }
    BackDuringTransition(nav, safe, p)
}

/**
 * Going back while a page is still sliding in is where NavHost goes wrong: its back swipe
 * *seeks* the half-finished transition (the page jumps left, ignores the finger and snaps away
 * on release), and even a plain pop at that moment reverses it badly (the page vanishes and the
 * screen flashes empty). So every "back" from a page waits until the page has settled (a few
 * hundred ms at most) and then pops normally: the page slides off to the right. While a page is
 * settling, the back swipe is taken by [TransitionBackHandler] (overlay priority, so it is asked
 * before NavHost); once settled, NavHost's own finger-following swipe is used.
 */
private class SafeBack(private val nav: NavHostController, private val scope: kotlinx.coroutines.CoroutineScope) {
    private var pending: kotlinx.coroutines.Job? = null

    fun back() {
        if (pending?.isActive == true) return
        val top = nav.currentBackStackEntry ?: return
        if (settled(top)) { nav.popBackStack(); return }
        pending = scope.launch {
            kotlinx.coroutines.withTimeoutOrNull(700) { top.lifecycle.currentStateFlow.first { it.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED) } }
            // Pop only if that page is still on top (the user may have navigated meanwhile).
            if (nav.currentBackStackEntry == top) nav.popBackStack()
        }
    }

    companion object {
        /** A NavHost entry is RESUMED only once its enter transition has finished. */
        fun settled(e: androidx.navigation.NavBackStackEntry) = e.lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)
    }
}

@Composable
private fun rememberSafeBack(nav: NavHostController): SafeBack {
    val scope = rememberCoroutineScope()
    return remember(nav) { SafeBack(nav, scope) }
}

@Composable
private fun BackDuringTransition(nav: NavHostController, safe: SafeBack, p: PageArgs) {
    // NavController.currentBackStack is @RestrictTo(LIBRARY_GROUP), used on purpose: only the whole
    // history tells whether a page can be popped (no public equivalent in navigation 2.10).
    // V166LintGuardTest pins its behaviour.
    @android.annotation.SuppressLint("RestrictedApi")
    val stack by nav.currentBackStack.collectAsState()
    val top = stack.lastOrNull()
    val canPop = stack.count { it.destination !is androidx.navigation.NavGraph } > 1
    var settled by remember { mutableStateOf(true) }
    LaunchedEffect(top) {
        if (top == null) { settled = true; return@LaunchedEffect }
        top.lifecycle.currentStateFlow.collect { settled = it.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED) }
    }
    val handler = remember(safe) { TransitionBackHandler(safe::back) }
    val dispatcher = androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner.current?.navigationEventDispatcher
    val idle = remember { kotlinx.coroutines.flow.MutableStateFlow<androidx.navigationevent.NavigationEventTransitionState>(androidx.navigationevent.NavigationEventTransitionState.Idle) }
    val transition by (dispatcher?.transitionState ?: idle).collectAsState()
    // Not while another handler's back is under way: NavHost's own back makes the page unsettled
    // (STARTED) as soon as it starts, and switching this overlay handler on then took the "back
    // done" away from NavHost. The page stayed half-popped and no Back reached the app any more
    // (the "stuck page"; in 1.6.1 also: the song menu over the full player ignored Back).
    val othersBack = transition is androidx.navigationevent.NavigationEventTransitionState.InProgress && !handler.swiping
    // Never while something covers the pages: this handler has overlay priority, so it would take
    // Back from the song menu, the sleep timer or the full player and pop a page nobody sees.
    handler.isBackEnabled = canPop && !p.covered && !othersBack && (!settled || handler.swiping)
    androidx.compose.runtime.DisposableEffect(dispatcher, handler) {
        dispatcher?.addHandler(handler, androidx.navigationevent.NavigationEventDispatcher.PRIORITY_OVERLAY)
        onDispose { handler.remove() }
    }
}

/** Takes the back swipe while a page is settling; goes back (via [SafeBack]) when it completes. */
private class TransitionBackHandler(private val back: () -> Unit) :
    androidx.navigationevent.NavigationEventHandler<androidx.navigationevent.NavigationEventInfo>(
        androidx.navigationevent.NavigationEventInfo.None, false,
    ) {
    var swiping by mutableStateOf(false)
    override fun onBackStarted(event: androidx.navigationevent.NavigationEvent) { swiping = true }
    override fun onBackCompleted() { swiping = false; back() }
    override fun onBackCancelled() { swiping = false }
}

/** Mini player and tab bar, both frosted glass floating over the page. */
// Distinguish the first draw of the destination from unrelated in-flight frames.
@Composable
private fun TabPage(backdropHaze: HazeState? = null, content: @Composable () -> Unit) {
    val marker = remember {
        var pending = true
        Modifier.drawWithContent {
            if (pending) {
                pending = false
                android.os.Trace.beginSection("Rimelight.tab.draw")
                android.os.Trace.endSection()
            }
            drawContent()
        }
    }
    com.tonihk00.clearplay.ui.components.Page(marker, backdropHaze, content)
}

@Composable
private fun Dock(nav: NavHostController, state: PlayerState, controls: PlayerControls, haze: HazeState?, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    // The active tab is the last tab in the history (an album opened from Search belongs to Search).
    // currentBackStack is @RestrictTo, used on purpose (see BackDuringTransition).
    @android.annotation.SuppressLint("RestrictedApi")
    val stack by nav.currentBackStack.collectAsState()
    val selected = stack.lastOrNull { e -> Tab.entries.any { it.route == e.destination.route } }
        ?.let { e -> Tab.entries.first { it.route == e.destination.route } }
    DockContent(
        state, controls, haze, onOpen,
        selected = selected,
        onTab = { t ->
            if (t == selected) {
                // Tapping the current tab goes back to its first page.
                nav.popBackStack(t.route, inclusive = false)
            } else {
                android.os.Trace.beginSection("Rimelight.tab.switch")
                android.os.Trace.endSection()
                nav.navigate(t.route) {
                    popUpTo(Tab.Library.route) { saveState = true }
                    launchSingleTop = true
                    restoreState = true
                }
            }
        },
        modifier = modifier,
    )
}

@Composable
private fun DockContent(
    state: PlayerState,
    controls: PlayerControls,
    haze: HazeState?,
    onOpen: () -> Unit,
    selected: Tab?,
    onTab: (Tab) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier.fillMaxWidth().sideInsets().navigationBarsPadding().padding(horizontal = 10.dp).padding(bottom = 6.dp)) {
        if (LocalLiquidMode.current == LiquidMode.Off) MiniPlayer(state, controls, onOpen, haze, Modifier.padding(bottom = 8.dp))
        if (LocalLiquidMode.current != LiquidMode.Off) {
            com.tonihk00.clearplay.ui.liquid.GlassTabBar(selected?.ordinal ?: 0, haze, { onTab(Tab.entries[it]) }) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    TabLabel(Tab.entries[it], Color.White)
                }
            }
        } else {
            Row(
                Modifier.fillMaxWidth().liveGlass(haze, RoundedCornerShape(22.dp), opaque = true, tint = GlassTint.Neutral).padding(horizontal = 6.dp, vertical = 2.dp),
                horizontalArrangement = Arrangement.SpaceAround,
            ) {
                val size = sharedLabelSize()
                Tab.entries.forEach { t -> TabItem(t, t == selected, size) { onTab(t) } }
            }
        }
    }
}

@Composable
private fun TabItem(tab: Tab, selected: Boolean, labelSize: androidx.compose.ui.unit.TextUnit, onClick: () -> Unit) {
    val spec = tween<Color>(if (LocalReduceMotion.current) 0 else 150, easing = Cp.EaseOutSoft)
    val color by androidx.compose.animation.animateColorAsState(if (selected) Cp.TextStrong else Cp.TextFaint, spec, label = "tab")
    val fill by androidx.compose.animation.animateColorAsState(if (selected) Cp.Accent else Cp.Accent.copy(alpha = 0f), spec, label = "tab fill")
    Column(
        Modifier.padding(vertical = 6.dp)
            .clip(RoundedCornerShape(16.dp))
            .drawBehind { drawRect(fill) }
            .clickable(remember { MutableInteractionSource() }, null, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        TabLabel(tab, color, labelSize)
    }
}

/**
 * The size at which all four labels fit beside each other. At normal text sizes that is their own; at a very large one the
 * first three used to take the room and "Settings" was cut to "Sett".
 */
@Composable
private fun sharedLabelSize(): androidx.compose.ui.unit.TextUnit {
    val style = MaterialTheme.typography.labelMedium
    val density = LocalDensity.current
    val measurer = androidx.compose.ui.text.rememberTextMeasurer()
    val window = androidx.compose.ui.platform.LocalWindowInfo.current.containerSize.width
    return remember(style, density, window) {
        val need = Tab.entries.sumOf { measurer.measure(it.label, style, softWrap = false, maxLines = 1).size.width }
        // The dock's own margins (10 dp), the bar's (6 dp) and each label's (16 dp), both sides.
        val room = window - with(density) { (2 * 10 + 2 * 6 + 2 * 16 * Tab.entries.size).dp.roundToPx() }
        if (need <= room || room <= 0) style.fontSize else with(density) { (style.fontSize.toPx() * room / need).toSp() }
    }
}

@Composable
private fun TabLabel(tab: Tab, color: Color, size: androidx.compose.ui.unit.TextUnit = MaterialTheme.typography.labelMedium.fontSize) {
    CpIcon(tab.icon, size = 22.dp, tint = color)
    // One line always: at a large font size "Settings" wrapped letter by letter (2.0×); the
    // label shrinks just enough to fit instead. At normal sizes it fits, so nothing changes.
    Text(
        tab.label, style = MaterialTheme.typography.labelMedium, color = color, modifier = Modifier.padding(top = 3.dp),
        maxLines = 1, softWrap = false,
        autoSize = androidx.compose.foundation.text.TextAutoSize.StepBased(
            minFontSize = 8.sp, maxFontSize = size, stepSize = 0.5.sp,
        ),
    )
}

/** For screenshot tests: the dock without navigation. */
@Composable
internal fun DockPreview(state: PlayerState, selectedIndex: Int) {
    DockContent(state, object : PlayerControls {}, null, {}, Tab.entries[selectedIndex], {})
}

/** Settings page wired to the app: servers (with latency), settings, downloads, caches. */
@Composable
private fun SettingsRoute(client: SubsonicClient?, bottom: Dp, sleep: PlayerConnection.Sleep?, onLogout: () -> Unit, onAddServer: () -> Unit, onLiveCovers: () -> Unit, onBackup: () -> Unit, onAppIcon: () -> Unit, onWidget: () -> Unit) {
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
    var latency by remember { mutableStateOf<Map<String, Long?>>(emptyMap()) }
    var scanText by remember { mutableStateOf<String?>(null) }
    var scanning by remember { mutableStateOf(false) }
    fun describe(st: com.tonihk00.clearplay.data.api.ScanStatus) =
        st.lastScan?.let { "Last scan ${it.take(16).replace('T', ' ')} · ${"%,d".format(st.count).replace(',', ' ')} items" }
    LaunchedEffect(client) { scanText = runCatching { client?.scanStatus()?.let(::describe) }.getOrNull() }
    var imageBytes by remember { mutableStateOf(0L) }
    val loader = SingletonImageLoader.get(context)
    val askPhone = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        app.phone.refresh()
        scope.launch { app.settings.update { s -> s.copy(phoneMusic = true) } }
    }

    LaunchedEffect(servers) {
        latency = servers.associate { it.baseUrl to null }
        servers.forEach { srv ->
            launch {
                val t0 = System.nanoTime()
                val ok = runCatching { SubsonicClient(srv).ping() }.isSuccess
                latency = latency + (srv.baseUrl to if (ok) (System.nanoTime() - t0) / 1_000_000 else -1L)
            }
        }
    }
    fun coverBytes() = (loader.diskCache?.size ?: 0L) + (app.fullCovers.diskCache?.size ?: 0L)
    LaunchedEffect(Unit) {
        imageBytes = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { coverBytes() + app.libraryCache.size() }
    }

    val actions = remember(client) {
        object : com.tonihk00.clearplay.ui.settings.SettingsActions {
            override fun switchServer(s: com.tonihk00.clearplay.data.api.ServerConfig) {
                scope.launch {
                    app.player.reset()
                    client?.let { app.libraryCache.clear(it.server) }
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
                        app.libraryCache.clearAll()
                        if (live == null) com.tonihk00.clearplay.live.LiveCovers.clearDisk(app)
                        coverBytes() + app.libraryCache.size()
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
        com.tonihk00.clearplay.ui.settings.libraryLine(progress, stored?.songs, online)
    }
    val licence by androidx.compose.runtime.produceState<String?>(null) {
        value = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { com.tonihk00.clearplay.ui.settings.readAppLicence(app) }
    }
    // The Settings choice stays on the outgoing theme until its frame has been captured.
    val shown = if (LocalLiquidMode.current == LiquidMode.Off) AppTheme.Glass else AppTheme.LiquidGlass
    SettingsScreen(
        com.tonihk00.clearplay.ui.settings.SettingsUi(
            appIcon = appIcon,
            widgetsPlaced = widgetsPlaced,
            servers = servers, active = client?.server, latency = latency,
            settings = if (shown == settings.theme) settings else settings.copy(theme = shown),
            downloadCount = dlSongs.size, downloadBytes = dlBytes, imageCacheBytes = imageBytes,
            sleep = sleep, version = com.tonihk00.clearplay.BuildConfigInfo.versionName,
            versionCode = com.tonihk00.clearplay.BuildConfigInfo.versionCode,
            serverVersion = client?.takeIf { online }?.let { com.tonihk00.clearplay.ui.settings.serverLabel(it.serverType, it.serverVersion) },
            licence = licence,
            phoneSongs = if (app.phone.hasPermission()) phoneSongs.size else null,
            localMode = client == null,
            scan = scanText,
            scanning = scanning,
            library = library,
        ),
        actions, bottom,
    )
}

private val tabRoutes = setOf("library", "search", "stats", "settings")
private fun isTabSwitch(from: String?, to: String?) = from in tabRoutes && to in tabRoutes

/**
 * Settings → Back up and restore (1.6.5): the system's file pickers (no storage permission), the
 * file format in data/SettingsBackup.kt, and the preview before anything is written.
 */
@Composable
private fun BackupRoute(client: SubsonicClient?, bottom: Dp, onSignIn: (com.tonihk00.clearplay.data.SettingsBackup.Server) -> Unit, onBack: () -> Unit) {
    val app = ClearPlayApp.instance
    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    val toast = com.tonihk00.clearplay.ui.LocalToast.current
    val backup = com.tonihk00.clearplay.data.SettingsBackup
    // The file being restored and what it changes (shown in the preview; nothing written yet).
    var pending by remember { mutableStateOf<Pair<ByteArray, com.tonihk00.clearplay.data.SettingsBackup.Restore>?>(null) }
    val bitPerfectAvailable = com.tonihk00.clearplay.player.AudioPath.supported
    val save = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.CreateDocument("application/json"),
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val server = client?.server?.let { com.tonihk00.clearplay.data.SettingsBackup.Server(it.baseUrl, it.user) }
            val now = java.time.Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS).toString()
            val text = backup.export(app.settings.state.value, server, com.tonihk00.clearplay.BuildConfigInfo.versionName, now)
            val ok = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                runCatching { context.contentResolver.openOutputStream(uri, "wt")!!.use { it.write(text.encodeToByteArray()) } }.isSuccess
            }
            toast(if (ok) "Settings saved" else "Couldn't save the file")
        }
    }
    val open = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            // At most one byte more than the limit: a bigger file is refused without reading it all.
            val bytes = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                runCatching { context.contentResolver.openInputStream(uri)!!.use { readAtMost(it, backup.MAX_BYTES + 1) } }.getOrNull()
            }
            if (bytes == null) return@launch toast("Couldn't read the file")
            when (val r = backup.parse(bytes, app.settings.state.value, signedIn = client != null, bitPerfectAvailable = bitPerfectAvailable)) {
                is com.tonihk00.clearplay.data.SettingsBackup.Result.Error -> toast(r.message)
                is com.tonihk00.clearplay.data.SettingsBackup.Result.Ok -> pending = bytes to r.restore
            }
        }
    }
    com.tonihk00.clearplay.ui.settings.BackupScreen(
        onSave = { save.launch(backup.fileName(java.time.LocalDate.now().toString())) },
        // application/json, and anything as a fallback (many file apps call a .json file text/plain or octet-stream).
        onRestore = { open.launch(arrayOf("application/json", "*/*")) },
        bottomPadding = bottom,
        onBack = onBack,
    )
    pending?.let { (bytes, restore) ->
        com.tonihk00.clearplay.ui.settings.RestorePreviewSheet(
            restore,
            onRestore = {
                pending = null
                scope.launch {
                    // One update (all or nothing), read again against the settings as they are now.
                    app.settings.update { now ->
                        (backup.parse(bytes, now, signedIn = client != null, bitPerfectAvailable = bitPerfectAvailable) as? com.tonihk00.clearplay.data.SettingsBackup.Result.Ok)?.restore?.settings ?: now
                    }
                    toast("Settings restored")
                    if (client == null) restore.prefill?.let(onSignIn)
                }
            },
            onDismiss = { pending = null },
        )
    }
}

/** Up to [max] bytes of [input] (InputStream.readNBytes needs Android 13). */
private fun readAtMost(input: java.io.InputStream, max: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buf = ByteArray(8192)
    while (out.size() < max) {
        val n = input.read(buf, 0, minOf(buf.size, max - out.size()))
        if (n < 0) break
        out.write(buf, 0, n)
    }
    return out.toByteArray()
}
