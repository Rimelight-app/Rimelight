package com.tonihk00.clearplay.ui.shell

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.unit.dp
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.navArgument
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.BackMotion
import com.tonihk00.clearplay.ui.gestureSpec
import com.tonihk00.clearplay.ui.library.AlbumScreen
import com.tonihk00.clearplay.ui.library.ArtistScreen
import com.tonihk00.clearplay.ui.library.GenreScreen
import com.tonihk00.clearplay.ui.library.LibraryScreen
import com.tonihk00.clearplay.ui.library.PlaylistScreen
import com.tonihk00.clearplay.ui.library.rememberHeldGlass
import com.tonihk00.clearplay.ui.search.SearchScreen
import com.tonihk00.clearplay.ui.settings.BackupRoute
import com.tonihk00.clearplay.ui.settings.SettingsRoute
import com.tonihk00.clearplay.ui.stats.StatsScreen
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.HazeState
import java.net.URLDecoder
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** The four pages of the tab bar. */
internal enum class Tab(val route: String, val label: String, val icon: Int) {
    Library("library", "Library", R.drawable.ic_library),
    Search("search", "Search", R.drawable.ic_search),
    Stats("stats", "Stats", R.drawable.ic_chart_line),
    Settings("settings", "Settings", R.drawable.ic_settings),
}

/** Values the pages read (state, so only the pages recompose when they change, never the NavHost's graph). */
@androidx.compose.runtime.Stable
internal class PageArgs {
    var bottom by mutableStateOf(0.dp)
    var playingId by mutableStateOf<String?>(null)
    var client by mutableStateOf<SubsonicClient?>(null)
    var sleep by mutableStateOf<PlayerConnection.Sleep?>(null)
    var libraryTab by mutableStateOf(0)
    var onLibraryTab: (Int) -> Unit = {}
    var albumSort by mutableStateOf(com.tonihk00.clearplay.data.AlbumSort.Name)
    var onAlbumSort: (com.tonihk00.clearplay.data.AlbumSort) -> Unit = {}
    val albumOrder = com.tonihk00.clearplay.ui.library.AlbumOrder()
    var onLogout: () -> Unit = {}
    var onAddServer: () -> Unit = {}
    var onOpenSettings: (com.tonihk00.clearplay.ui.settings.SettingsPage) -> Unit = {}
    var onOpenLiveCovers: () -> Unit = {}
    var onOpenBackup: () -> Unit = {}
    var onOpenAppIcon: () -> Unit = {}
    var onOpenWidget: () -> Unit = {}
    var onOpenHistory: () -> Unit = {}
    var onOpenWidgetEditor: (Int) -> Unit = {}
    var toast: (String) -> Unit = {}
    var onSignInPrefill: (com.tonihk00.clearplay.data.SettingsBackup.Server) -> Unit = {}
    /** The arrow of whatever page is on top (AppNavHost knows how). */
    var goBack: () -> Unit = {}
    /** The full player, a sheet or the login covers the pages: Back belongs to that, not to a page. */
    var covered by mutableStateOf(false)
}

private fun dec(s: String?) = URLDecoder.decode(s.orEmpty(), "UTF-8")

/**
 * For what lies under the pages: drawn only while more than one page shows, i.e. while they cross-fade
 * or slide. Every page is an opaque sheet with the same backdrop (Page), so under a page at rest the
 * window's own was never seen. The GPU still filled the window with it (four layers), and each
 * glass's input with its part, on every scrolled frame. Read while drawing: nothing recomposes.
 * Nor while an album's cover travels: the grid lies still under the page then and covers the window.
 */
@Composable
internal fun Modifier.underPages(nav: androidx.navigation.NavController, travel: CoverTravel? = null): Modifier {
    val shown = nav.visibleEntries.collectAsState()
    return drawWithContent { shown.value.let { if (it.size != 1 && travel?.covers(it) != true) drawContent() } }
}

