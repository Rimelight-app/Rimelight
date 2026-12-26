package com.tonihk00.clearplay.ui.shell

import android.content.Context
import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.BoundsTransform
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.core.FiniteAnimationSpec
import androidx.compose.animation.core.animateDp
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import androidx.lifecycle.Lifecycle
import androidx.navigation.NavBackStackEntry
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

    /** The page leaves another way (pulled down): it slides. */
    fun forget(page: String) { from -= page }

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
    internal fun settled() { if (!fingerDown()) { way = null; course = null } }

    /** Whether these are a grid and an album page over it, between which the cover travels: the grid fills the screen. */
    internal fun covers(pages: List<NavBackStackEntry>) = pages.size == 2 && (goes(pages[0].id, pages[1].id) || goes(pages[1].id, pages[0].id))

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
    internal val bounds = BoundsTransform { _, _ -> course?.run { ready(); join() } ?: BackMotion.spec() }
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
    // Everything on the page is faded by itself (ModulateAlpha), not the page as one picture: that picture was as big as
    // the screen and drawn anew in every frame, for the screen and once more for the glass bars' blur (Moto: 3 ms a
    // frame). Both pages have the same backdrop, so what could shine through each other hardly differs.
    Box(Modifier.graphicsLayer { alpha = fade; compositingStrategy = CompositingStrategy.ModulateAlpha }) {
        CompositionLocalProvider(LocalTravelPage provides remember(this@OnTravelPage, entry.id) { TravelPage(entry.id, this@OnTravelPage) }, content = content)
    }
}

/** A cover that may travel: its place in the shared picture and its corners on the way. Null: it stays where it is. */
class Traveller(val modifier: Modifier, val shape: Shape)

/** The cover of [album] in a grid: travels when it was the last one tapped there. */
@Composable
fun travellingTile(album: String): Traveller? {
    val travel = LocalCoverTravel.current ?: return null
    val page = LocalTravelPage.current ?: return null
    val mine by remember(travel, page, album) { derivedStateOf { travel.isLast(page.entry, album) } }
    return if (mine) traveller(travel, page, travel.key(page.entry, album), rest = Cp.Radius, away = PageCorner) else null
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

/** Rounded corners that change while they are drawn, without composing anything again. */
private class Corners(private val radius: State<Dp>) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline =
        RoundedCornerShape(radius.value).createOutline(size, layoutDirection, density)
}

/** [Cp.BigCoverShape]'s. */
private val PageCorner = 24.dp
