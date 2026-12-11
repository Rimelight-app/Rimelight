package com.tonihk00.clearplay

import com.tonihk00.clearplay.ui.settings.SIMILAR_NOTE
import org.junit.Assert.assertEquals
import org.junit.Test

/** 1.6.6 §3: the similar-music note names both of Navidrome's agents (Last.fm and Deezer). */
class V166SettingsNoteTest {
    @Test fun similarNoteNamesLastFmAndDeezer() {
        assertEquals(
            "When the last song in the queue starts, Rimelight adds similar songs (from Navidrome's Last.fm or " +
                "Deezer data, or random songs of the same genre when neither is set up).",
            SIMILAR_NOTE,
        )
    }
}
