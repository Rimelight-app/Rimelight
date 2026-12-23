package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.LyricsStore
import com.tonihk00.clearplay.data.LyricsSync
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.LyricsResult
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Song
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.lang.reflect.Proxy

/**
 * 1.6.6 §1.6 steps 2–4: a downloaded song's saved lyrics follow the server. Found and different →
 * saved; None → deleted; Failed → kept and shown. Writes are whole (tmp + rename) and skipped when
 * equal. A download whose lyrics can't be fetched writes nothing.
 */
class V166LyricsSyncTest {
    @get:Rule val tmp = TemporaryFolder()

    private val old = Lyrics(listOf(LyricLine(null, "Old words")))
    private val fixed = Lyrics(listOf(LyricLine(1000, "Fixed words"), LyricLine(4000, "Second line")))
    private val song = Song("s1", "Night Drive", artist = "Neon Tides")

    private fun store() = LyricsStore(tmp.newFolder())

    // ------------------------------------------------------------------ step 3: what the player shows

    @Test fun foundAndDifferentReplacesTheSavedCopy() {
        val s = store(); s.save("s1", old)
        val shown = LyricsSync.resolve(LyricsResult.Found(fixed), remote = true, downloaded = true, saved = s, id = "s1")
        assertEquals(fixed, shown)
        assertEquals(fixed, s.load("s1"))
    }

    @Test fun noneDeletesTheSavedCopy() {
        val s = store(); s.save("s1", old)
        assertNull(LyricsSync.resolve(LyricsResult.None, remote = true, downloaded = true, saved = s, id = "s1"))
        assertFalse(s.has("s1"))
    }

    @Test fun failedKeepsAndShowsTheSavedCopy() {
        val s = store(); s.save("s1", old)
        assertEquals(old, LyricsSync.resolve(LyricsResult.Failed(java.io.IOException("timeout")), remote = true, downloaded = true, saved = s, id = "s1"))
        assertEquals(old, s.load("s1"))
    }

    @Test fun aSongThatIsntDownloadedNeverGetsASavedCopy() {
        val s = store()
        assertEquals(fixed, LyricsSync.resolve(LyricsResult.Found(fixed), remote = true, downloaded = false, saved = s, id = "s1"))
        assertFalse(s.has("s1"))
    }

    @Test fun theOfflineLibraryNeverChangesTheSavedCopy() {
        val s = store(); s.save("s1", old)
        val lib = OfflineLibrary(listOf(song), s::load)
        val r = runBlocking { lib.lyrics(song) }
        assertEquals(LyricsResult.Found(old), r)
        assertEquals(old, LyricsSync.resolve(r, remote = lib.serverAnswers, downloaded = true, saved = s, id = "s1"))
        assertEquals(old, s.load("s1"))
        s.delete("s1")
        assertEquals(LyricsResult.None, runBlocking { lib.lyrics(song) })
    }

    // ------------------------------------------------------------------ step 4: download()

    /** A library that answers only lyrics(), from [answers] (an exception is thrown). */
    private fun library(answers: Map<String, Any>): MusicLibrary =
        Proxy.newProxyInstance(MusicLibrary::class.java.classLoader, arrayOf(MusicLibrary::class.java)) { _, m, args ->
            when (m.name) {
                "lyrics" -> when (val a = answers[(args!![0] as Song).id]) {
                    is Throwable -> throw a
                    else -> a
                }
                "getHasServer", "getServerAnswers" -> true
                else -> throw UnsupportedOperationException(m.name)
            }
        } as MusicLibrary

    @Test fun downloadSavesFoundDeletesNoneAndWritesNothingOnFailure() = runBlocking {
        val s = store()
        s.save("gone", old); s.save("kept", old)
        val songs = listOf(Song("new", "A"), Song("gone", "B"), Song("kept", "C"), Song("boom", "D"))
        LyricsSync.fill(
            library(mapOf(
                "new" to LyricsResult.Found(fixed),
                "gone" to LyricsResult.None,
                "kept" to LyricsResult.Failed(java.io.IOException("HTTP 500")),
                "boom" to IllegalStateException("library bug"),
            )),
            songs, s,
        )
        assertEquals(fixed, s.load("new"))
        assertFalse(s.has("gone"))
        assertEquals(old, s.load("kept"))
        assertFalse(s.has("boom"))
    }
}
