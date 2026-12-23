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
 * the Continue pill and the dock read straight through the song menu. Thick Regular (blur 8) was
 * too frosted for Toni (18 Dec): the menus keep its optics with a lighter blur and only the
 * floor fill (0.34, raised by MenuGlass where the contrast needs it).
 */
internal val menuPiece = LiquidTokens.Piece.ThickRegular
internal const val menuSigma = 3.5f
internal val menuFill = Color(14, 14, 20).copy(alpha = .34f)

@Composable
internal fun Modifier.liquidMenuItem(onClick: () -> Unit, enabled: Boolean = true): Modifier {
    val source = remember { MutableInteractionSource() }
    val down by source.collectIsPressedAsState()
    return padding(horizontal = LiquidGeometry.sheetRowInset)
        .clip(ContinuousRoundedCornerShape(LiquidGeometry.sheetRowRadius))
        .background(if (down) LiquidTokens.pressed else Color.Transparent)
        .clickable(source, null, enabled = enabled, onClick = onClick)
        .padding(horizontal = 14.dp, vertical = 14.dp)
}

/** The song menu's hybrid glass (GlassSheet): fade-in once rested, fade-out when it moves, rest before refraction returns. */
internal const val SheetGlassInMs = 120
internal const val SheetGlassOutMs = 90
internal const val SheetGlassRestMs = 60L
