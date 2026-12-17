package com.tonihk00.clearplay.ui.liquid

import kotlin.math.abs
import kotlin.math.roundToInt

internal object TabSnap {
    fun raw(x: Float, width: Float, rtl: Boolean): Float {
        val tab = x * 4f / width - .5f
        return rubber(if (rtl) 3f - tab else tab)
    }

    fun nearest(raw: Float) = raw.roundToInt().coerceIn(0, 3)

    fun withHysteresis(raw: Float, previous: Int): Int {
        var t = previous
        while (t < 3 && raw > t + .62f) t++
        while (t > 0 && raw < t - .62f) t--
        return t
    }

    fun lean(raw: Float, target: Int) = (raw - target) * .22f
    fun rubber(x: Float): Float {
        val edge = x.coerceIn(0f, 3f)
        return edge + ((x - edge) * .3f).coerceIn(-.25f, .25f)
    }

    // A least-squares fit can reverse sign on stationary samples at the end of a drag.
    fun releaseVelocity(estimate: Float, lastMotion: Float) = if (estimate * lastMotion > 0) estimate else 0f

    fun projectFling(raw: Float, velocity: Float) = nearest(raw + velocity * .15f)
    fun stretch(velocity: Float) = (abs(velocity) / 6f).coerceAtMost(.18f)

    // Work in dp, clamping after the combined spring, lean, stretch and press transforms.
    data class Lens(val x: Float, val width: Float, val height: Float)
    fun bounds(bar: Float, position: Float, press: Float, stretch: Float, rtl: Boolean): Lens {
        val factor = 1f + .17f * press.coerceIn(-.36f, 1f)
        val s = stretch.coerceIn(0f, .18f)
        val width = ((bar / 4f - 4f) * factor * (1f + s)).coerceIn(0f, (bar - 8f).coerceAtLeast(0f))
        val height = minOf(46f * factor * (1f - .5f * s), width)
        val inset = minOf(bar / 2f, 4f + width / 2f)
        val center = (position + .5f) * bar / 4f
        return Lens((if (rtl) bar - center else center).coerceIn(inset, bar - inset), width, height)
    }
}
