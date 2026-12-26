package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.LocalOnline
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.LocalClient
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.8.0: the whole library shows without the server, so covers have to do with what is on the phone, and come later. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class V180CoverInsteadTest : V180CoverApp() {
    private val album = "al-al-neon tides"
    private fun asked(art: String) = covers().filter { it.startsWith("id=$art ") }.map { it.substringAfter("size=").toInt() }

    @Test fun withoutTheServerACoverShowsInTheSizeThatIsThere() {
        signIn()
        assertEquals("the grid's", 300, load(album, 300)?.width)
        assertEquals(150, load("mf-s2", 150)?.width)
        connection(false)
        assertEquals("the album's page", 300, load(album, 600)?.width)
        assertEquals("a row", 300, load(album, 150)?.width)
        assertEquals("a smaller one is better than none", 150, load("mf-s2", 600)?.width)
        assertNull("another album's isn't taken", load("al-al-quiet rooms", 600))
    }

    @Test fun aSongShowsItsAlbumsCoverWhileItsOwnIsNotThere() {
        signIn()
        val song = nd.songs.first { it.albumId == album.removePrefix("al-") }
        load(album, 300)
        connection(false)
        assertEquals(300, load(song.coverArt!!, 150)?.width)
        assertEquals("one that came from a download, too", 300, load("srv:$url|${song.coverArt}", 600)?.width)
        connection(true)
        assertEquals("its own with the server", 150, load(song.coverArt!!, 150)?.width)
    }

    @Test fun withTheServerEachSizeIsAskedForAsBefore() {
        signIn()
        load(album, 300)
        assertEquals(600, load(album, 600)?.width)
        assertEquals(150, load(album, 150)?.width)
        assertEquals(listOf(300, 600, 150), asked(album))
        // The server can't make one size: another one shows, and the error that came isn't kept as a picture.
        val good = nd.pictures!!
        nd.pictures = { id, size -> if (size == 600) null else good(id, size) }
        load("mf-s1", 300)
        assertEquals(300, load("mf-s1", 600)?.width)
        nd.pictures = good
        assertEquals(600, load("mf-s1", 600)?.width)
        assertEquals(listOf(300, 600, 600), asked("mf-s1"))
    }

    @Test fun coversThatCouldntLoadComeWithTheServer() {
        signIn()
        show()
        connection(false)
        libraryTab("Songs")
        settle(3_000)
        val from = covers().size
        fun songs() = covers().drop(from).filter { it.startsWith("id=mf-") }
        connection(true)
        await("the songs on screen have their covers") { songs().size >= 3 }
        settle(5_000)
        val each = songs()
        assertEquals("each asked for once", each.toSet().size, each.size)
    }

    private var online by mutableStateOf(true)
    /** One cover from the server, and beside it a song without any. */
    private fun one(art: String, px: Int = 150) {
        rule.setContent {
            CompositionLocalProvider(LocalClient provides app.client, LocalOnline provides online) {
                Row { Cover(art, Modifier.size(48.dp).testTag("cover"), sizePx = px); Cover(null, Modifier.size(48.dp).testTag("none"), sizePx = px) }
            }
        }
        settle()
    }
    private fun pixels(tag: String) = rule.onNodeWithTag(tag).captureToImage().let { i -> IntArray(i.width * i.height).also { i.readPixels(it) } }

    @Test fun oneThatIsRefusedIsAskedForOnceMoreAndThenWhenTheServerWasGone() {
        signIn()
        val good = nd.pictures!!
        nd.pictures = { id, size -> if (id == "mf-s1") null else good(id, size) }
        one("mf-s1")
        await("asked") { asked("mf-s1").size == 1 }
        settle(1_000)
        assertArrayEquals("it looks like a song without a cover", pixels("none"), pixels("cover"))
        await("a little later once more") { asked("mf-s1").size == 2 }
        settle(60_000)
        assertEquals("and then no more", 2, asked("mf-s1").size)
        rule.runOnUiThread { online = false }; settle(30_000)
        assertEquals("not while the server is away", 2, asked("mf-s1").size)
        nd.pictures = good
        rule.runOnUiThread { online = true }
        await("when it is back") { asked("mf-s1").size == 3 }
        settle(2_000)
        assertEquals("the picture is there", false, pixels("none").contentEquals(pixels("cover")))
        rule.runOnUiThread { online = false }; settle(); rule.runOnUiThread { online = true }; settle(10_000)
        assertEquals("a cover that is there isn't asked for", 3, asked("mf-s1").size)
    }

    @Test fun aSmallerOneGivesWayToTheRightOneWithTheServer() {
        signIn()
        load(album, 300)
        connection(false)
        online = false
        one(album, 600)
        assertEquals("the grid's shows", false, pixels("none").contentEquals(pixels("cover")))
        nd.down = false
        connection(true)
        rule.runOnUiThread { online = true }
        await("the page's own size") { asked(album) == listOf(300, 600) }
        settle(10_000)
        assertEquals(listOf(300, 600), asked(album))
    }

    @Test fun aSongOfThePhoneWithoutAPictureShowsThePlaceholderAndIsLeftAtThat() {
        signIn()
        val ran = composed { one("local:7"); settle(10_000) }
        assertArrayEquals(pixels("none"), pixels("cover"))
        assertEquals("composed, but nobody asks again", listOf(true, false), listOf("Cover", "AskAgain").map { it in ran })
    }
}
