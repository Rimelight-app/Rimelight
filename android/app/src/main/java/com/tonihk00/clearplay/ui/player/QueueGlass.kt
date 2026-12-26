package com.tonihk00.clearplay.ui.player

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.chrisbanes.haze.HazeState

/**
 * The held queue row's frosted glass (1.6.7 §5): what it blurs. The full player's backdrop
 * and the queue's rows are Haze sources of [haze], but only while a row is lifted ([sourcesOn]),
 * so a queue nobody holds does no Haze work. Null (no QueueGlass) with Live glass blur off.
 * A playlist being edited has one of its own.
 */
@Stable
class QueueGlass(val haze: HazeState) {
    /** A row is lifted (or settling after its drop): the backdrop and the rows record for it. */
    var sourcesOn by mutableStateOf(false)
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
