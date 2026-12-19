package com.tonihk00.clearplay.ui.liquid

import androidx.compose.animation.core.spring
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.IntOffset

internal object LiquidTokens {
    enum class Optics { Regular, Clear }

    enum class Piece(
        val optics: Optics,
        val bezel: Int, val displacement: Int, val sigma: Float, val split: Float,
        val saturation: Float, val brightness: Float, val fill: Float,
    ) {
        TipClear(Optics.Clear, 12, 24, 0f, .10f, 1.25f, .62f, .30f),
        ThinRegular(Optics.Regular, 14, 28, 2.4f, .10f, 1.5f, 1f, .32f),
        BarRegular(Optics.Regular, 18, 44, 3.5f, .11f, 1.6f, 1f, .36f),
        BarClear(Optics.Clear, 18, 36, 0f, .11f, 1.25f, .62f, .30f),
        ThickRegular(Optics.Regular, 26, 62, 8f, .12f, 1.7f, 1f, .42f),
        ThickClear(Optics.Clear, 24, 52, .6f, .12f, 1.3f, .58f, .34f),
        LibraryThin(Optics.Regular, 14, 28, 2.4f, .10f, 1.5f, 1f, .08f),
        MiniPlayerClear(Optics.Clear, 18, 36, 0f, .11f, 1.25f, 1f, .08f),
        HandoffClear(Optics.Clear, 18, 36, 0f, .11f, 1f, 1f, 0f);

        val translucent get() = this == LibraryThin || this == MiniPlayerClear || this == HandoffClear

        val clear get() = optics == Optics.Clear
        val thick get() = this == ThickRegular || this == ThickClear
        val thin get() = this == LibraryThin || this == ThinRegular || this == TipClear

        // Inverse of Haze's SemanticBlurKernel in physical pixels.
        fun radius(density: Float, sigma: Float = this.sigma): Float {
            val px = sigma * density
            return (if (px <= 1.07735f) px / 1.07735f else (px - .5f) / .57735f) / density
        }
    }

    val rim = Brush.linearGradient(
        0f to Color.White.copy(alpha = .55f), .22f to Color.White.copy(alpha = .12f),
        .48f to Color.White.copy(alpha = .04f), .76f to Color.White.copy(alpha = .10f),
        1f to Color.White.copy(alpha = .38f),
    )
    val active = Color.White.copy(alpha = .16f)
    val pressed = Color.White.copy(alpha = .08f)
    val card = Color.White.copy(alpha = .045f)
    val stroke = Color.White.copy(alpha = .06f)
    val about = Color(20, 20, 26).copy(alpha = .62f)
    val textHalo = Shadow(Color.Black.copy(alpha = .6f), blurRadius = 7f)
    val iconHalo = Shadow(Color.Black.copy(alpha = .55f), blurRadius = 3f)
    val rimWidth = 1.dp

    object Motion {
        val DockSnap = spring<Float>(dampingRatio = .90f, stiffness = 520f)
        val Snap = spring<Float>(.78f, 520f)
        val Press = spring<Float>(.62f, 600f)
        private fun <T> sheetSpring() = spring<T>(.86f, 380f)
        val Sheet = sheetSpring<Float>()
        val SheetOffset = sheetSpring<IntOffset>()
        val Lift = spring<Float>(.7f, 700f)
    }
}
