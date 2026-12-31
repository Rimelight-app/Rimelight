package com.tonihk00.clearplay.ui.shell

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.rememberNavController
import coil3.SingletonImageLoader
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.LocalConnectionLost
import com.tonihk00.clearplay.ui.LocalDownloadStates
import com.tonihk00.clearplay.ui.LocalDownloadedSongs
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.LocalNowPlaying
import com.tonihk00.clearplay.ui.LocalOnline
import com.tonihk00.clearplay.ui.LocalPlaybackSource
import com.tonihk00.clearplay.ui.LocalToast
import com.tonihk00.clearplay.ui.NowPlaying
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.ToastHost
import com.tonihk00.clearplay.ui.components.ToastState
import com.tonihk00.clearplay.ui.components.coverRequest
import com.tonihk00.clearplay.ui.components.sideInsets
import com.tonihk00.clearplay.ui.library.BackButton
import com.tonihk00.clearplay.ui.library.PlaylistAsk
import com.tonihk00.clearplay.ui.library.PlaylistAskSheet
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.liquid.blurs
import com.tonihk00.clearplay.ui.login.LoginScreen
import com.tonihk00.clearplay.ui.player.SongMenu
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.glass.hazeGlassContainer
import dev.chrisbanes.haze.hazeSource
import dev.chrisbanes.haze.rememberHazeState
import kotlinx.coroutines.launch

/** Room left between a page's last row and the Continue pill above the dock (1.6.7 §1). */
private val PillGap = 8.dp

