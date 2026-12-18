package com.tonihk00.clearplay.ui.liquid

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import dev.chrisbanes.haze.glass.ContinuousRoundedCornerShape

internal val sheetShape = ContinuousRoundedCornerShape(LiquidGeometry.sheetRadius)
internal val sheetGap = 10.dp

/**
 * Sheets and the queue pop-over. The spec's Thick Clear barely blurs: on the Moto a song list,
 * the Continue pill and the dock read straight through the song menu. Thick Regular frosts what is
 * behind while the floor fill (≥ 0.34, MenuGlass contrast) stays as it was.
 */
internal val menuPiece = LiquidTokens.Piece.ThickRegular

@Composable
internal fun Modifier.liquidMenuItem(onClick: () -> Unit): Modifier {
    val source = remember { MutableInteractionSource() }
    val down by source.collectIsPressedAsState()
    return padding(horizontal = LiquidGeometry.sheetRowInset)
        .clip(ContinuousRoundedCornerShape(LiquidGeometry.sheetRowRadius))
        .background(if (down) LiquidTokens.pressed else Color.Transparent)
        .clickable(source, null, onClick = onClick)
        .padding(horizontal = 14.dp, vertical = 14.dp)
}
