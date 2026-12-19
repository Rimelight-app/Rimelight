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

    fun scale(press: Float) = 1f + .04f * press.coerceIn(-.36f, 1f)

    fun bounds(bar: Float, position: Float, press: Float, rtl: Boolean): Lens {
        val slot = bar / 4f
        val factor = scale(press)
        val width = maxOf(restingHeight, slot - 2 * restingInset) * factor
        val height = restingHeight * factor
        val limit = minOf(bar / 2, (barHeight - height + width) / 2)
        // The current-tab pulse briefly shrinks below rest. Keep the end cap concentric
        // during that pulse too, tapering the correction to zero by the next slot.
        val correction = (limit - slot / 2).coerceAtMost(0f)
        val center = (position + .5f) * slot + correction *
            ((1f - position).coerceIn(0f, 1f) - (position - 2f).coerceIn(0f, 1f))
        return Lens((if (rtl) bar - center else center).coerceIn(limit, bar - limit), width, height)
    }
}
