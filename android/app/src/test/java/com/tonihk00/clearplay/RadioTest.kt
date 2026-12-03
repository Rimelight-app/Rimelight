package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.Radio
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 1.6.3 §6 Start radio (the desktop's rules, v0.6.3): requests per seed, the queue, hidden cases. */
class RadioTest {
    private val all = FakeServer.songs
    private val seed = all.first { it.albumId == "al1" }
    private fun others(n: Int, from: Int = 0) = all.filter { it.albumId != "al1" }.drop(from).take(n)

    @Test fun radioRequestsPerSeed() = runBlocking {
        val src = FakeSimilar(by = others(10), by2 = others(8))
        assertEquals(listOf(seed) + others(10), Radio.queue(src, Radio.Seed.OfSong(seed)))
        assertEquals(others(10), Radio.queue(src, Radio.Seed.OfAlbum("al2", "Paper Moons")))
        assertEquals(others(8), Radio.queue(src, Radio.Seed.OfArtist("ar-1", "Kairo")))
        assertEquals(listOf("similar:${seed.id}:50", "similar:al2:50", "similar2:ar-1:50"), src.calls)
    }

    @Test fun radioSeedFirstAndEachSongOnce() = runBlocking {
        val q = Radio.queue(FakeSimilar(by = listOf(seed) + others(3) + others(3)), Radio.Seed.OfSong(seed))
        assertEquals(listOf(seed) + others(3), q)
    }

    @Test fun radioNothingFoundKeepsTheQueue() = runBlocking {
        assertEquals("only the seed", emptyList<Song>(), Radio.queue(FakeSimilar(by = listOf(seed)), Radio.Seed.OfSong(seed)))
        assertEquals(emptyList<Song>(), Radio.queue(FakeSimilar(), Radio.Seed.OfAlbum("al2", "Paper Moons")))
        assertEquals(emptyList<Song>(), Radio.queue(FakeSimilar(fail = true), Radio.Seed.OfArtist("a", "Kairo")))
        assertEquals("No similar music found for Kairo", Radio.nothingFound(Radio.Seed.OfArtist("a", "Kairo")))
        assertEquals("Radio: Afterglow", Radio.title(Radio.Seed.OfSong(FakeServer.playing)))
    }

    @Test fun radioIsHiddenOfflineInLocalModeAndForPhoneSongs() {
        assertTrue(Radio.available(online = true, remote = true, song = seed))
        assertTrue(Radio.available(online = true, remote = true))
        assertFalse("offline", Radio.available(online = false, remote = true, song = seed))
        assertFalse("music on this phone", Radio.available(online = true, remote = false))
        assertFalse("a phone song", Radio.available(online = true, remote = true, song = seed.copy(id = Song.LOCAL_PREFIX + "7")))
    }

}
