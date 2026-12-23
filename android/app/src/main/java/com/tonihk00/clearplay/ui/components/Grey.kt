package com.tonihk00.clearplay.ui.components

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion

/** How much is left of a text or cover that doesn't play now: the same place, 40 %. */
private const val GREY = 0.4f
private const val GREY_MS = 150

/**
 * Grey while [plays] is false (offline and not downloaded). It fades when the connection goes or comes
 * back; a row that scrolls on screen is grey at once, and so is every one with Remove animations. What
 * was never grey costs nothing.
 */
@Composable
fun Modifier.greyUnless(plays: Boolean): Modifier {
    val atFirst = remember { plays }
    val was = remember { booleanArrayOf(false) }
    if (!plays) was[0] = true
    if (!was[0]) return this
    val to = if (plays) 1f else GREY
    if (LocalReduceMotion.current) return graphicsLayer { alpha = to }
    val shown = remember { Animatable(if (atFirst) 1f else GREY) }
    LaunchedEffect(to) { if (shown.value != to) shown.animateTo(to, tween(GREY_MS, easing = Cp.EaseOutSoft)) }
    return graphicsLayer { alpha = shown.value }
}

/** What TalkBack says of it. */
fun Modifier.saysUnless(plays: Boolean): Modifier = if (plays) this else semantics { stateDescription = "not available offline" }

const val NOT_DOWNLOADED = "Not downloaded. Connect to your server to play it."