/** Another of the app's four pages is open: the albums may take new places ([com.tonihk00.clearplay.ui.library.AlbumOrder]). */
@Composable
private fun AlbumsLeft(p: PageArgs) = LaunchedEffect(Unit) { p.albumOrder.leave() }

@Composable
internal fun AppNavHost(nav: NavHostController, p: PageArgs) {
    val reduce = LocalReduceMotion.current
    val t = if (reduce) 0 else Cp.ScreenMs
    // Going back (the arrow, and the gesture once the finger lifts): BackMotion's timing.
    val back = if (reduce) 0 else BackMotion.MS
    val safe = rememberSafeBack(nav)
    p.goBack = safe::back
    val dispatcher = androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner.current?.navigationEventDispatcher
    val fingerDown = remember(dispatcher) {
        { dispatcher?.transitionState?.value is androidx.navigationevent.NavigationEventTransitionState.InProgress }
    }
    val travel = LocalCoverTravel.current
    travel?.top = { nav.currentBackStackEntry?.id }
    // An album whose cover travels: the page fades over the grid meanwhile (OnTravelPage); NavHost only keeps both.
    fun androidx.compose.animation.AnimatedContentTransitionScope<androidx.navigation.NavBackStackEntry>.course() = travel?.course(initialState, targetState)
    // The same for going back: the page under it comes back.
    fun androidx.compose.animation.AnimatedContentTransitionScope<androidx.navigation.NavBackStackEntry>.goingBack(): CoverCourse? { if (!reduce) travel?.under = targetState.id; return course() }
    NavHost(
        nav, startDestination = Tab.Library.route,
        // Pages are opaque sheets (each paints the blurred cover). Opening one slides it in
        // from the right while the page below drifts a little left; going back (also the
        // Android back swipe, which follows the finger) slides it off to the right. Bottom-tab
        // switches simply cross-fade. Nothing scales.
        enterTransition = {
            if (isTabSwitch(initialState.destination.route, targetState.destination.route)) fadeIn(tween(t * 2 / 3))
            else course()?.let { EnterTransition.None }
                ?: slideInHorizontally(tween(t, easing = Cp.EaseOutSoft)) { it }
        },
        exitTransition = {
            if (isTabSwitch(initialState.destination.route, targetState.destination.route)) fadeOut(tween(t / 2))
            else course()?.let { ExitTransition.KeepUntilTransitionsFinished }
                ?: slideOutHorizontally(tween(t, easing = Cp.EaseOutSoft)) { -it / 4 }
        },
        popEnterTransition = {
            if (isTabSwitch(initialState.destination.route, targetState.destination.route)) fadeIn(tween(t * 2 / 3))
            else goingBack()?.let { EnterTransition.None }
                ?: slideInHorizontally(tween(back, easing = BackMotion.Easing)) { -it / 4 }
        },
        popExitTransition = {
            if (isTabSwitch(initialState.destination.route, targetState.destination.route)) fadeOut(tween(t / 2))
            else course()?.let { ExitTransition.KeepUntilTransitionsFinished }
                ?: slideOutHorizontally(tween(back, easing = BackMotion.Easing)) { it }
        },
        // The Android back swipe has its own animations, which by default shrink the page.
        // Use the same slide: the page follows the finger off to the right and, once the finger
        // lifts, finishes (or returns) like the arrow: gestureSpec, BackMotion's timing.
        predictivePopEnterTransition = {
            if (reduce) slideInHorizontally(tween(0, easing = LinearEasing)) { -it / 4 }
            else goingBack()?.let { EnterTransition.None }
                ?: slideInHorizontally(gestureSpec(fingerDown)) { -it / 4 }
        },
        predictivePopExitTransition = {
            if (reduce) slideOutHorizontally(tween(0, easing = LinearEasing)) { it }
            else course()?.let { ExitTransition.KeepUntilTransitionsFinished }
                ?: slideOutHorizontally(gestureSpec(fingerDown)) { it }
        },
    ) {
        composable(Tab.Library.route) {
            val libraryHaze = com.tonihk00.clearplay.ui.liquid.surfaceHaze()
            OnTravelPage(it) { TabPage(libraryHaze) {
                LibraryScreen(p.bottom, p.playingId, tab = p.libraryTab,
                    onTab = { p.onLibraryTab(it) }, libraryHaze = libraryHaze,
                    albumSort = p.albumSort, onAlbumSort = { p.onAlbumSort(it) }, albumOrder = p.albumOrder)
            } }
        }
        composable(Tab.Search.route) {
            val searchHaze = com.tonihk00.clearplay.ui.liquid.surfaceHaze()
            AlbumsLeft(p)
            TabPage(searchHaze) { SearchScreen(p.bottom, p.playingId, pageHaze = searchHaze) }
        }
        composable(Tab.Stats.route) {
            AlbumsLeft(p)
            TabPage { StatsScreen(p.bottom) }
        }
        @Composable fun settings(page: com.tonihk00.clearplay.ui.settings.SettingsPage?) = SettingsRoute(
            page, p.client, p.bottom, p.sleep, { p.onLogout() }, { p.onAddServer() }, { p.onOpenLiveCovers() }, { p.onOpenBackup() }, { p.onOpenAppIcon() }, { p.onOpenWidget() }, { p.onOpenHistory() },
            onOpen = { p.onOpenSettings(it) },
        ) { safe.back() }
        composable(Tab.Settings.route) {
            AlbumsLeft(p)
            TabPage { settings(null) }
        }
        for (page in com.tonihk00.clearplay.ui.settings.SettingsPage.entries) composable(page.route) {
            com.tonihk00.clearplay.ui.components.Page { settings(page) }
        }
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
        composable("settings/history") {
            com.tonihk00.clearplay.ui.components.Page { com.tonihk00.clearplay.ui.settings.VersionHistoryRoute(p.bottom) { safe.back() } }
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
            OnTravelPage(it) { com.tonihk00.clearplay.ui.components.Page {
                AlbumScreen(dec(it.arguments?.getString("id")), p.bottom, p.playingId) { safe.back() }
            } }
        }
        composable("artist/{id}", listOf(navArgument("id") { type = NavType.StringType })) {
            OnTravelPage(it) { com.tonihk00.clearplay.ui.components.Page {
                ArtistScreen(dec(it.arguments?.getString("id")), p.bottom) { safe.back() }
            } }
        }
        composable("playlist/{id}", listOf(navArgument("id") { type = NavType.StringType })) {
            // A row that is held while the list is edited, Undo and Done blur the page's backdrop too, only then.
            val held = rememberHeldGlass()
            com.tonihk00.clearplay.ui.components.Page(around = { backdrop -> held?.Backdrop(-1f, backdrop) ?: backdrop() }) {
                PlaylistScreen(dec(it.arguments?.getString("id")), p.bottom, p.playingId, held) { safe.back() }
            }
        }
        composable("decade/{start}", listOf(navArgument("start") { type = NavType.IntType })) {
            OnTravelPage(it) { com.tonihk00.clearplay.ui.components.Page {
                com.tonihk00.clearplay.ui.library.DecadeScreen(it.arguments?.getInt("start") ?: 2000, p.bottom) { safe.back() }
            } }
        }
        composable("rediscover/{ids}", listOf(navArgument("ids") { type = NavType.StringType })) {
            OnTravelPage(it) { com.tonihk00.clearplay.ui.components.Page {
                com.tonihk00.clearplay.ui.library.RediscoverScreen(dec(it.arguments?.getString("ids")).split('\n'), p.bottom) { safe.back() }
            } }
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
    com.tonihk00.clearplay.ui.components.Page(marker, backdropHaze, content = content)
}

private val tabRoutes = setOf("library", "search", "stats", "settings")
private fun isTabSwitch(from: String?, to: String?) = from in tabRoutes && to in tabRoutes
