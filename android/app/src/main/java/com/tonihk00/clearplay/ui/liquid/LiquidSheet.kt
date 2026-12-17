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
