package com.tonihk00.clearplay.ui.player

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.hazeSource

/**
 * The held queue row's frosted glass (1.6.7 §5), and that of what lies over the list (Undo, Done). Null (no QueueGlass)
 * with Live glass blur off. A playlist being edited has one of its own. Nobody holds a row and nothing lies over the
 * list: no Haze work.
 *
 * The two never share a source. The held row blurs the backdrop and the other rows, each a source of [haze]. What lies
 * over the list blurs the backdrop and the list as one picture, sources of [under].
 */
@Stable
class QueueGlass(val haze: HazeState) {
    val under = HazeState()

    /** A row is lifted (or settling after its drop): the backdrop and the rows record for it. */
    var held by mutableStateOf(false)
    private var over by mutableIntStateOf(0)
    val liesOver get() = over > 0

    /** Called by a piece of glass over the list, as long as it is there. */
    @Composable
    fun LiesOver() = DisposableEffect(this) {
        over++
        onDispose { over-- }
    }

    /**
     * Around what is behind the list. Each source has a box of its own, always there: a second hazeSource put on a box
     * whose first one is in use (the header's glass blurs the player's backdrop in Liquid Glass) ended in a layer that
     * drew itself, and the render thread went down with a stack overflow (V182UndoGlassTest).
     */
    @Composable
    fun Backdrop(zIndex: Float = 0f, content: @Composable () -> Unit) {
        Box(if (held) Modifier.hazeSource(haze, zIndex) else Modifier) {
            Box(if (liesOver) Modifier.hazeSource(under, zIndex) else Modifier) { content() }
        }
    }

    /** On the list. */
    fun list(): Modifier = if (liesOver) Modifier.hazeSource(under, zIndex = 1f) else Modifier
}

/**
 * The held row's blur (1.6.7 §5), picked on a moto edge 30 neo: input scale 1.0, 0.75 and 0.5
 * cost the same there (dragging P99 11.1 / 12.9 / 17.3 ms, CPU P50 7.0 / 7.2 / 7.3 ms), so the
 * full-resolution one, the sharpest. It blurs the backdrop and the other rows.
 */
internal object HeldGlass {
    /** Haze's quality fraction (HazePerformanceMode.Fixed): 1 = input scale 1.0. */
    const val QUALITY = 1f

    /** Black over the blur, times the row's lift. */
    const val OVERLAY = 0.18f
}
