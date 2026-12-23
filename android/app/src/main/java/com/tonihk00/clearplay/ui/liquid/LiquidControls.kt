package com.tonihk00.clearplay.ui.liquid

import androidx.annotation.DrawableRes
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.greyUnless
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion

/**
 * The page's own content as a glass source for controls floating over it (album and artist
 * pages). Glass theme: exactly the old composition, nothing added.
 */
@Composable
fun LiquidPageSurface(body: @Composable () -> Unit, controls: @Composable () -> Unit) {
    if (LocalLiquidMode.current == LiquidMode.Off) {
        body()
        controls()
        return
    }
    val haze = surfaceHaze()
    Box(Modifier.fillMaxSize().surfaceSource(haze)) { body() }
    CompositionLocalProvider(LocalSurface provides haze) { controls() }
}

/** Liquid round button (back, Start radio): a Thin glass circle that dips to 0.94 and lights up. */
@Composable
fun LiquidRoundButton(@DrawableRes icon: Int, contentDescription: String, onClick: () -> Unit, size: Dp = 40.dp, iconSize: Dp = 20.dp) {
    val reduce = LocalReduceMotion.current
    val press = remember { MutableInteractionSource() }
    val down by press.collectIsPressedAsState()
    val scale by animateFloatAsState(if (down && !reduce) .94f else 1f, LiquidTokens.Motion.Press, label = "round")
    val haptic = LocalHapticFeedback.current
    Box(
        Modifier.size(size)
            .graphicsLayer { scaleX = scale; scaleY = scale }
            .liquidGlass(LiquidTokens.Piece.ThinRegular, LocalSurface.current, CircleShape, interaction = press)
            .clickable(press, null, role = Role.Button) {
                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                onClick()
            },
        contentAlignment = Alignment.Center,
    ) {
        CpIcon(icon, size = iconSize, tint = Cp.TextStrong, contentDescription = contentDescription)
    }
}

/**
 * Liquid's cover-coloured Play pill (desktop hero.tsx). White with dark text until [tint] is
 * known, then the colour fades in over 300 ms with white text and a soft shadow of the same hue.
 */
@Composable
fun TintedPill(
    tint: Color?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    content: @Composable RowScope.(Color) -> Unit,
) {
    val reduce = LocalReduceMotion.current
    var last by remember { mutableStateOf(Color.Unspecified) }
    if (tint != null) last = tint
    val amount by animateFloatAsState(if (tint != null) 1f else 0f, tween(if (reduce) 0 else 300, easing = Cp.EaseOutSoft), label = "tint")
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    val dip by animateFloatAsState(if (pressed) 1f else 0f, tween(if (pressed) 60 else 260), label = "dip")
    val haptic = LocalHapticFeedback.current
    val hue = if (last == Color.Unspecified) Cp.Primary else last
    val base = lerp(Cp.Primary, hue, amount)
    // Pressed: about as much darker as the white pill's #D4D4D8.
    val fill = lerp(base, Color.Black, .17f * dip)
    val ink = lerp(Cp.OnPrimary, Color.White, amount)
    val press by animateFloatAsState(if (pressed && !reduce) .94f else 1f, tween(150, easing = Cp.EaseOutSoft), label = "press")
    // The glow sits outside the caller's modifier: a caller's animateContentSize clips to bounds
    // and cut the glow to a dark rectangle on the phone.
    Row(
        Modifier
            .greyUnless(enabled)
            .graphicsLayer { scaleX = press; scaleY = press }
            .then(if (amount > 0f) Modifier.dropShadow(CircleShape, Shadow(16.dp, hue.copy(alpha = .45f * amount), 0.dp, DpOffset(0.dp, 6.dp))) else Modifier)
            .then(modifier)
            .clip(CircleShape)
            .background(fill)
            .clickable(source, null, enabled = enabled, role = Role.Button) {
                haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                onClick()
            }
            .padding(horizontal = 22.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) { content(ink) }
}

/** The label of a [TintedPill]. */
@Composable
fun TintedPillLabel(@DrawableRes icon: Int, text: String, ink: Color) {
    CpIcon(icon, size = 18.dp, tint = ink)
    Text(text, style = MaterialTheme.typography.titleMedium, color = ink, fontWeight = FontWeight.SemiBold)
}
