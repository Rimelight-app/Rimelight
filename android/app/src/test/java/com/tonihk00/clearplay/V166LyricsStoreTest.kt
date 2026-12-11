package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.LyricsStore
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.Song
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/**
 * 1.6.6 §1.6 step 2: Downloads.saveLyrics (LyricsStore) writes whole (tmp + rename) and skips the
 * write when the saved copy is the same.
 */
class V166LyricsStoreTest {
    @get:Rule val tmp = TemporaryFolder()

    private val old = Lyrics(listOf(LyricLine(null, "Old words")))
    private val fixed = Lyrics(listOf(LyricLine(1000, "Fixed words"), LyricLine(4000, "Second line")))
    private val song = Song("s1", "Night Drive", artist = "Neon Tides")

    private fun store() = LyricsStore(tmp.newFolder())

    // ------------------------------------------------------------------ step 2: saveLyrics

    @Test fun saveWritesWholeAndLeavesNoTempFile() {
        val s = store()
        assertTrue(s.save("s1", old))
        assertEquals(old, s.load("s1"))
        assertEquals(listOf("s1.json"), s.file("s1").parentFile!!.list()!!.toList())
    }

    @Test fun saveSkipsTheWriteWhenEqual() {
        val s = store()
        s.save("s1", old)
        val f = s.file("s1")
        f.setLastModified(1_000_000L)
        assertFalse("same lyrics: nothing written", s.save("s1", old))
        assertEquals(1_000_000L, f.lastModified())
        assertTrue(s.save("s1", fixed))
        assertEquals(fixed, s.load("s1"))
    }

    @Test fun aLeftoverTempFileFromAKilledWriteNeverShows() {
        val s = store()
        s.save("s1", old)
        File(s.file("s1").parentFile, "s1.json.tmp").writeText("{\"lines\":[{\"timeMs\":nu") // half written
        assertEquals(old, s.load("s1"))
        assertTrue(s.save("s1", fixed))
        assertEquals(fixed, s.load("s1"))
    }

    @Test fun idsAreSafeFileNames() {
        val s = store()
        assertEquals("a_b.json", s.file("a/b").name)
        assertEquals(s.file("x").parentFile, s.file("../../x").parentFile)
        assertEquals("______x.json", s.file("../../x").name)
    }
}
