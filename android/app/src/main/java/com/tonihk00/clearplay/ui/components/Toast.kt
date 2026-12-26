package com.tonihk00.clearplay.ui.components

import com.tonihk00.clearplay.ui.liquid.*
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import kotlinx.coroutines.delay

@Stable
class ToastState {
    var message by mutableStateOf<String?>(null)
        private set
    var visible by mutableStateOf(false)
        private set
    internal var serial by mutableIntStateOf(0)
        private set

    fun show(text: String) {
        message = text
        visible = true
        serial++
    }

    internal fun hide() { visible = false }
}

/** Small glass confirmation that rises above the player bar and fades after ~1.8 s. */
@Composable
fun ToastHost(state: ToastState, haze: dev.chrisbanes.haze.HazeState?, modifier: Modifier = Modifier) {
    // Debug builds note each toast as it shows: UI tests sample the screen every ~2.5 s on the
    // emulator, slower than a toast stays up (tools/audit/fault_cases.py reads these lines).
    val debuggable = androidx.compose.ui.platform.LocalContext.current.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0
    LaunchedEffect(state.serial) {
        if (state.visible) {
            if (debuggable) state.message?.let { android.util.Log.d("RimelightToast", it) }
            delay(1800)
            state.hide()
        }
    }
    val reduce = LocalReduceMotion.current
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    AnimatedVisibility(
        state.visible,
        modifier,
        enter = if (liquid) pillEnter(reduce) else fadeIn(tween(160)) + slideInVertically(tween(220, easing = Cp.EaseOutSoft)) { it / 2 } + scaleIn(tween(220, easing = Cp.EaseOutSoft), 0.92f),
        exit = if (liquid) pillExit(reduce) else fadeOut(tween(220)) + slideOutVertically(tween(220)) { it / 3 } + scaleOut(tween(220), 0.96f),
    ) {
        Row(
            (if (liquid) Modifier.playerGlass(haze, CircleShape) else Modifier.liveGlass(haze, CircleShape))
                .then(pillContentMotion(liquid && !reduce))
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CpIcon(R.drawable.ic_check, size = 16.dp, tint = Cp.TextStrong, halo = liquid)
            Text(
                state.message.orEmpty(),
                style = MaterialTheme.typography.labelLarge.playerText(liquid),
                color = Cp.TextStrong,
                maxLines = 3, // (at the largest text size)
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(start = 8.dp),
            )
        }
    }
}
