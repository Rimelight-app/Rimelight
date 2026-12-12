package com.tonihk00.clearplay

import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import com.tonihk00.clearplay.player.Mp3Gapless
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

/**
 * 1.6.6 §1.3: an MP3 with a LAME header has the decoder's 529 samples trimmed too: delay + 529 at
 * the start, padding − 529 at the end. Nothing else changes.
 */
@UnstableApi
class V166Mp3GaplessTest {
    private fun fmt(mime: String, delay: Int, padding: Int) =
        Format.Builder().setSampleMimeType(mime).setSampleRate(44_100).setChannelCount(2).setEncoderDelay(delay).setEncoderPadding(padding).build()

    @Test fun lameHeaderGetsTheDecoderDelay() {
        // LAME's usual header: 576 delay; padding as written for the song's length.
        val out = Mp3Gapless.adjust(fmt(MimeTypes.AUDIO_MPEG, 576, 1_234))
        assertEquals(576 + 529, out.encoderDelay)
        assertEquals(1_234 - 529, out.encoderPadding)
        // The total trimmed stays the same: the 529 only move from the end to the start.
        assertEquals(576 + 1_234, out.encoderDelay + out.encoderPadding)
    }

    @Test fun paddingNeverGoesBelowZero() {
        val out = Mp3Gapless.adjust(fmt(MimeTypes.AUDIO_MPEG, 576, 100))
        assertEquals(1_105, out.encoderDelay)
        assertEquals(0, out.encoderPadding)
    }

    @Test fun mp3WithoutGaplessInfoAndOtherFormatsAreLeftAlone() {
        val noHeader = fmt(MimeTypes.AUDIO_MPEG, 0, 0)
        assertSame(noHeader, Mp3Gapless.adjust(noHeader))
        for (mime in listOf(MimeTypes.AUDIO_AAC, MimeTypes.AUDIO_OPUS, MimeTypes.AUDIO_FLAC, MimeTypes.AUDIO_VORBIS)) {
            val f = fmt(mime, 2_112, 600)
            assertSame(mime, f, Mp3Gapless.adjust(f))
        }
    }
}
