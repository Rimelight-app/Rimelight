package com.tonihk00.clearplay.ui.liquid

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.*
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.ui.components.*
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import kotlin.math.roundToInt

@Composable
internal fun LiquidQueueMenu(controls: PlayerControls, host: SheetHost) {
    var anchor by remember { mutableStateOf(Rect.Zero) }
    var open by remember { mutableStateOf(false) }
    val current by rememberUpdatedState(controls)
    IconButtonCp(R.drawable.ic_ellipsis_vertical, "Queue menu", { open = true },
        Modifier.onGloballyPositioned { anchor = it.boundsInRoot() }, size = 36.dp, iconSize = 18.dp)
    if (open) DisposableEffect(host) {
        val key = Any()
        host.show(key) { QueueOverlay(host, current, anchor) { open = false } }
        onDispose { host.hide(key) }
    }
}

@Composable
private fun QueueOverlay(host: SheetHost, controls: PlayerControls, anchor: Rect, dismiss: () -> Unit) {
    val reduce = LocalReduceMotion.current
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    var closing by remember { mutableStateOf(false) }
    val amount = remember { Animatable(if (reduce) 1f else 0f) }
    LaunchedEffect(closing) {
        if (!reduce) amount.animateTo(if (closing) 0f else 1f, LiquidTokens.Motion.Sheet)
        if (closing) dismiss()
    }
    BackHandler { closing = true }
    Box(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().clickable(null, null, onClickLabel = "Close queue menu") { closing = true })
        Column(Modifier.layout { measurable, constraints ->
            val gap = 10.dp.roundToPx()
            val menu = measurable.measure(constraints.copy(minWidth = 0, minHeight = 0,
                maxWidth = (constraints.maxWidth - 2 * gap).coerceAtLeast(0),
                maxHeight = (constraints.maxHeight - 2 * gap).coerceAtLeast(0)))
            val x = if (rtl) anchor.left else anchor.right - menu.width
            val y = if (anchor.bottom + menu.height + gap > constraints.maxHeight) anchor.top - menu.height else anchor.bottom
            layout(constraints.maxWidth, constraints.maxHeight) {
                menu.place(x.roundToInt().coerceIn(gap, maxOf(gap, constraints.maxWidth - menu.width - gap)),
                    y.roundToInt().coerceIn(gap, maxOf(gap, constraints.maxHeight - menu.height - gap)))
            }
        }.width(266.dp).graphicsLayer {
            transformOrigin = TransformOrigin(if (rtl) 0f else 1f, 0f)
            alpha = amount.value.coerceIn(0f, 1f)
            scaleX = if (reduce) 1f else .9f + .1f * amount.value
            scaleY = scaleX
        }.liquidGlass(menuPiece, host.haze, RoundedCornerShape(LiquidGeometry.popoverRadius), sigma = menuSigma, fill = menuFill)
            .semantics { paneTitle = "Queue menu" }.verticalScroll(rememberScrollState()).padding(LiquidGeometry.popoverInset)) {
            @Composable fun action(text: String, icon: Int, run: () -> Unit) {
                DropdownMenuItem(text = { Text(text) }, leadingIcon = { CpIcon(icon, size = 18.dp) },
                    modifier = Modifier.clip(RoundedCornerShape(LiquidGeometry.popoverRowRadius)),
                    onClick = { if (!closing) { closing = true; run() } })
            }
            action("Load queue from server", R.drawable.ic_cloud_download, controls::loadQueueFromServer)
            action("Save queue to server", R.drawable.ic_server, controls::saveQueueToServer)
        }
    }
}