@Composable
internal fun MainScaffold(player: PlayerConnection, client: SubsonicClient?, onLogout: () -> Unit) {
    val app = ClearPlayApp.instance
    val context = LocalContext.current
    // Only while the app is on screen: with the screen off or the app in the background the
    // composition kept following every song change and loaded each song's lyrics (2 requests a
    // song) for a screen nobody saw. Back on screen, the state is current again at once.
    // Read in parts: a pause must not compose the whole app again, only what shows it.
    val state = player.state.collectAsStateWithLifecycle()
    val current by remember(state) { derivedStateOf { state.value.current } }
    val starts by remember(state) { derivedStateOf { state.value.starts } }
    val nav = rememberNavController()
    val scope = rememberCoroutineScope()
    val hazeState = rememberHazeState()
    val reduce = LocalReduceMotion.current
    val toast = remember { ToastState() }
    val controls = remember(player, client) { QueueServerControls(PlayerControlsImpl(player), scope, toast::show, client != null) }
    // Library's tab lives here, so a shortcut can open Library at Downloads.
    var libraryTab by androidx.compose.runtime.saveable.rememberSaveable { androidx.compose.runtime.mutableIntStateOf(0) }
    val settings by app.settings.state.collectAsState()
    val haze = if (settings.blurs()) hazeState else null
    // The song menu and sleep timer draw here, above the page, dock and full player (GlassSheet).
    val sheetHost = remember { com.tonihk00.clearplay.ui.components.SheetHost() }
    sheetHost.haze = haze
    val library by app.library.collectAsState()
    val online by app.connection.online.collectAsState()
    val loginRefused by app.connection.loginRefused.collectAsState()
    val sleep by player.sleep.collectAsState()
    var fullOpen by remember { mutableStateOf(false) }
    val playerVisibility = remember { androidx.compose.animation.core.MutableTransitionState(false) }
    var revealing by remember { mutableStateOf(false) }
    val flight = com.tonihk00.clearplay.ui.player.LocalArtFlight.current ?: remember { com.tonihk00.clearplay.ui.player.ArtFlight() }
    var menuSong by remember { mutableStateOf<Song?>(null) }
    // Outlives the activity: the sheet and its songs are there again after the phone was turned.
    val asks = com.tonihk00.clearplay.ui.screenCache()
    var playlistAsk by remember(client?.server?.baseUrl, client?.server?.user) {
        @Suppress("UNCHECKED_CAST")
        asks.map.getOrPut("ask@${client?.server?.user}@${client?.server?.baseUrl}") { mutableStateOf<PlaylistAsk?>(null) } as androidx.compose.runtime.MutableState<PlaylistAsk?>
    }
    var addingServer by remember { mutableStateOf(false) }
    // A settings backup restored in phone-only mode: sign-in opens with its address and user name.
    var loginPrefill by remember { mutableStateOf<com.tonihk00.clearplay.data.SettingsBackup.Server?>(null) }
    var dockHeight by remember { mutableStateOf(0.dp) }
    // 1.6.7 §1: the Continue pill's settled height plus its gap (0 without a pill): set by
    // HandoffPills once the pill has finished appearing and once it has finished leaving.
    var pillInset by remember { mutableStateOf(0.dp) }
    val density = LocalDensity.current
    player.library = { app.library.value }

    // An album's cover travels from its tile to the page and back. A tile is still in its place while the Library shows the same
    // tab and the same albums. Not with Remove animations, for a grey album or for one with a live cover.
    val motionOff by rememberUpdatedState(reduce)
    val travel = remember {
        CoverTravel(
            place = {
                listOf(libraryTab, (app.library.value as? com.tonihk00.clearplay.data.library.AppLibrary)?.stamp("album"),
                    if (libraryTab == com.tonihk00.clearplay.ui.library.DownloadsTabIndex) app.downloadedSongs.value else null, app.settings.state.value.albumSort)
            },
            may = { album ->
                val live = app.settings.state.value.liveCovers
                fun plays() = (live.albumPage || live.albumsGrid) &&
                    com.tonihk00.clearplay.live.LiveCoverRules.forAlbum(album)?.let { app.liveCoversOrNull()?.known(it) } != null
                !motionOff && app.playable.value.album(album.id) && !plays()
            },
        )
    }
    val backs = androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner.current?.navigationEventDispatcher
    val actions = remember(nav, player, client, backs) {
        AppActions(app, context, nav, player, client, scope, toast, closePlayer = { fullOpen = false }, openMenu = { menuSong = it }, backs = backs, travel = travel, ask = { menuSong = null; playlistAsk = it })
    }
    androidx.compose.runtime.DisposableEffect(actions) {
        backs?.addHandler(actions.backWhileOpening, androidx.navigationevent.NavigationEventDispatcher.PRIORITY_OVERLAY)
        onDispose { actions.backWhileOpening.remove() }
    }

    OutsideRequests(
        app, player, actions, toast,
        openDownloads = {
            fullOpen = false
            libraryTab = com.tonihk00.clearplay.ui.library.DownloadsTabIndex
            nav.navigate(Tab.Library.route) {
                popUpTo(Tab.Library.route) { inclusive = false }
                launchSingleTop = true
            }
        },
        openPlayer = { fullOpen = true },
    )

    val lyrics = rememberLyrics(app, current, starts, library, online)
    val lyricsTools = rememberLyricsTools(app, lyrics, client)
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
    actions.goBack = { pages.goBack() }
    val logoutNow by androidx.compose.runtime.rememberUpdatedState(onLogout)
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    var miniHeight by remember { mutableStateOf(0.dp) }
    pages.bottom = dockHeight + pillInset + (if (liquid && current != null) miniHeight else 0.dp)
    pages.playingId = playingId
    pages.client = client
    pages.sleep = sleep
    pages.libraryTab = libraryTab
    pages.onLibraryTab = { libraryTab = it }
    pages.albumSort = settings.albumSort
    pages.onAlbumSort = { sort -> scope.launch { app.settings.update { it.copy(albumSort = sort) } } }
    pages.onLogout = { logoutNow() }
    pages.onAddServer = { addingServer = true }
    pages.onOpenSettings = { page -> nav.navigate(page.route) { launchSingleTop = true } }
    pages.onOpenLiveCovers = { nav.navigate("settings/livecovers") { launchSingleTop = true } }
    pages.onOpenBackup = { nav.navigate("settings/backup") { launchSingleTop = true } }
    pages.onOpenAppIcon = { nav.navigate("settings/appicon") { launchSingleTop = true } }
    pages.onOpenWidget = { nav.navigate("settings/widget") { launchSingleTop = true } }
    pages.onOpenHistory = { nav.navigate("settings/history") { launchSingleTop = true } }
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
        LocalDownloadStates provides app.downloads.states.collectAsState(),
        com.tonihk00.clearplay.ui.LocalPlayable provides app.playable.collectAsState(),
        com.tonihk00.clearplay.ui.LocalOpened provides actions.opened,
        LocalPlaybackSource provides settings.playbackSource,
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
    ) { WhatPagesFollow(app, state, client, online) {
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
            // The same inside the player, between its pages: there the still cover travels when a live one plays, too.
            val stills = { com.tonihk00.clearplay.ui.player.PanelArt.Pictures(coversInMemory(context, flightSong, coverKeys).images, moving = current?.let { liveCoverOf(app, settings.liveCovers, it) } == true) }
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
                com.tonihk00.clearplay.ui.components.BackdropLayer(pageBackdrop, Modifier.underPages(nav, travel))
                CompositionLocalProvider(
                    com.tonihk00.clearplay.ui.components.LocalPageBackdrop provides pageBackdrop,
                    com.tonihk00.clearplay.ui.liquid.LocalPageMotion provides pageMotion,
                ) {
                    WithCoverTravel(travel) { AppNavHost(nav, pages) }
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
                if (current == null) com.tonihk00.clearplay.ui.player.UndoPill(controls, Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp), haze = haze)
                ToastHost(toast, haze, Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp))
                if (client != null) {
                    com.tonihk00.clearplay.ui.player.HandoffPills(
                        app.handoff, haze, onError = toast::show,
                        modifier = Modifier.padding(horizontal = 10.dp).padding(bottom = if (liquid) PillGap else 0.dp),
                        onSettledHeight = { px -> pillInset = if (px == 0) 0.dp else with(density) { px.toDp() } + PillGap },
                    )
                }
                if (liquid) {
                    Bar(state, controls, openFromMini, haze,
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
            PlayerLayer(
                state, controls, lyrics, sleep, streamCap, open = fullOpen, playerVisibility, flight, covers, stills, pageBackdrop, hazeState,
                wordByWord = settings.lyrics == com.tonihk00.clearplay.data.LyricsDisplay.Auto, lyricsTools = lyricsTools,
                liveBlur = haze != null, sheetShowing, onReveal = { revealing = it }, onClose = { fullOpen = false },
            )
            menuSong?.let { SongMenu(it) { menuSong = null } }
            (library as? AppLibrary)?.let { lib -> playlistAsk?.let { PlaylistAskSheet(it, lib, toast::show, { playlistAsk }) { next -> playlistAsk = next } } }
            lyricsTools.Sheets(app, lyrics, client)
            sheetHost.Overlay()
            if (addingServer) {
                BackHandler { addingServer = false; loginPrefill = null }
                Box(Modifier.fillMaxSize()) {
                    BackdropLayer(null, dim = 0.1f)
                    LoginScreen(
                        onLoggedIn = { srv ->
                            player.reset()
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
    } }
}

/**
 * What only some pages show and what changes by itself: what plays, finished downloads and those on their way.
 * Read here instead of in the scaffold, so a pause or a finished download composes those pages again and not
 * the app: [content] stays the same and is skipped.
 */
@Composable
private fun WhatPagesFollow(app: ClearPlayApp, state: State<PlayerState>, client: SubsonicClient?, online: Boolean, content: @Composable () -> Unit) {
    val now by remember(state) { derivedStateOf { NowPlaying(state.value.current?.albumId, state.value.isPlaying) } }
    val downloaded by app.downloadedSongs.collectAsState()
    val pending by app.downloads.pending.collectAsState()
    val phone by app.phone.songs.collectAsState()
    val settings by app.settings.state.collectAsState()
    CompositionLocalProvider(
        LocalNowPlaying provides now,
        LocalDownloadedSongs provides downloaded,
        // With "Use music on this phone" it is the library itself.
        com.tonihk00.clearplay.ui.LocalPhoneMusic provides if (client != null && settings.phoneMusic) phone else emptyList(),
        com.tonihk00.clearplay.ui.LocalPendingDownloads provides remember(pending, client, online) {
            com.tonihk00.clearplay.ui.PendingWork(pending, client?.takeIf { online }?.let { c -> { app.downloads.retryFailed(c) } })
        },
        content = content,
    )
}
