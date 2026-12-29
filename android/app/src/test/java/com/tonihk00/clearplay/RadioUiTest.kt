package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.Radio
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.LocalOnline
import com.tonihk00.clearplay.ui.UiActions
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.library.AlbumScreen
import com.tonihk00.clearplay.ui.library.ArtistScreen
import com.tonihk00.clearplay.ui.player.SongMenuContent
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.6.3 §6: Start radio in the song menu (every place opens the same menu) and on album and artist pages. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class RadioUiTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val started = ArrayList<Radio.Seed>()
    private val actions = object : UiActions { override fun startRadio(seed: Radio.Seed) { started += seed } }

    /** Music on this phone: not the server. */
    private val phoneLibrary = object : MusicLibrary by FakeServer.client { override val hasServer = false; override val serverAnswers = false }

    private fun show(online: Boolean = true, library: MusicLibrary? = FakeServer.client, content: @Composable () -> Unit) {
        rule.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(
                    LocalClient provides FakeServer.client, LocalFakeCovers provides FakeServer::cover, LocalActions provides actions,
                    LocalLibrary provides library, LocalOnline provides online,
                ) { content() }
            }
        }
        rule.waitForIdle()
    }

    private fun shown(text: String) = rule.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()

    @Test fun songMenuStartsRadioFromTheSong() {
        show { SongMenuContent(FakeServer.playing) {} }
        rule.onNodeWithText("Start radio").performClick()
        rule.waitForIdle()
        assertEquals(listOf<Radio.Seed>(Radio.Seed.OfSong(FakeServer.playing)), started)
    }

    @Test fun notForAPhoneSong() {
        show { SongMenuContent(FakeServer.playing.copy(id = Song.LOCAL_PREFIX + "12")) {} }
        assertEquals(false, shown("Start radio"))
        assertEquals(1, rule.onAllNodesWithContentDescription("Add to queue").fetchSemanticsNodes().size)
    }

    @Test fun notOffline() {
        show(online = false) { SongMenuContent(FakeServer.playing) {} }
        assertEquals(false, shown("Start radio"))
    }

    @Test fun notWithMusicOnThisPhone() {
        show(library = phoneLibrary) { SongMenuContent(FakeServer.playing) {} }
        assertEquals(false, shown("Start radio"))
    }

    @Test fun albumPage() {
        show { AlbumScreen("al1", 170.dp, null) {} }
        rule.waitUntil(10_000) { rule.onAllNodesWithContentDescription("Start radio").fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithContentDescription("Start radio").performClick()
        rule.waitForIdle()
        assertEquals(listOf<Radio.Seed>(Radio.Seed.OfAlbum("al1", "Neon Tides")), started)
    }

    @Test fun artistPage() {
        val kairo = "ar-${"Kairo".hashCode()}"
        show { ArtistScreen(kairo, 170.dp) {} }
        rule.waitUntil(10_000) { rule.onAllNodesWithContentDescription("Start radio").fetchSemanticsNodes().isNotEmpty() }
        rule.onNodeWithContentDescription("Start radio").performClick()
        rule.waitForIdle()
        assertEquals(listOf<Radio.Seed>(Radio.Seed.OfArtist(kairo, "Kairo")), started)
    }

    @Test fun albumPageOfflineHasNoRadio() {
        show(online = false) { AlbumScreen("al1", 170.dp, null) {} }
        rule.waitUntil(10_000) { shown("Neon Tides") }
        assertEquals(0, rule.onAllNodesWithContentDescription("Start radio").fetchSemanticsNodes().size)
    }
}
