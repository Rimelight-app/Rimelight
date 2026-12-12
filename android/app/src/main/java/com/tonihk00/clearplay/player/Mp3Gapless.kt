package com.tonihk00.clearplay.player

import androidx.media3.common.Format
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi

/**
 * MP3 gapless (1.6.6 §1.3). A LAME/Xing header gives the ENCODER's delay and padding; an MP3 decoder
 * adds its own delay of 529 samples (528 + 1) in front of the stream, so gapless players trim the
 * header's delay PLUS 529 at the start and the padding MINUS 529 at the end. Media3 1.11.1 trims the
 * header's values as they are (Mp3Extractor → Format.encoderDelay / encoderPadding) and the phone's
 * MP3 decoder doesn't remove its own delay, so each song kept 529 samples of decoder start-up at its
 * start and lost its last 529 samples: at every song change 12 ms of near-silence and a click, with
 * the sample count right (tools/gapless, 1.6.5's run). tools/gapless measures the result.
 *
 * Only MP3 with gapless info (encoder delay or padding from the header); a stream without it (the
 * server's on-the-fly MP3) is left as it is, and so is every other format.
 */
@UnstableApi
object Mp3Gapless {
    const val DECODER_DELAY = 529

    fun adjust(format: Format): Format {
        if (format.sampleMimeType != MimeTypes.AUDIO_MPEG) return format
        if (format.encoderDelay <= 0 && format.encoderPadding <= 0) return format
        return format.buildUpon()
            .setEncoderDelay(format.encoderDelay + DECODER_DELAY)
            .setEncoderPadding((format.encoderPadding - DECODER_DELAY).coerceAtLeast(0))
            .build()
    }
}
