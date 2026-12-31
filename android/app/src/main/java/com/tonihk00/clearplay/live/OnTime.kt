package com.tonihk00.clearplay.live

import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.mediacodec.ForwardingMediaCodecAdapter
import androidx.media3.exoplayer.mediacodec.MediaCodecAdapter
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.locks.LockSupport

/**
 * Hands every picture of a moving cover to its view at the picture's own time. The player says when that is, but only a
 * SurfaceView waits for it: a TextureView shows a picture as soon as it has it, and the player, which looks every 10 ms,
 * hands them over up to that much too early. So they came 3, 4 or 5 refreshes apart (120 Hz) instead of 4 each time.
 * Runs on the player's own thread; before the app asks something it has to wait for itself, it calls [hurry].
 */
@OptIn(UnstableApi::class)
internal class OnTime(codec: MediaCodecAdapter) : ForwardingMediaCodecAdapter(codec) {
    override fun releaseOutputBuffer(index: Int, renderTimeStampNs: Long) {
        val until = minOf(renderTimeStampNs, System.nanoTime() + EARLY_US * 1000)
        val me = Thread.currentThread()
        waiting += me
        while (true) {
            val t = System.nanoTime()
            if (t >= until || t < hurryUntil) break
            LockSupport.parkNanos(until - t)
        }
        waiting -= me
        super.releaseOutputBuffer(index, renderTimeStampNs)
    }

    companion object {
        /** The player hands a picture over at most this early (longer than the 10 ms between two of its looks). */
        const val EARLY_US = 15_000L
        private const val HURRY_NS = 100_000_000L
        @Volatile private var hurryUntil = Long.MIN_VALUE
        private val waiting = ConcurrentHashMap.newKeySet<Thread>()

        /** No picture waits now: the main thread is about to ask the player for something it doesn't return from until it's done. */
        fun hurry() {
            hurryUntil = System.nanoTime() + HURRY_NS
            waiting.forEach(LockSupport::unpark)
        }

        fun factory(of: MediaCodecAdapter.Factory) = MediaCodecAdapter.Factory { OnTime(of.createAdapter(it)) }
    }
}
