package com.tonihk00.clearplay.ui.shell

import android.content.Context
import android.os.Build
import android.view.KeyEvent
import android.view.View
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.BoundsTransform
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.animateDp
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import androidx.core.view.ViewCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.navigation.NavBackStackEntry
import androidx.navigationevent.DirectNavigationEventInput
import androidx.navigationevent.NavigationEvent
import androidx.navigationevent.NavigationEventDispatcher
import androidx.navigationevent.NavigationEventTransitionState
import androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.ui.BackMotion
import com.tonihk00.clearplay.ui.theme.Cp

/**
 * How an album opens from a grid, on trial in the test builds of 1.8.0. Motion 1 is the app's slide. With motion 2
 * the album's cover travels from its tile to the page and back, also under the finger of a back swipe, while the
 * rest of the page fades in. Switched by five taps on the version in About; not in the settings backup.
 */
object AlbumTrial {
    /** Test builds are installed beside the app, under a name of their own. */
    fun offered(context: Context) = context.packageName != "com.tonihk00.clearplay"

    private fun saved(context: Context) = context.getSharedPreferences("album_trial", Context.MODE_PRIVATE)
    fun motion(context: Context): Int = if (offered(context)) saved(context).getInt("motion", 2) else 1
    /** Behind the version in About while the other motion than the usual one is on. */
    fun mark(context: Context): String = if (offered(context) && motion(context) == 1) " · motion 1" else ""
    fun switch(context: Context): Int = (3 - motion(context)).also { saved(context).edit { putInt("motion", it) } }

    const val TAPS = 5
}

/** Motion 2: which tile an open album page came from. Null with motion 1, which then costs nothing. */
val LocalCoverTravel = staticCompositionLocalOf<CoverTravel?> { null }

/** The page something is shown on. */
class TravelPage(val entry: String, val scope: AnimatedVisibilityScope)

val LocalTravelPage = compositionLocalOf<TravelPage?> { null }

/**
 * [place]: what must be the same for a tile to be still where it was tapped (the Library's tab, its albums).
 * [may]: whether an album's cover may travel now; asked on the way there and again on the way back.
 */
@Stable
class CoverTravel(private val place: () -> Any?, private val may: (Album) -> Boolean) {
    private class Tile(val grid: String, val album: Album, val place: Any?)

    internal lateinit var scope: SharedTransitionScope
    internal var fingerDown: () -> Boolean = { false }

    /** A tile was tapped and its page isn't open yet. */
    private var tapped: Tile? = null
    /** The tile an album page (by its entry in the back stack) was opened from. */
    private val from = mutableStateMapOf<String, Tile>()
    /** The tile tapped last on each page with a grid. */
    private val last = mutableStateMapOf<String, String>()

    fun tap(grid: String, album: Album) {
        tapped = if (may(album)) Tile(grid, album, place()) else null
        last[grid] = album.id
    }

    /** The page of [album] was opened as [page]: from the tile just tapped, or from anywhere else. */
    fun opened(album: String, page: String) {
        tapped?.takeIf { it.album.id == album }?.let { from[page] = it }
        tapped = null
    }

    /** The movement under way, and between which pages. */
    private var course: CoverCourse? = null
    private var way: Pair<String, String>? = null
    /** Its album page: the one that fades, over the grid. */
    private var fading: String? = null

    /** The movement from one page to the other, the same for everybody who asks; null: no cover travels, they slide. */
    fun course(a: NavBackStackEntry, b: NavBackStackEntry): CoverCourse? {
        val asked = a.id to b.id
        if (way != asked) {
            way = asked
            fading = if (goes(a.id, b.id)) b.id else a.id.takeIf { goes(b.id, a.id) }
            course = fading?.let { CoverCourse(fingerDown) }
        }
        return course
    }

    internal fun fades(page: String) = fading == page

    /** A page is at rest: the next movement is a new one. */
    internal fun settled() { if (!fingerDown()) { way = null; course = null; pulled = null; tied = null } }

    /** Whether these are a grid and an album page over it, between which the cover travels: the grid fills the screen. */
    internal fun covers(pages: List<NavBackStackEntry>) = pages.size == 2 && (goes(pages[0].id, pages[1].id) || goes(pages[1].id, pages[0].id))

    /** The page on top, by its entry in the back stack. */
    internal var top: () -> String? = { null }
    /** The album page a finger is pulling down: its cover is still in it, its tile only an empty place. */
    internal var pulled by mutableStateOf<String?>(null)
    /** The album page that is or was pulled down, until everything is at rest again: see [Tie]. */
    internal var tied by mutableStateOf<String?>(null)
    internal fun ties(entry: String) = tied?.let { it == entry || from[it]?.grid == entry } == true
    /** Whether [page]'s cover can travel to its tile now. */
    internal fun home(page: String) = from[page]?.let(::there) == true

    private fun goes(grid: String, page: String) = from[page]?.let { it.grid == grid && there(it) } == true
    private fun there(t: Tile) = t.place == place() && may(t.album)

