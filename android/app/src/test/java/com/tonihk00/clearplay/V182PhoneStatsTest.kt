package com.tonihk00.clearplay

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.unit.dp
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.stats.PhonePlay
import com.tonihk00.clearplay.data.stats.PhonePlays
import com.tonihk00.clearplay.data.stats.computeStats
import com.tonihk00.clearplay.data.stats.withPhonePlays
import com.tonihk00.clearplay.player.Scrobbler
import com.tonihk00.clearplay.player.toMediaItem
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.NoActions
import com.tonihk00.clearplay.ui.stats.StatsScreen
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.lang.reflect.Proxy

/** 1.8.2: Statistics without a server. The plays of the phone's own music are counted on the phone. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V182PhoneStatsTest {
    @get:Rule val rule = createComposeRule()
    @get:Rule val folder = TemporaryFolder()

    private fun local(n: Int, title: String, artist: String = "Band", duration: Int = 200) = Song(
        id = "local:$n", title = title, artist = artist, artistId = "local-artist:$artist", album = "Album", albumId = "local-album:1",
        duration = duration, year = 1994, genre = "Rock", suffix = "flac", size = 1000,
    )

    // What is kept ---------------------------------------------------------------------------------

    @Test fun thePlaysAreStillThereAfterARestart() {
        val file = folder.root.resolve("plays.json")
        val a = local(1, "A"); val b = local(2, "B")
        PhonePlays(file).run { add(a); add(b); add(a) }
        val stats = computeStats(withPhonePlays(listOf(a, b, local(3, "C")), PhonePlays(file).load()))
        assertEquals(3, stats.plays)
        assertEquals(2, stats.songsPlayed)
        assertEquals(600L, stats.listenSeconds)
        assertEquals(listOf("A" to 2, "B" to 1), stats.topSongs.map { it.title to it.playCount })
        assertEquals("Band", stats.topArtists.single().label)
        assertEquals("1990s", stats.decades.single().label)
        assertEquals("Rock", stats.topGenres.single().label)
    }

    @Test fun aBrokenFileDoesNotStopTheCounting() {
        val file = folder.root.resolve("plays.json").apply { writeText("{not json") }
        PhonePlays(file).add(local(1, "A"))
        assertEquals(1, PhonePlays(file).load().single().plays)
    }

    @Test fun newIdsFromAndroidKeepTheCounts() {
        val plays = PhonePlays(folder.root.resolve("plays.json"))
        val a = local(1, "A"); val b = local(2, "B", duration = 180)
        repeat(3) { plays.add(a) }
        plays.add(b)
        // The list of media was built again: A's old id is B's now.
        val now = listOf(b.copy(id = "local:1"), a.copy(id = "local:7"))
        assertEquals(mapOf("B" to 1, "A" to 3), withPhonePlays(now, plays.load()).associate { it.title to it.playCount })
        plays.add(now[1])
        assertEquals(mapOf("B" to 1, "A" to 4), withPhonePlays(now, plays.load()).associate { it.title to it.playCount })
    }

    @Test fun aCorrectedTitleKeepsItsPlays() {
        val plays = PhonePlays(folder.root.resolve("plays.json"))
        plays.add(local(1, "Trakc 1"))
        val right = local(1, "Track 1")
        assertEquals(1, withPhonePlays(listOf(right), plays.load()).single().playCount)
        plays.add(right)
        assertEquals("one entry, with the new title", listOf("Track 1" to 2), plays.load().map { it.title to it.plays })
    }

    @Test fun aSongThatIsThereTwiceIsNotCountedTwice() {
        val plays = listOf(PhonePlay("local:99", "A", "Band", "Album", 200, plays = 2))
        assertEquals(2, withPhonePlays(listOf(local(1, "A"), local(2, "A")), plays).sumOf { it.playCount })
    }

    @Test fun aDownloadGoesOnFromItsServersCount() {
        val plays = PhonePlays(folder.root.resolve("plays.json"))
        val d = Song(id = "abc", title = "D", duration = 200, playCount = 5)
        plays.add(d); plays.add(d)
        assertEquals(7, withPhonePlays(listOf(d), plays.load()).single().playCount)
        // Saved again after the server got those two plays: they aren't added a second time.
        assertEquals(7, withPhonePlays(listOf(d.copy(playCount = 7)), plays.load()).single().playCount)
        assertEquals(9, withPhonePlays(listOf(d.copy(playCount = 9)), plays.load()).single().playCount)
    }

    // What counts as a play -------------------------------------------------------------------------

    private var playing = false
    private val player = Proxy.newProxyInstance(Player::class.java.classLoader, arrayOf(Player::class.java)) { _, m, _ ->
        when (m.name) {
            "isPlaying", "getPlayWhenReady" -> playing
            "getPlaybackState" -> Player.STATE_READY
            "getPlaybackParameters" -> PlaybackParameters.DEFAULT
            "hashCode" -> 1
            "equals" -> false
            else -> when (m.returnType) {
                java.lang.Boolean.TYPE -> false
                Integer.TYPE -> 0
                java.lang.Long.TYPE -> 0L
                java.lang.Float.TYPE -> 0f
                else -> null
            }
        }
    } as Player

    private fun TestScope.listen(s: Scrobbler, song: Song, seconds: Int, reason: Int = Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) {
        playing = false; s.onIsPlayingChanged(false)
        s.onMediaItemTransition(song.toMediaItem(null), reason)
        playing = true; s.onIsPlayingChanged(true)
        advanceTimeBy(seconds * 1000L); runCurrent()
    }

    @Test fun aPhoneSongCountsAfterHalfOfItEvenWithScrobblingOff() = runTest {
        val counted = mutableListOf<String>(); val sent = mutableListOf<String>()
        val s = Scrobbler(player, backgroundScope, client = { null }, enabled = { false }, online = { true },
            submit = { id, _, _ -> sent += id }, count = { counted += it.title }, shutdownScope = { backgroundScope })
        listen(s, local(1, "Skipped"), 90)
        listen(s, local(2, "Heard"), 190)
        listen(s, local(2, "Heard"), 190, Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT)
        listen(s, local(3, "Jingle", duration = 20), 19)
        assertEquals(listOf("Heard", "Heard"), counted)
        assertEquals("nothing leaves the phone", emptyList<String>(), sent)
    }

    @Test fun aServersSongIsStillSentOnce() = runTest {
        val counted = mutableListOf<String>(); val sent = mutableListOf<String>()
        var on = false
        val s = Scrobbler(player, backgroundScope, client = { null }, enabled = { on }, online = { false },
            submit = { id, _, _ -> sent += id }, count = { counted += it.id }, shutdownScope = { backgroundScope })
        listen(s, Song(id = "s1", title = "S", duration = 200), 120)
        assertEquals(emptyList<String>(), sent)
        on = true // switched on while it plays: as before, it still goes out
        advanceTimeBy(60_000); runCurrent()
        assertEquals(listOf("s1"), sent)
        assertEquals(listOf("s1"), counted)
    }

    // The page --------------------------------------------------------------------------------------

    @Test fun thePageFillsInAsYouListen() {
        val app = RuntimeEnvironment.getApplication() as ClearPlayApp
        val a = local(1, "First song"); val b = local(2, "Second song", artist = "Other")
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalClient provides null, LocalLibrary provides OfflineLibrary(listOf(a, b)), LocalActions provides NoActions) {
                    StatsScreen(0.dp)
                }
            }
        }
        fun sees(t: String) = rule.onAllNodesWithText(t, substring = true, ignoreCase = true).fetchSemanticsNodes().isNotEmpty()
        fun until(what: String, ok: () -> Boolean) {
            val end = System.currentTimeMillis() + 20_000
            while (!ok()) {
                assertTrue(what, System.currentTimeMillis() < end)
                org.robolectric.shadows.ShadowLooper.idleMainLooper()
                rule.waitForIdle(); Thread.sleep(10)
            }
        }
        until("nothing played yet") { sees("No plays yet") }
        assertTrue(sees("counted on this phone"))
        app.phonePlays.add(b)
        until("the listen shows by itself") { sees("Top artists") && sees("Other") }
        assertTrue(!sees("No plays yet"))
    }
}
