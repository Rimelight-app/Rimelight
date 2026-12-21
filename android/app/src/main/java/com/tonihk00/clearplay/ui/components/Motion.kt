package com.tonihk00.clearplay.ui.components

import android.os.SystemClock
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.keyframes
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion

/** Small motions shared by both themes (1.7.2 M2, M5, M6). Each is read while drawing only. */
object ShortMotion {
    val Enter = CubicBezierEasing(.2f, .8f, .2f, 1f)
    val Exit = CubicBezierEasing(.4f, 0f, 1f, 1f)
    const val RESULT_MS = 150
    const val LEAVE_MS = 105
    /** Anything that answers sooner than this was never seen to be missing: it just shows. */
    const val DELAYED_MS = 100L
}

/** A heart's or star's bounce: only for the tap that adds the like or raises the rating. */
@Stable
class GlyphPop {
    val scale = Animatable(1f)
    private var value = 0
    private var at = 0L

    /** Tapped: [to] is what the tap asks for. The bounce waits until that shows (it may be refused). */
    fun arm(to: Int) { value = to; at = SystemClock.uptimeMillis() }

    suspend fun changed(now: Int, reduce: Boolean) {
        val mine = value == now && now > 0 && SystemClock.uptimeMillis() - at < 1_000
        value = 0
        if (!mine || reduce) { scale.snapTo(1f); return }
        scale.animateTo(1f, keyframes {
            durationMillis = 200
            .96f at 40 using Cp.EaseOutSoft
            1.06f at 110 using Cp.EaseOutSoft
        })
    }
}

/**
 * [content] fades in once if it was really waited for ([waiting] for [ShortMotion.DELAYED_MS] or
 * more); what comes at once, and everything after it, simply shows. It can be used from its first
 * frame. [key]: another song or a cleared field starts over.
 */
@Composable
fun DelayedContent(waiting: Boolean, key: Any?, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val reduce = LocalReduceMotion.current
    val since = remember(key) { LongArray(1) }
    if (waiting) SideEffect { if (since[0] == 0L) since[0] = SystemClock.uptimeMillis() }
    val alpha: Animatable<Float, AnimationVector1D> = remember(key, waiting) {
        val waited = !waiting && since[0] != 0L && SystemClock.uptimeMillis() - since[0] >= ShortMotion.DELAYED_MS
        if (!waiting) since[0] = 0L
        Animatable(if (waited && !reduce) 0f else 1f)
    }
    LaunchedEffect(alpha) { if (alpha.value < 1f) alpha.animateTo(1f, tween(ShortMotion.RESULT_MS, easing = ShortMotion.Enter)) }
    Box(modifier.graphicsLayer { this.alpha = alpha.value }) { content() }
}
