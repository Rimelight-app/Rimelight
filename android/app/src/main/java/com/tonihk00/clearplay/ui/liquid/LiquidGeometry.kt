package com.tonihk00.clearplay.ui.liquid

import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Nested Liquid shapes share their corner centres: an inner shape [inset] in from every side of
 * an outer one has radius `outer − inset`. One rule for every piece, so corners never pinch.
 */
internal object LiquidGeometry {
    fun concentric(outer: Dp, inset: Dp): Dp = (outer - inset).coerceAtLeast(0.dp)

    // Floating sheets (song menu and the others).
    val sheetRadius = 32.dp
    val sheetRowInset = 8.dp
    val sheetRowRadius = concentric(sheetRadius, sheetRowInset)
    // The song menu's cover sits 20 dp in from the panel's top and start.
    val sheetCoverInset = 20.dp
    val sheetCoverRadius = concentric(sheetRadius, sheetCoverInset)

    // Mini player: the cover sits the same 8 dp in from the top, start and bottom.
    val miniRadius = 28.dp
    val miniCoverInset = 8.dp
    val miniCoverRadius = concentric(miniRadius, miniCoverInset)

    // Held / current queue row: glass 8 dp around a 10 dp cover.
    val queueCoverRadius = 10.dp
    val queueCoverInset = 8.dp
    val queueRowRadius = queueCoverRadius + queueCoverInset

    // Login card: 14 dp fields 18 dp in. About uses the same floating-panel radius.
    val loginFieldRadius = 14.dp
    val loginInset = 18.dp
    val loginRadius = loginFieldRadius + loginInset
    val aboutRadius = sheetRadius

    // Queue ⋮ pop-over.
    val popoverRadius = 18.dp
    val popoverInset = 6.dp
    val popoverRowRadius = concentric(popoverRadius, popoverInset)
}

/**
 * Draws a background past its parent's bounds by the given amounts, without changing layout.
 * Use after `matchParentSize()` so a decoration can reach an equal inset around its content.
 */
internal fun Modifier.outset(horizontal: Dp = 0.dp, vertical: Dp = 0.dp) = layout { measurable, constraints ->
    val h = horizontal.roundToPx()
    val v = vertical.roundToPx()
    val placeable = measurable.measure(Constraints.fixed(
        (constraints.maxWidth + 2 * h).coerceAtLeast(0), (constraints.maxHeight + 2 * v).coerceAtLeast(0)))
    layout(constraints.maxWidth, constraints.maxHeight) { placeable.place(-h, -v) }
}
