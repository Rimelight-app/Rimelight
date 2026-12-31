package com.tonihk00.clearplay.ui.player

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalAccessibilityManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.ShortMotion
import com.tonihk00.clearplay.ui.components.liveGlass
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LiquidTokens
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.liquid.liquidGlass
import com.tonihk00.clearplay.ui.liquid.playerFill
import com.tonihk00.clearplay.ui.liquid.playerText
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.HazePerformanceMode
import dev.chrisbanes.haze.HazeState
import kotlinx.coroutines.delay

private const val UNDO_MS = 5_000L

/** Undo ends after five seconds, or as long as accessibility asks for, wherever its pill shows. */
@Composable
fun UndoTimeout(controls: PlayerControls) = UndoTimeout(controls.removed?.collectAsState()?.value, controls::dismissUndo)

@Composable
fun UndoTimeout(removed: Any?, onDismiss: () -> Unit) {
    val access = LocalAccessibilityManager.current
    LaunchedEffect(removed) {
        if (removed == null) return@LaunchedEffect
        delay(access?.calculateRecommendedTimeoutMillis(UNDO_MS, containsIcons = true, containsText = true, containsControls = true) ?: UNDO_MS)
        onDismiss()
    }
}

/** "Removed … Undo" after a song left the queue, one at a time. */
@Composable
fun UndoPill(controls: PlayerControls, modifier: Modifier = Modifier, over: QueueGlass? = null, haze: HazeState? = null) =
    UndoPill(controls.removed?.collectAsState()?.value, { it.title }, controls::undoRemove, controls::dismissUndo, modifier, over, haze)

/**
 * The same for whatever was [removed]; null: nothing to undo. Its glass is the theme's: of the list it lies [over], or
 * of the page under the dock ([haze]). Without either (Live glass blur off) it is solid.
 */
@Composable
fun <T : Any> UndoPill(removed: T?, title: (T) -> String, onUndo: (T) -> Unit, onDismiss: () -> Unit, modifier: Modifier = Modifier, over: QueueGlass? = null, haze: HazeState? = null) {
    // What it said stays readable while it fades.
    var last by remember { mutableStateOf<T?>(null) }
    if (removed != null) last = removed
    val ms = if (LocalReduceMotion.current) 0 else ShortMotion.RESULT_MS
    AnimatedVisibility(removed != null, modifier, enter = fadeIn(tween(ms)), exit = fadeOut(tween(ms)), label = "undo") {
        val shown = last ?: return@AnimatedVisibility
        val liquid = LocalLiquidMode.current != LiquidMode.Off
        Row(
            Modifier.glassOver(over, haze).padding(start = 18.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "Removed ${title(shown)}",
                style = MaterialTheme.typography.labelLarge.playerText(liquid), color = Cp.TextStrong, maxLines = 1, overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).semantics { liveRegion = LiveRegionMode.Polite },
            )
            Box(
                Modifier.padding(start = 6.dp).clip(CircleShape).clickable(role = Role.Button) { onUndo(shown) }
                    .heightIn(min = 48.dp).padding(horizontal = 14.dp),
                contentAlignment = Alignment.Center,
            ) { Text("Undo", style = MaterialTheme.typography.labelLarge.playerText(liquid), color = Cp.Primary) }
            IconButtonCp(R.drawable.ic_x, "Dismiss", onDismiss, size = 40.dp, iconSize = 16.dp, halo = liquid, tint = if (liquid) Cp.TextStrong else Cp.TextSoft)
        }
    }
}

/** A round piece of the theme's glass that stands still [over] a list (or, without one, over [haze]). */
@Composable
internal fun Modifier.glassOver(over: QueueGlass?, haze: HazeState? = null): Modifier {
    over?.LiesOver()
    val behind = over?.under ?: haze
    return if (LocalLiquidMode.current == LiquidMode.Off) liveGlass(behind, CircleShape, opaque = true, bar = true)
    // The bar's clear glass, but frosted as the song menu is: its text lies over the text of the rows.
    else liquidGlass(LiquidTokens.Piece.BarClear, behind, CircleShape, page = over == null, minFill = playerFill, performance = HazePerformanceMode.Performance,
        sigma = LiquidTokens.Piece.ThickRegular.sigma, cacheContent = true)
}
