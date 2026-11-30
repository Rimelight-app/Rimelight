package com.tonihk00.clearplay.auto

import androidx.media3.common.util.UnstableApi
import androidx.media3.session.RimelightLegacyLists
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.player.AutoBrowser
import com.tonihk00.clearplay.player.AutoId
import com.tonihk00.clearplay.player.AutoIds
import com.tonihk00.clearplay.player.AutoNode
import com.tonihk00.clearplay.player.AutoSource
import com.tonihk00.clearplay.player.AutoTree
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import kotlin.random.Random

/**
 * 1.6.2 step B: a library too big for one car list comes as letter folders; every album and
 * artist is reachable, no folder is cut (Media3's own count), and a small library stays flat.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AutoLetterFoldersTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
    private val source = FakeAutoSource()
    private val browser = AutoBrowser(RuntimeEnvironment.getApplication(), scope, source)

    @After fun stop() = scope.cancel()

    /** Names like the big rig's: many "The …", some Cyrillic, digits and symbols, accents, long ones. */
    private fun names(n: Int, seed: Int): List<String> {
        val r = Random(seed)
        val first = listOf("The", "Live", "Greatest", "Night", "Ёлка", "Йога", "Ярко", "Émile", "Ørjan", "1999", "(Remix)", "Don", "Tha", "Theory", "Zero")
        return (0 until n).map { i ->
            val base = "${first[r.nextInt(first.size)]} ${(1..r.nextInt(1, 4)).joinToString(" ") { "w${r.nextInt(1000)}" }}"
            if (i % 97 == 0) base + " " + "x".repeat(280) else base
        }
    }

    private fun bigLibrary(albums: Int, artists: Int): MusicLibrary {
        val a = names(albums, 1).mapIndexed { i, n -> Album("al-${"%05d".format(i)}_abcdef01", n, "Artist ${i % 700}", coverArt = "al-${"%05d".format(i)}_abcdef01") }
        val ar = names(artists, 2).mapIndexed { i, n -> Artist("ar-${"%05d".format(i)}", n, albumCount = i % 9, coverArt = "ar-${"%05d".format(i)}") }
        return object : MusicLibrary by FakeServer.client!! {
            override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?) = a.drop(offset).take(size)
            override suspend fun artists() = ar
        }
    }

    private fun online(lib: MusicLibrary) = AutoSource.Where.Online(lib, FakeServer.client!!, "Demo server")

    /** Every leaf row under [id], checking each list the way Media3 counts it. */
    private suspend fun crawl(id: AutoId, where: AutoSource.Where, leaves: MutableList<AutoNode>, lists: MutableList<Int>) {
        val rows = browser.loaded(id, where)!!.nodes
        assertEquals("${AutoIds.encode(id)} arrives whole", rows.size, RimelightLegacyLists.fittingCount(rows.map(browser::item)))
        assertTrue("no 'Showing N of M' in ${AutoIds.encode(id)}", rows.none { it.id == AutoId.Message })
        lists += rows.size
        for (r in rows) {
            if (r.id is AutoId.Letter) {
                val count = r.subtitle!!.substringBefore(' ').toInt()
                val before = leaves.size
                crawl(r.id, where, leaves, lists)
                assertEquals("${r.title} says how many it holds", count, leaves.size - before)
            } else {
                leaves += r
            }
        }
    }

    @Test fun bigLibraryAlbumsAndArtistsComeInLetterFoldersWithNothingLost() = runBlocking {
        val where = online(bigLibrary(5009, 2005))
        for ((root, total) in listOf(AutoId.LibAlbums to 5009, AutoId.LibArtists to 2005)) {
            val top = browser.loaded(root, where)!!.nodes
            assertTrue("$root: letter folders", top.all { it.id is AutoId.Letter && it.listRow })
            assertTrue(top.map { it.title }.toString(), top.map { it.title }.containsAll(listOf("T", "#", "Й", "Я", "Е", "E", "O")))
            val leaves = ArrayList<AutoNode>()
            val lists = ArrayList<Int>()
            crawl(root, where, leaves, lists)
            assertEquals("$root: every row reachable", total, leaves.size)
            assertEquals("$root: none twice", total, leaves.map { it.id }.toSet().size)
            println("$root: ${top.size} letters, ${lists.size} lists, largest ${lists.max()} rows")
        }
        // A split letter: its ranges are folders of albums (grid), the letter itself a list.
        val t = browser.loaded(AutoId.LibAlbums, where)!!.nodes.first { it.title == "T" }
        val ranges = browser.loaded(t.id, where)!!.nodes
        assertTrue("T is split: ${ranges.map { it.title }}", ranges.size > 1 && ranges.all { (it.id as AutoId.Letter).from != null })
        assertEquals(AutoNode.Kind.ListFolder, t.kind)
        assertTrue(ranges.all { it.kind == AutoNode.Kind.AlbumFolder })
        // A folder id that no longer exists (the library changed) is an empty list, not an error.
        assertEquals(0, browser.loaded(AutoId.Letter(AutoId.LetterList.Albums, "T", "zz", "zz"), where)!!.nodes.size)
    }

    @Test fun aLibraryThatFitsStaysFlat() = runBlocking {
        val where = online(bigLibrary(88, 60))
        val albums = browser.loaded(AutoId.LibAlbums, where)!!.nodes
        assertEquals(88, albums.size)
        assertTrue(albums.all { it.kind == AutoNode.Kind.Album })
        assertEquals(AutoTree.albumsAZ(bigLibrary(88, 60).albumList(size = 500)).map { it.id }, albums.map { it.id })
        assertNull(browser.letterFolders(albums))
        assertEquals(60, browser.loaded(AutoId.LibArtists, where)!!.nodes.count { it.kind == AutoNode.Kind.Artist })
    }

    @Test fun letterRowsAreListRowsInTheCar() {
        val row = AutoTree.letterRows(AutoId.LetterList.Albums, com.tonihk00.clearplay.player.AutoLetters.group(listOf(AutoNode(AutoId.Album("a"), "Abba", kind = AutoNode.Kind.Album)), java.util.Locale.ENGLISH, com.tonihk00.clearplay.player.AutoLetters.Measure({ 1 }, 10))).single()
        val extras = browser.item(row).mediaMetadata.extras!!
        assertEquals(androidx.media3.session.MediaConstants.EXTRAS_VALUE_CONTENT_STYLE_LIST_ITEM, extras.getInt(androidx.media3.session.MediaConstants.EXTRAS_KEY_CONTENT_STYLE_SINGLE_ITEM))
        assertEquals("1 album", row.subtitle)
        assertEquals("lib/albums/letter/A", browser.item(row).mediaId)
    }
}
