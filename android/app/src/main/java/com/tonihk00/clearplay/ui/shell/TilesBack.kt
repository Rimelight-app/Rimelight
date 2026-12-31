package com.tonihk00.clearplay.ui.shell

import android.content.res.Configuration
import androidx.compose.animation.EnterExitState
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.State
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.LayoutDirection
import com.tonihk00.clearplay.ui.screenCache

/** What a grid of albums looked like when its page was left: how high each tile on screen was, and in which half it stood. */
internal class TilesLeft(val on: Configuration, val tiles: Map<Any, Tile>) {
    class Tile(val height: Int, val right: Boolean)
}

/**
 * Going back to a grid of albums made all its tiles in one frame, the longest of the whole way (half of it was theirs), while
 * the page that is left still hid them. Now the first frame has the tile a cover travels to, and an empty place of exactly
 * the same size for each of the others, so nothing stands elsewhere than before. The next frame fills the left half of the
 * grid, the one after it the right half: the page that slides off uncovers them in this order.
 *
 * Nobody sees an empty place: whatever the page has uncovered ([uncovered]) is filled before that very frame is drawn, however
 * late the frames come.
 */
@Stable
internal class TilesBack internal constructor(private val left: TilesLeft, private val fades: Boolean, first: Int, private val travelsTo: (Any) -> Boolean) {
    internal var frame by mutableIntStateOf(first)
    /** How far the page on top has gone, 0 to 1, and whether it fades (then all of the grid shows through). */
    internal var gone: State<Float>? by mutableStateOf(null)
    internal val halves by derivedStateOf { maxOf(frame, uncovered(gone?.value ?: 0f, fades)) }

    /** How high the empty place of the tile [key] is; null: the tile itself is due. */
    fun placeOf(key: Any): Int? {
        if (halves >= ALL) return null
        val tile = left.tiles[key] ?: return null
        return if (travelsTo(key) || halves > (if (tile.right) 1 else 0)) null else tile.height
    }
}

private const val ALL = 2
private const val KEPT = "tiles"

/** How many halves of the grid can be seen, from the left, when the page over it is [gone] so far. It slides to the right, and the grid comes a quarter of the way with it. */
internal fun uncovered(gone: Float, fades: Boolean): Int = when {
    gone <= 0f -> 0
    fades || gone >= 0.5f - (1f - gone) / 4f -> ALL
    else -> 1
}

/** For a [grid] of albums; [album]: which one a tile's key stands for. Null: it has all its tiles at once. */
@Composable
internal fun rememberTilesBack(grid: LazyGridState, album: (Any) -> String = { it as String }): TilesBack? {
    val travel = LocalCoverTravel.current ?: return null
    val page = LocalTravelPage.current ?: return null
    val kept = screenCache().map
    val on = LocalConfiguration.current
    val fromLeft = LocalLayoutDirection.current == LayoutDirection.Ltr
    val back = remember(grid) {
        (kept.remove(KEPT) as? TilesLeft)?.takeIf { it.on == on && travel.comesBack(page) }?.let { left ->
            val fades = travel.joins(page.entry)
            // Under a finger the page may have slid a little already.
            TilesBack(left, fades, if (!fades && travel.fingerDown()) 1 else 0) { fades && travel.isLast(page.entry, album(it)) }
        }
    }
    DisposableEffect(grid, on) {
        onDispose {
            val items = grid.layoutInfo.visibleItemsInfo
            val middle = (items.maxOfOrNull { it.offset.x + it.size.width } ?: 0) / 2
            kept[KEPT] = TilesLeft(Configuration(on), items.associate { it.key to TilesLeft.Tile(it.size.height, fromLeft && it.offset.x >= middle) })
        }
    }
    if (back != null) Fill(back, travel, page)
    return back
}

/** By itself, so that the page around the grid isn't composed again with it. */
@Composable
private fun Fill(back: TilesBack, travel: CoverTravel, page: TravelPage) {
    if (back.halves >= ALL) return
    back.gone = page.scope.transition.animateFloat({ travel.spec() }, label = "uncovered") { if (it == EnterExitState.Visible) 1f else 0f }
    LaunchedEffect(back) { while (back.frame < ALL) withFrameNanos { back.frame++ } }
}

/** The place of a tile that comes in a moment. */
@Composable
internal fun EmptyTile(height: Int) = Spacer(Modifier.layout { m, c ->
    val p = m.measure(Constraints.fixed(c.maxWidth, height))
    layout(p.width, p.height) { p.place(0, 0) }
})