    internal fun isLast(grid: String, album: String) = last[grid] == album
    internal fun keyOf(page: String): String? = from[page]?.let { key(it.grid, it.album.id) }
    internal fun key(grid: String, album: String) = "$grid|$album"
    private fun stillThere(key: Any) = from.values.any { key(it.grid, it.album.id) == key && there(it) }

    internal val config = object : SharedTransitionScope.SharedContentConfig {
        override val SharedTransitionScope.SharedContentState.isEnabled: Boolean get() = stillThere(key)
        // The library changed while the cover was on its way: it arrives.
        override val shouldKeepEnabledForOngoingAnimation get() = true
    }
    internal val bounds = BoundsTransform { _, _ -> course?.run { ready(running = tied != null && scope.isTransitionActive); join() } ?: BackMotion.spec() }
    internal fun <T> spec(): FiniteAnimationSpec<T> = course?.spec() ?: BackMotion.spec()
}

/** The pages, with motion 2 inside what lets a cover travel between them. The bars and the player lie above it. */
@Composable
internal fun WithCoverTravel(travel: CoverTravel?, pages: @Composable () -> Unit) {
    if (travel == null) return pages()
    val dispatcher = androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner.current?.navigationEventDispatcher
    travel.fingerDown = remember(dispatcher) { { dispatcher?.transitionState?.value is androidx.navigationevent.NavigationEventTransitionState.InProgress } }
    SharedTransitionLayout(Modifier.fillMaxSize()) {
        travel.scope = this
        CompositionLocalProvider(LocalCoverTravel provides travel, content = pages)
    }
}

/** What a page tells its covers with motion 2. */
@Composable
internal fun AnimatedVisibilityScope.OnTravelPage(entry: NavBackStackEntry, content: @Composable () -> Unit) {
    val travel = LocalCoverTravel.current ?: return content()
    // (Not the page's own transition: after a Back that was called off it never says it is at rest.)
    LaunchedEffect(travel, entry) { entry.lifecycle.currentStateFlow.collect { if (it == Lifecycle.State.RESUMED) travel.settled() } }
    val fade by transition.animateFloat({ travel.spec() }, label = "fade") { if (it == EnterExitState.Visible || !travel.fades(entry.id)) 1f else 0f }
    if (travel.ties(entry.id)) Tie(travel)
    // Everything on the page is faded by itself (ModulateAlpha), not the page as one picture: that picture was as big as
    // the screen and drawn anew in every frame, for the screen and once more for the glass bars' blur (Moto: 3 ms a
    // frame). Both pages have the same backdrop, so what could shine through each other hardly differs.
    Box(Modifier.graphicsLayer { alpha = fade; compositingStrategy = CompositingStrategy.ModulateAlpha }) {
        CompositionLocalProvider(LocalTravelPage provides remember(this@OnTravelPage, entry.id) { TravelPage(entry.id, this@OnTravelPage) }, content = content)
    }
}

/**
 * Nothing to see, but the same in both pages while one is pulled down. For Compose something travels between them from
 * the start then, and the cover doesn't have to wait a frame longer for that when the finger lifts.
 */
@Composable
private fun AnimatedVisibilityScope.Tie(travel: CoverTravel) = with(travel.scope) {
    Spacer(Modifier.sharedElement(rememberSharedContentState("tie"), this@Tie))
}

/** A cover that may travel: its place in the shared picture and its corners on the way. Null: it stays where it is. */
class Traveller(val modifier: Modifier, val shape: Shape)

/** The cover of [album] in a grid: travels when it was the last one tapped there. */
@Composable
fun travellingTile(album: String): Traveller? {
    val travel = LocalCoverTravel.current ?: return null
    val page = LocalTravelPage.current ?: return null
    val mine by remember(travel, page, album) { derivedStateOf { travel.isLast(page.entry, album) } }
    val key = travel.key(page.entry, album)
    val empty by remember(travel, key) { derivedStateOf { travel.pulled?.let(travel::keyOf) == key } }
    return if (mine && empty) Traveller(Modifier.drawWithContent {}, Cp.Shape)
    else if (mine) traveller(travel, page, key, rest = Cp.Radius, away = PageCorner) else null
}

/** The big cover of an album page that was opened from a tile. */
@Composable
fun travellingCover(): Traveller? {
    val travel = LocalCoverTravel.current ?: return null
    val page = LocalTravelPage.current ?: return null
    val key = travel.keyOf(page.entry) ?: return null
    return traveller(travel, page, key, rest = PageCorner, away = Cp.Radius)
}

