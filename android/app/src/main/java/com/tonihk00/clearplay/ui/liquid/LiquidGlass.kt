package com.tonihk00.clearplay.ui.liquid

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.shape.CornerBasedShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.addOutline
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.shadow.DropShadowPainter
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.draw.innerShadow
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.components.GlassTint
import com.tonihk00.clearplay.ui.components.liveGlass
import com.tonihk00.clearplay.ui.liquid.LiquidTokens.Piece
import com.tonihk00.clearplay.ui.theme.Cp
import dev.chrisbanes.haze.HazeInput
import dev.chrisbanes.haze.HazePerformanceMode
import dev.chrisbanes.haze.HazeSourceSelection
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.blur.HazeBlurStyle
import dev.chrisbanes.haze.blur.HazeColorEffect
import dev.chrisbanes.haze.blur.hazeBlur
import dev.chrisbanes.haze.glass.*

private val belowPlayer = HazeSourceSelection.Behind.where { it.zIndex < 2f }
private val pageOnly = HazeSourceSelection.Behind.where { it.zIndex < 1f }

private fun shadow(y: Int, radius: Int, spread: Int, alpha: Float, color: Color = Color.Black) =
    Shadow(radius.dp, color.copy(alpha = alpha), spread.dp, DpOffset(0.dp, y.dp))

/** [depth] for the song menu sheet ([liquidFrost]): the same shadows, from small cached images (SoftShadow). */
private fun Modifier.softDepth(piece: Piece, shape: CornerBasedShape): Modifier = when {
    piece.thin -> softDropShadow(shape, shadow(6, 16, -8, .45f))
    piece.thick -> softDropShadow(shape, shadow(24, 60, -18, .65f)).softDropShadow(shape, shadow(4, 14, -4, .3f))
    else -> softDropShadow(shape, shadow(10, 30, -10, .5f)).softDropShadow(shape, shadow(2, 8, -2, .25f), scale = 2)
}

private fun Modifier.depth(piece: Piece, shape: CornerBasedShape): Modifier = when {
    piece.thin -> dropShadow(shape, shadow(6, 16, -8, .45f))
    piece.thick -> dropShadow(shape, shadow(24, 60, -18, .65f)).dropShadow(shape, shadow(4, 14, -4, .3f))
    else -> dropShadow(shape, shadow(10, 30, -10, .5f)).dropShadow(shape, shadow(2, 8, -2, .25f))
}

// With no sampled scene, the middle of a drop shadow would show through the clear fill.
private fun Modifier.exteriorDepth(piece: Piece, shape: CornerBasedShape) = drawWithCache {
    val boundary = Path().apply { addOutline(shape.createOutline(size, layoutDirection, this@drawWithCache)) }
    val far = DropShadowPainter(shape, if (piece.thin) shadow(6, 16, -8, .45f) else shadow(10, 30, -10, .5f))
    val near = if (piece.thin) null else DropShadowPainter(shape, shadow(2, 8, -2, .25f))
    onDrawBehind {
        clipPath(boundary, ClipOp.Difference) {
            with(far) { draw(size) }
            near?.let { with(it) { draw(size) } }
        }
    }
}

internal fun glassStyle(piece: Piece, outline: CornerBasedShape, density: Float, sigma: Float = piece.sigma) = GlassStyle {
    when (outline) {
        is ContinuousRoundedCornerShape -> shape(outline)
        is RoundedCornerShape -> shape(outline)
        else -> error("Unsupported glass shape")
    }
    optics((if (piece.clear) GlassOptics.clear else GlassOptics.regular).copy(
        refractionProfile = RefractionProfile.Edge(piece.bezel.dp),
        refractionDisplacement = piece.displacement.dp,
        depth = OpticalSizeValue.Fixed(1f),
        refractionDetailIntensity = 0f,
        refractionStrength = 1f,
        blurRadius = OpticalSizeValue.Fixed(piece.radius(density, sigma).dp),
    ))
    surfaceProfile(SurfaceProfile.Circle)
    chromaticAberrationStrength(piece.split)
    chromaMultiplier(piece.saturation)
    contrast(0f)
    whitePoint(0f)
    specularIntensity(.12f)
    ambientResponse(0f)
    edgeShadow(Color.Transparent)
    edgeOutline(Color.Transparent, 0.dp)
    rimHighlight(0f, 0.dp, 0f)
    tint(Color.Transparent)
    backgroundColor(Cp.Base)
    pressed { lightingIntensity(.5f) }
}

