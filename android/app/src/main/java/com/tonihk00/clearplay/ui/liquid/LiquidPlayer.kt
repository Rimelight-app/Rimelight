package com.tonihk00.clearplay.ui.liquid

import androidx.compose.animation.*
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.shape.CornerBasedShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.TextStyle
import com.tonihk00.clearplay.ui.components.MenuGlass
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.HazePerformanceMode
import dev.chrisbanes.haze.HazeState

// A scrolling page can put white artwork anywhere under the dock, even on a dark
// backdrop. Bound that worst case after the clear material's dim, once per process.
internal val playerFill by lazy {
    val piece = LiquidTokens.Piece.BarClear
    maxOf(piece.fill, MenuGlass.pick(FloatArray(3) { piece.brightness }).dim)
}

@Composable
internal fun Modifier.playerGlass(
    haze: HazeState?,
    shape: CornerBasedShape,
    press: MutableInteractionSource? = null,
    piece: LiquidTokens.Piece = LiquidTokens.Piece.BarClear,
): Modifier {
    val surface = if (press == null || LocalReduceMotion.current) this else {
        val down by press.collectIsPressedAsState()
        val scale by animateFloatAsState(if (down) .98f else 1f, LiquidTokens.Motion.Press, label = "Mini player")
        graphicsLayer { scaleX = scale; scaleY = scale }
    }
    // The tab bar's input quality (approved by Toni 2026-12-19): at Haze's default, the mini player's
    // glass kept Liquid scrolling GPU-bound on the Moto (Settings CPU P50 14.1 ms vs 7.7 here).
    return surface.liquidGlass(piece, haze, shape,
        page = true, interaction = press, minFill = if (piece.translucent) 0f else playerFill, cacheContent = true,
        performance = HazePerformanceMode.Performance)
}

internal fun TextStyle.playerText(liquid: Boolean) =
    if (liquid) copy(shadow = LiquidTokens.textHalo) else this

internal fun pillEnter(reduce: Boolean): EnterTransition {
    val fade = fadeIn(tween(180))
    return if (reduce) fade else fade + slideInVertically(LiquidTokens.Motion.SheetOffset) { it }
}

internal fun pillExit(reduce: Boolean): ExitTransition {
    val fade = fadeOut(tween(180))
    return if (reduce) fade else fade + slideOutVertically(LiquidTokens.Motion.SheetOffset) { it }
}

// Haze merges translated members. Scale only their content so the glass stays in the cluster.
@Composable
internal fun AnimatedVisibilityScope.pillContentMotion(enabled: Boolean) =
    if (!enabled) Modifier else Modifier.animateEnterExit(
        enter = scaleIn(LiquidTokens.Motion.Sheet, .92f),
        exit = scaleOut(LiquidTokens.Motion.Sheet, .92f),
    )