@Composable
private fun traveller(travel: CoverTravel, page: TravelPage, key: String, rest: Dp, away: Dp): Traveller {
    val corner = page.scope.transition.animateDp({ travel.spec() }, label = "corner") { if (it == EnterExitState.Visible) rest else away }
    val modifier = with(travel.scope) {
        val state = rememberSharedContentState(key, travel.config)
        // On its way the cover is drawn above the pages and changes in every frame. Its place in the page shows nothing
        // then, but Android takes whatever changes there for new and drew all around it again: the tile's picture, and the
        // page for every glass on it (Moto: twice the render passes of the slide). From inside a layer that is fully
        // transparent it takes nothing. Two layers, because the one that changes tells its parent when the glass draws it
        // a second time: the outer one never changes.
        Modifier.graphicsLayer { alpha = if (state.isMatchFound && isTransitionActive) 0f else 1f }.graphicsLayer {}
            .sharedElement(state, page.scope, boundsTransform = travel.bounds)
    }
    return Traveller(modifier, remember(corner) { Corners(corner) })
}

/**
 * An album page pulled down with motion 2. It follows the finger as every page does; NavHost is told that a Back has
 * begun, so the grid lies under the page while it is held. Let go far enough, it goes back as after a back swipe: the
 * cover travels from where it is to its tile and the rest fades. Let go too early, that Back is called off.
 */
@Stable
class PullHome internal constructor(
    private val travel: CoverTravel, private val page: String, private val backs: NavigationEventDispatcher,
    private val life: Lifecycle, private val view: View,
) {
    /** Where the page is under the finger. */
    internal var offset: () -> Float = { 0f }
    /** Goes back as every page does. */
    internal var goBack: () -> Unit = {}
    /** Where the page was let go: it stays there while it fades, whatever a finger still does. */
    var left by mutableStateOf<Float?>(null)
        private set
    private var back: DirectNavigationEventInput? = null
    private var ownBack: (() -> Unit)? = null

    /** The page moved. (Pulled while it still opens: the Back begins once it is there.) */
    internal fun moved(to: Float) {
        if (left != null) return
        if (to <= 0f) return cancel()
        if (back != null || !life.currentState.isAtLeast(Lifecycle.State.RESUMED) || travel.top() != page || !travel.home(page)) return
        if (backs.transitionState.value is NavigationEventTransitionState.InProgress) return
        travel.pulled = page
        travel.tied = page
        back = DirectNavigationEventInput().also { backs.addInput(it); it.backStarted(NavigationEvent(swipeEdge = NavigationEvent.EDGE_NONE)) }
        // While one Back is under way the others aren't heard: the system's own counts as letting go.
        ownBack = view.onSystemBack { if (!leave()) goBack() }
    }

    /** Let go far enough. False: the page has to go back by itself. */
    internal fun leave(): Boolean {
        if (left != null) return true
        // The tile is gone (the library changed meanwhile): the page slides off, as without it.
        if (!travel.home(page)) { cancel(); return false }
        // Another page opened meanwhile: that one stays.
        if (back != null && travel.top() != page) { cancel(); return true }
        left = offset()
        end { travel.pulled = null; it.backCompleted() }
        return travel.top() != page
    }

    internal fun cancel() = end { it.backCancelled() }

    private fun end(how: (DirectNavigationEventInput) -> Unit) {
        val b = back ?: return
        back = null
        ownBack?.invoke()
        ownBack = null
        how(b)
        backs.removeInput(b)
    }
}

/** For an album page that was opened from a tile; null: it is pulled down like every page. */
@Composable
internal fun rememberPullHome(): PullHome? {
    val travel = LocalCoverTravel.current ?: return null
    val page = LocalTravelPage.current?.entry ?: return null
    if (travel.keyOf(page) == null) return null
    val backs = LocalNavigationEventDispatcherOwner.current?.navigationEventDispatcher ?: return null
    val life = LocalLifecycleOwner.current.lifecycle
    val view = LocalView.current
    val home = remember(travel, page, backs, life, view) { PullHome(travel, page, backs, life, view) }
    DisposableEffect(home) { onDispose { home.cancel() } }
    return home
}

/** Calls [then] for the system's Back, before anybody else is asked, until the returned function is called. */
private fun View.onSystemBack(then: () -> Unit): () -> Unit {
    if (Build.VERSION.SDK_INT >= 33) {
        val dispatcher = findOnBackInvokedDispatcher() ?: return {}
        val callback = OnBackInvokedCallback { then() }
        dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_OVERLAY, callback)
        return { dispatcher.unregisterOnBackInvokedCallback(callback) }
    }
    val key = ViewCompat.OnUnhandledKeyEventListenerCompat { _, e ->
        (e.keyCode == KeyEvent.KEYCODE_BACK).also { if (it && e.action == KeyEvent.ACTION_DOWN && e.repeatCount == 0) then() }
    }
    ViewCompat.addOnUnhandledKeyEventListener(this, key)
    return { ViewCompat.removeOnUnhandledKeyEventListener(this, key) }
}

/** Rounded corners that change while they are drawn, without composing anything again. */
private class Corners(private val radius: State<Dp>) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline =
        RoundedCornerShape(radius.value).createOutline(size, layoutDirection, density)
}

/** [Cp.BigCoverShape]'s. */
private val PageCorner = 24.dp
