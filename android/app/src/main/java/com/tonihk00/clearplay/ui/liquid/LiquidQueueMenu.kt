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

/** ⋮ next to Clear: a small menu at its button, on the menus' glass of either theme (in the app's own window, where the blur can see the page). */
@Composable
internal fun LiquidQueueMenu(controls: PlayerControls, onPlaylist: () -> Unit, host: SheetHost) {
    var anchor by remember { mutableStateOf(Rect.Zero) }
    var open by remember { mutableStateOf(false) }
    val current by rememberUpdatedState(controls)
    val asPlaylist by rememberUpdatedState(onPlaylist)
    IconButtonCp(R.drawable.ic_ellipsis_vertical, "Queue menu", { open = true },
        Modifier.onGloballyPositioned { anchor = it.boundsInRoot() }, size = 36.dp, iconSize = 18.dp)
    if (open) DisposableEffect(host) {
        val key = Any()
        host.show(key) { QueueOverlay(host, current, { asPlaylist() }, anchor) { open = false } }
        onDispose { host.hide(key) }
    }
}

@Composable
private fun QueueOverlay(host: SheetHost, controls: PlayerControls, onPlaylist: () -> Unit, anchor: Rect, dismiss: () -> Unit) {
    val reduce = LocalReduceMotion.current
    val rtl = LocalLayoutDirection.current == LayoutDirection.Rtl
    var closing by remember { mutableStateOf(false) }
    val amount = remember { Animatable(if (reduce) 1f else 0f) }
    LaunchedEffect(closing) {
        if (!reduce) amount.animateTo(if (closing) 0f else 1f, LiquidTokens.Motion.Sheet)
        if (closing) dismiss()
    }
    // Also when another sheet took its place before it had faded: the button would think that the menu is still open.
    DisposableEffect(Unit) { onDispose { if (closing) dismiss() } }
    BackHandler { closing = true }
    val shape = RoundedCornerShape(LiquidGeometry.popoverRadius)
    val haze = host.haze
    val material = when {
        LocalLiquidMode.current != LiquidMode.Off -> Modifier.liquidGlass(menuPiece, haze, shape, sigma = menuSigma, fill = menuFill)
        // Over the queue's own text: the darkest of the menus' blacks, whatever the cover is.
        haze != null -> Modifier.menuGlass(haze, { MenuGlass.MAX }, belowFullPlayer = false, shape)
        // Darker than a sheet: it lies on the names of the songs, and nothing blurs them.
        else -> Modifier.liveGlass(null, shape, dim = .8f)
    }
    Box(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().clickable(null, null) { closing = true }.semantics { contentDescription = "Close queue menu" })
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
        }.then(material)
            .semantics { paneTitle = "Queue menu" }.verticalScroll(rememberScrollState()).padding(LiquidGeometry.popoverInset)) {
            @Composable fun action(text: String, icon: Int, run: () -> Unit) {
                DropdownMenuItem(text = { Text(text, Modifier.padding(vertical = 8.dp)) }, leadingIcon = { CpIcon(icon, size = 18.dp) },
                    modifier = Modifier.clip(RoundedCornerShape(LiquidGeometry.popoverRowRadius)),
                    onClick = { if (!closing) { closing = true; run() } })
            }
            action("Load queue from server", R.drawable.ic_cloud_download, controls::loadQueueFromServer)
            action("Save queue to server", R.drawable.ic_server, controls::saveQueueToServer)
            action("Save queue as a playlist", R.drawable.ic_list_plus, onPlaylist)
        }
    }
}
