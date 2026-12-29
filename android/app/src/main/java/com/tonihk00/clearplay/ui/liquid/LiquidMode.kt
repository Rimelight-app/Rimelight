package com.tonihk00.clearplay.ui.liquid

import android.os.Build
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.platform.LocalView
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.Settings
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull

enum class LiquidMode { Off, Full, Frosted }

val LocalLiquidMode = staticCompositionLocalOf { LiquidMode.Off }

/** Before Android 12 the system can't blur: Haze then draws only its tint, which was see-through menus in Glass and white bars with white text in Liquid Glass. */
internal fun canBlur(sdk: Int = Build.VERSION.SDK_INT) = sdk >= 31

/** Live glass blur as it is drawn: switched on, and this phone can. If not, everything is as with the switch off. The switch itself keeps what was chosen. */
internal fun Settings.blurs() = liveBlur && canBlur()

internal fun canRefract(sdk: Int, hardware: Boolean) = sdk >= 33 && hardware

@Composable
internal fun supportsRefraction() = canRefract(Build.VERSION.SDK_INT, LocalView.current.isHardwareAccelerated)

internal fun liquidMode(theme: AppTheme, liveBlur: Boolean, capable: Boolean) = when {
    theme == AppTheme.Glass -> LiquidMode.Off
    liveBlur && capable -> LiquidMode.Full
    else -> LiquidMode.Frosted
}

/**
 * Freeze one outgoing frame only on a theme change. Flattening the recorded layer
 * keeps its child RenderNodes from updating when the incoming theme is drawn.
 * A reversal captures the current blend. Both themes share the same composition.
 */
@Composable
internal fun LiquidTheme(theme: AppTheme, liveBlur: Boolean, content: @Composable () -> Unit) {
    var shown by remember { mutableStateOf(theme) }
    var outgoing by remember { mutableStateOf<ImageBitmap?>(null) }
    val opacity = remember { Animatable(1f) }
    val mode = liquidMode(shown, liveBlur, supportsRefraction())
    // Without motion there is nothing to fade from: no frame is captured, the theme just changes.
    val reduce = LocalReduceMotion.current
    val layer = if (shown != theme && !reduce) rememberGraphicsLayer() else null
    val ready = remember(theme) { CompletableDeferred<Unit>() }

    LaunchedEffect(theme, reduce) {
        if (reduce) {
            outgoing = null
            shown = theme
            return@LaunchedEffect
        }
        if (layer == null) {
            // A second reversal can cancel an in-flight capture before shown changes.
            if (outgoing != null) {
                opacity.animateTo(0f, tween(320, easing = FastOutSlowInEasing))
                outgoing = null
            }
            return@LaunchedEffect
        }
        val frame = try {
            // A hidden or detached window may never draw.
            withTimeoutOrNull(500) {
                ready.await()
                withFrameNanos { }
                layer.toImageBitmap()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: IllegalStateException) {
            // A lost rendering surface cannot be captured.
            null
        }
        opacity.snapTo(1f)
        outgoing = frame
        shown = theme
        if (frame != null) {
            opacity.animateTo(0f, tween(320, easing = FastOutSlowInEasing))
            outgoing = null
        }
    }

    val old = outgoing
    val overlay = if (layer == null && old == null) Modifier else Modifier.drawWithContent {
        fun paint() {
            drawContent()
            if (old != null && old.width == size.width.toInt() && old.height == size.height.toInt()) {
                drawImage(old, alpha = opacity.value)
            }
        }
        if (layer == null) {
            paint()
        } else {
            if (!ready.isCompleted) {
                layer.record { paint() }
                ready.complete(Unit)
            }
            drawLayer(layer)
        }
    }
    val indication = androidx.compose.foundation.LocalIndication.current
    val settling = remember(indication, mode) {
        if (mode != LiquidMode.Off && indication is androidx.compose.foundation.IndicationNodeFactory) SettlingIndication(indication) else indication
    }
    CompositionLocalProvider(LocalLiquidMode provides mode, LocalLiquidBlur provides (mode != LiquidMode.Off && liveBlur),
        androidx.compose.foundation.LocalIndication provides settling) {
        Box(Modifier.fillMaxSize().then(overlay), propagateMinConstraints = true) { content() }
    }
}
