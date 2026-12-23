package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.LocalConnectionLost
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.library.LibraryScreen
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.7.3 (U4): each Library tab is where it was left, for this account only, and nothing is asked again for it. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xxhdpi")
class V173PlaceTest {
    @get:Rule val rule = createComposeRule()

    private class Lib(val name: String) : MusicLibrary by OfflineLibrary(emptyList()) {
        override val hasServer = true
        override val serverAnswers = true
        val asked = ArrayList<String>()
        override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?): List<Album> {
            asked += "albums$offset"
            return (offset until minOf(150, offset + size)).map { Album(id = "al$it", name = "$name Album $it") }
        }
        override suspend fun songs(size: Int, offset: Int): List<Song> {
            asked += "songs$offset"
            return (offset until minOf(450, offset + size)).map { Song(id = "s$it", title = "$name Song $it") }
        }
        override suspend fun artists(): List<Artist> {
            asked += "artists"
            return (0 until 90).map { Artist(id = "ar$it", name = "$name Artist $it") }
        }
    }

    private var lib by mutableStateOf(Lib("One"))
    private var tab by mutableIntStateOf(0)
    private val restoration = StateRestorationTester(rule)

    private fun show() {
        restoration.setContent {
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(LocalLibrary provides lib, LocalConnectionLost provides {}) {
                    Box(Modifier.fillMaxSize()) { LibraryScreen(0.dp, null, tab = tab, onTab = { tab = it }) }
                }
            }
        }
        rule.waitForIdle()
    }

    /** The page, not the tab strip. */
    private val vertical = SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange)

    private fun go(t: Int) { tab = t; rule.waitForIdle(); rule.mainClock.advanceTimeBy(600); rule.waitForIdle() }
    private fun scrollTo(index: Int) { rule.onNode(hasScrollToIndexAction() and vertical).performScrollToIndex(index); rule.waitForIdle() }
    private fun sees(text: String) = rule.onNode(hasText(text)).assertIsDisplayed()

    @Test fun everyTabKeepsItsPlace() {
        show()
        scrollTo(40); sees("One Album 40")
        go(2); scrollTo(120); sees("One Song 120")
        go(1); scrollTo(50); sees("One Artist 50")
        val asked = lib.asked.toList()
        go(0); sees("One Album 40")
        go(2); sees("One Song 120")
        go(1); sees("One Artist 50")
        assertEquals("nothing is asked for again", asked, lib.asked)
    }

    @Test fun anotherAccountStartsAtTheTop() {
        show()
        scrollTo(40); go(2); scrollTo(120)
        lib = Lib("Two"); rule.waitForIdle()
        go(0); sees("Two Album 0")
        go(2); sees("Two Song 0")
    }

    @Test fun aNewProcessComesBackToTheTabItLeft() {
        show()
        scrollTo(40); go(1); scrollTo(50)
        restoration.emulateSavedInstanceStateRestore()
        rule.mainClock.advanceTimeBy(600); rule.waitForIdle()
        sees("One Artist 50")
        go(0); sees("One Album 40")
    }

    /** Offline because the login is refused: the header offers the way out; narrow, with large text. */
    @Test @Config(qualifiers = "w320dp-h640dp-xhdpi") fun aRefusedLoginOffersToLogInAgain() {
        var logins = 0
        var refused by mutableStateOf(false)
        rule.setContent {
            val d = androidx.compose.ui.platform.LocalDensity.current
            ClearPlayTheme(reduceMotion = true) {
                CompositionLocalProvider(
                    LocalLibrary provides OfflineLibrary(emptyList()), LocalConnectionLost provides {},
                    com.tonihk00.clearplay.ui.LocalOnline provides false,
                    com.tonihk00.clearplay.ui.LocalLoginRefused provides refused,
                    com.tonihk00.clearplay.ui.LocalLogInAgain provides { logins++ },
                    androidx.compose.ui.platform.LocalDensity provides androidx.compose.ui.unit.Density(d.density, 1.5f),
                ) { Box(Modifier.fillMaxSize()) { LibraryScreen(0.dp, null) } }
            }
        }
        sees("Offline")
        fun tabs() = rule.onNode(hasText("Albums") and androidx.compose.ui.test.hasClickAction()).fetchSemanticsNode().boundsInRoot
        val tabsWere = tabs()
        refused = true; rule.waitForIdle()
        assertEquals("the tabs stay in place", tabsWere, tabs())
        rule.onNode(hasText("Offline")).assertDoesNotExist()
        val chip = rule.onNode(hasText("Log in again") and androidx.compose.ui.test.hasClickAction())
        chip.assertIsDisplayed()
        val box = chip.fetchSemanticsNode()
        val d = box.layoutInfo.density.density
        assertEquals("room for a finger", true, box.size.height / d >= 48f && box.size.width / d >= 48f)
        chip.performClick()
        assertEquals(1, logins)
        rule.onNode(androidx.compose.ui.test.hasContentDescription("Shuffle library")).assertIsDisplayed()
    }
}
