package com.tonihk00.clearplay.player

import android.os.SystemClock
import androidx.media3.common.C

/**
 * How far the song is right now. Between two looks at the sound output the player sleeps (up to a
 * second, about 250 ms in practice; it saves battery) and keeps giving the position of the last look.
 * The app's own clock starts from whatever it is given, so everything timed by it, lyrics above all,
 * ran up to that much late, by another amount every few seconds. This adds the time since the look.
 */
class PlayedPosition(private val now: () -> Long = SystemClock::elapsedRealtime) {
    /** When the player last read the position from the sound output. Written on its playback thread. */
    @Volatile private var lookedAt = NEVER

    /** When playing (re)started, or the position jumped: an older look says nothing about it. Main thread. */
    private var settledAt = NEVER

    fun looked() { lookedAt = now() }

    fun settled() { settledAt = now() }

    /** [position] as the player gives it while it plays, moved on to this moment; never past [duration]. */
    fun of(position: Long, speed: Float, duration: Long): Long {
        val looked = lookedAt
        val from = maxOf(looked, settledAt)
        if (looked == NEVER || from == NEVER) return position
        // Longer than the player ever sleeps: it is not this output that keeps the time.
        val since = (now() - from).takeIf { it in 0..LONGEST_SLEEP_MS } ?: return position
        val moved = position + (since * speed).toLong()
        return if (duration == C.TIME_UNSET) moved else moved.coerceAtMost(maxOf(position, duration))
    }

    private companion object {
        const val NEVER = Long.MIN_VALUE

        /** ExoPlayer's longest sleep while playing is 1 s; a little for the thread to come round. */
        const val LONGEST_SLEEP_MS = 1_100L
    }
}
