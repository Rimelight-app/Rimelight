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

    // Continuous across midpoints. The slope stays positive even at tab centres.
    private const val pull = .42
    private const val turn = 2 * kotlin.math.PI
    fun magnetic(raw: Float) = raw - (pull / turn * kotlin.math.sin(turn * raw)).toFloat()

    // Carry the derivative of the visible path into the release spring.
    fun lensVelocity(raw: Float, velocity: Float) =
        velocity * (1 - pull * kotlin.math.cos(turn * raw)).toFloat()

    fun rubber(x: Float): Float {
        val edge = x.coerceIn(0f, 3f)
        return edge + ((x - edge) * .3f).coerceIn(-.25f, .25f)
    }

    // Estimate direction over a short window. The final UP may correct a resampled
    // MOVE by a pixel even when the finger has never actually reversed.
    class RecentMotion {
        private val times = LongArray(16)
        private val samples = FloatArray(16)
        private var count = 0

        fun add(time: Long, x: Float) {
            val i = count++ % samples.size
            times[i] = time
            samples[i] = x
        }

        fun delta(): Float {
            val end = (count - 1) % samples.size
            var start = end
            for (age in 1 until minOf(count, samples.size)) {
                val i = (end - age + samples.size) % samples.size
                if (times[end] - times[i] > 55L) break
                start = i
            }
            // After braking, a one-pixel UP correction can be the only motion
            // left here while VelocityTracker still fits the earlier stroke.
            val dx = samples[end] - samples[start]
            return if (abs(dx) <= 1f) 0f else dx
        }
    }

    // A least-squares fit can reverse sign on stationary samples at the end of a drag.
    fun releaseVelocity(estimate: Float, lastMotion: Float) = if (estimate * lastMotion > 0) estimate else 0f

    fun projectFling(raw: Float, velocity: Float) = nearest(raw + velocity * .15f)
    fun stretch(velocity: Float) = (abs(velocity) / 6f).coerceAtMost(.18f)

    // All lengths in dp. At either end the two circular caps share a centre.
    const val barHeight = 62f
    const val restingInset = 8f
    const val minimumInset = 4f
    const val outerRadius = barHeight / 2
    private const val restingHeight = barHeight - 2 * restingInset

    data class Lens(val x: Float, val width: Float, val height: Float) {
        val inset get() = (barHeight - height) / 2
        val radius get() = outerRadius - inset
    }

    fun bounds(bar: Float, position: Float, press: Float, stretch: Float, rtl: Boolean): Lens {
        val factor = 1f + .17f * press.coerceIn(-.36f, 1f)
        val s = stretch.coerceIn(0f, .18f)
        val slot = bar / 4f
        val height = minOf(restingHeight * factor * (1f - .5f * s), barHeight - 2 * minimumInset)
        val gap = (barHeight - height) / 2
        val width = maxOf(height, slot - 2 * gap, (slot - 2 * restingInset) * factor * (1f + s))
            .coerceAtMost((bar - 2 * gap).coerceAtLeast(0f))
        val limit = minOf(bar / 2, gap + width / 2)
        val center = (position + .5f) * slot
        return Lens((if (rtl) bar - center else center).coerceIn(limit, bar - limit), width, minOf(height, width))
    }
}