internal fun Piece.overlay(full: Boolean, override: Color? = null, minFill: Float = 0f): Color {
    val color = when {
        !translucent && !full && clear -> Color.Black.copy(alpha = .32f)
        !translucent && !full -> Color(16, 16, 22).copy(alpha = if (thick) .66f else .56f)
        override != null -> override
        clear -> Color(10, 10, 14).copy(alpha = fill)
        else -> Color(14, 14, 20).copy(alpha = fill)
    }
    return if (translucent || minFill <= color.alpha) color else color.copy(alpha = minFill)
}

internal fun Piece.dim(full: Boolean) = if (!translucent && !full && clear) .38f else 1f - brightness

@Composable
internal fun Modifier.liquidGlass(
    piece: Piece,
    haze: HazeState?,
    shape: CornerBasedShape,
    page: Boolean = false,
    belowFullPlayer: Boolean = false,
    interaction: InteractionSource? = null,
    fill: Color? = null,
    minFill: Float = 0f,
    shadows: Boolean = true,
    frosted: Boolean = false,
    performance: HazePerformanceMode? = null,
    sigma: Float = piece.sigma,
    cacheContent: Boolean = false,
): Modifier {
    val mode = LocalLiquidMode.current
    check(mode != LiquidMode.Off)
    val density = LocalDensity.current.density
    val base = when {
        !shadows -> this
        haze == null && piece.translucent -> exteriorDepth(piece, shape)
        else -> depth(piece, shape)
    }
    if (haze == null && !piece.translucent) return base.liveGlass(null, shape, opaque = true, tint = GlassTint.Neutral)
    val input = if (haze == null) null else remember(haze, page, belowFullPlayer) {
        when {
            page -> HazeInput.Sources(haze, selection = pageOnly)
            belowFullPlayer -> HazeInput.Sources(haze, selection = belowPlayer)
            else -> HazeInput.Sources(haze)
        }
    }
    val full = mode == LiquidMode.Full && !frosted
    val material = if (input == null) base else if (full) {
        val style = remember(piece, shape, density, sigma) { glassStyle(piece, shape, density, sigma) }
        base.hazeGlass(input, style, performanceMode = performance, interactionSource = interaction,
            memberTransition = GlassMemberTransition.None)
    } else {
        val style = remember(piece) {
            HazeBlurStyle {
                blurRadius(if (piece.clear) 8.dp else 22.dp)
                backgroundColor(Cp.Base)
                noiseFactor(0f)
                if (piece.saturation != 1f && (!piece.clear || piece.translucent)) colorEffects(listOf(HazeColorEffect.colorFilter(
                    ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(if (piece.translucent) piece.saturation else 1.5f) }),
                )))
            }
        }
        base.clip(shape).hazeBlur(input, style)
    }
    val color = piece.overlay(full, fill, minFill)
    val dim = piece.dim(full)
    val glow = when {
        piece.thick -> shadow(0, 26, -8, .14f, Color.White)
        piece.thin -> shadow(0, 10, -4, .12f, Color.White)
        else -> shadow(0, 18, -6, .12f, Color.White)
    }
    // A piece whose content stands still while the page under it moves (the mini player): what is
    // drawn over the glass (dim, fill, rim, glow, content) goes to its own layer, kept between
    // frames, so a scrolled frame redraws only the glass. Drawn in one piece, it looked the same but
    // was all redrawn on every frame, its rim's outline image uploaded again each time (Moto: ~4 ms
    // of a 8.3 ms frame with the mini player up).
    val over = if (cacheContent) material.graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen } else material
    return over.clip(shape)
        .then(if (dim > 0) Modifier.background(Color.Black.copy(alpha = dim)) else Modifier)
        .then(if (color.alpha > 0f) Modifier.background(color) else Modifier)
        .border(LiquidTokens.rimWidth, LiquidTokens.rim, shape)
        .innerShadow(shape, glow)
}

