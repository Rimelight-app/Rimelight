package com.tonihk00.clearplay

import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import com.tonihk00.clearplay.player.ActiveArtPlayer
import com.tonihk00.clearplay.player.PlayedPosition
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.lang.reflect.Proxy

/** 1.8.2: the position the app gets is this moment's, not the one of the player's last look at the output. */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V182PlayedPositionTest {
    private var now = 10_000L
    private val played = PlayedPosition { now }

    /** A player that, like ExoPlayer, says the same position until it wakes up again. */
    private inner class Sleeper : ForwardingPlayer(
        Proxy.newProxyInstance(javaClass.classLoader, arrayOf(Player::class.java)) { _, _, _ -> null } as Player,
    ) {
        var at = 0L; var playing = false; var speed = 1f; var length = 200_000L
        val listeners = ArrayList<Player.Listener>()
        override fun addListener(listener: Player.Listener) { listeners += listener }
        override fun getCurrentPosition() = at
        override fun getContentPosition() = at
        override fun getDuration() = length
        override fun isPlaying() = playing
        override fun getPlaybackParameters() = PlaybackParameters(speed)
        fun play(on: Boolean) { playing = on; listeners.forEach { it.onIsPlayingChanged(on) } }
        fun wake(position: Long) { played.looked(); at = position }
        fun jump(position: Long) {
            at = position
            val p = Player.PositionInfo(null, 0, null, null, 0, position, position, C.INDEX_UNSET, C.INDEX_UNSET)
            listeners.forEach { it.onPositionDiscontinuity(p, p, Player.DISCONTINUITY_REASON_SEEK) }
        }
    }

    private val raw = Sleeper()
    private val shown = ActiveArtPlayer(raw, played)

    @Test fun `between two looks the position goes on`() {
        raw.play(true); raw.wake(5_000)
        for (t in 0L..240L step 20) { now = 10_000 + t; assertEquals(5_000 + t, shown.currentPosition); assertEquals(5_000 + t, shown.contentPosition) }
        now = 10_250; raw.wake(5_250)
        assertEquals(5_250L, shown.currentPosition)
        raw.speed = 1.5f; now += 100
        assertEquals(5_400L, shown.currentPosition)
    }

    @Test fun `paused, it is exactly the player's`() {
        raw.play(true); raw.wake(5_000); now += 200
        raw.play(false)
        assertEquals(5_000L, shown.currentPosition)
    }

    @Test fun `going on after a pause does not count the pause`() {
        raw.play(true); raw.wake(5_000); raw.play(false)
        now += 700; raw.play(true)
        assertEquals("the look was before the pause", 5_000L, shown.currentPosition)
        now += 40
        assertEquals(5_040L, shown.currentPosition)
    }

    @Test fun `a seek starts from where it went`() {
        raw.play(true); raw.wake(5_000); now += 200
        raw.jump(90_000)
        assertEquals(90_000L, shown.currentPosition)
        now += 30
        assertEquals(90_030L, shown.currentPosition)
    }

    @Test fun `never past the end, and never guessed from an old look`() {
        raw.play(true); raw.wake(199_900); now += 250
        assertEquals(200_000L, shown.currentPosition)
        raw.length = C.TIME_UNSET
        assertEquals(200_150L, shown.currentPosition)
        now += 5_000
        assertEquals("no look for longer than the player sleeps", 199_900L, shown.currentPosition)
    }

    @Test fun `without looks at the output nothing is added`() {
        raw.play(true); raw.at = 5_000; now += 200
        assertEquals(5_000L, shown.currentPosition)
    }
}