/**
 * The song menu's sheet glass in three parts (GlassSheet's hybrid sheet), drawn by three stacked
 * nodes of the same size: [liquidFrost] (shadows and a live blur matched to the glass: same
 * blur sigma, saturation and base colour, no refraction), [liquidRefraction] (the approved
 * glass itself) and [liquidSurface] on the content (dim, fill, rim and inner glow, as in
 * [liquidGlass]). At rest the glass covers the frost; while the sheet moves only the frost samples.
 */
@Composable
internal fun rememberLiquidInput(haze: HazeState, belowFullPlayer: Boolean): HazeInput.Sources =
    remember(haze, belowFullPlayer) {
        if (belowFullPlayer) HazeInput.Sources(haze, selection = belowPlayer) else HazeInput.Sources(haze)
    }

@Composable
internal fun Modifier.liquidFrost(piece: Piece, input: HazeInput.Sources, shape: CornerBasedShape, sigma: Float = piece.sigma): Modifier {
    val density = LocalDensity.current.density
    val style = remember(piece, density, sigma) {
        HazeBlurStyle {
            // The glass's blur radius maps to its sigma through the platform conversion, as here.
            blurRadius(piece.radius(density, sigma).dp)
            backgroundColor(Cp.Base)
            noiseFactor(0f)
            colorEffects(listOf(HazeColorEffect.colorFilter(
                ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(piece.saturation) }),
            )))
        }
    }
    return softDepth(piece, shape).clip(shape).hazeBlur(input, style)
}

@Composable
internal fun Modifier.liquidRefraction(piece: Piece, input: HazeInput.Sources, shape: CornerBasedShape, sigma: Float = piece.sigma): Modifier {
    val density = LocalDensity.current.density
    val style = remember(piece, shape, density, sigma) { glassStyle(piece, shape, density, sigma) }
    return hazeGlass(input, style, memberTransition = GlassMemberTransition.None).clip(shape)
}

internal fun Modifier.liquidSurface(piece: Piece, shape: CornerBasedShape, fill: Color?, minFill: Float = 0f): Modifier {
    val color = when {
        fill != null -> fill
        piece.clear -> Color(10, 10, 14).copy(alpha = piece.fill)
        else -> Color(14, 14, 20).copy(alpha = piece.fill)
    }
    val dim = 1f - piece.brightness
    val glow = when {
        piece.thick -> shadow(0, 26, -8, .14f, Color.White)
        piece.thin -> shadow(0, 10, -4, .12f, Color.White)
        else -> shadow(0, 18, -6, .12f, Color.White)
    }
    return clip(shape)
        .then(if (dim > 0) Modifier.background(Color.Black.copy(alpha = dim)) else Modifier)
        .background(color.copy(alpha = maxOf(minFill, color.alpha)))
        .border(LiquidTokens.rimWidth, LiquidTokens.rim, shape)
        .softInnerShadow(shape, glow)
}

/**
 * The Liquid material without live sampling (fill, rim, shadow, inner glow), for a piece with
 * nothing moving behind it but the static backdrop (login card).
 */
internal fun Modifier.liquidPlate(piece: Piece, shape: CornerBasedShape, fill: Color? = null): Modifier {
    val color = fill ?: if (piece.clear) Color(10, 10, 14).copy(alpha = piece.fill) else Color(14, 14, 20).copy(alpha = piece.fill)
    val glow = when {
        piece.thick -> shadow(0, 26, -8, .14f, Color.White)
        piece.thin -> shadow(0, 10, -4, .12f, Color.White)
        else -> shadow(0, 18, -6, .12f, Color.White)
    }
    return depth(piece, shape).clip(shape).background(color)
        .border(LiquidTokens.rimWidth, LiquidTokens.rim, shape)
        .innerShadow(shape, glow)
}
