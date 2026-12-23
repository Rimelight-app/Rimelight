package com.tonihk00.clearplay

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.data.library.EditQueue
import com.tonihk00.clearplay.data.library.LibraryStore
import com.tonihk00.clearplay.data.library.SyncRules
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 1.8.0 gate C: the answers from the phone against a real Navidrome's own, for every album, artist, decade,
 * genre and playlist of the test rig. Reads only. Runs when RIMELIGHT_RIG names the rig's address
 * (admin/test1234); never against anybody's real server.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class V180RigTest {
    private val rig = System.getenv("RIMELIGHT_RIG")

    private fun Song.asStored() = copy(artists = emptyList())
    private fun Album.asStored() = copy(song = song.map { it.asStored() }, originalReleaseDate = null, releaseDate = null)

    @Test fun everyPageIsTheServersOwn() = runBlocking {
        assumeTrue("no rig", rig != null)
        assumeTrue("a test rig only", Regex("http://(127\\.0\\.0\\.1|localhost):45\\d\\d").matches(rig!!))
        val context: Context = ApplicationProvider.getApplicationContext()
        val client = SubsonicClient(ServerConfig.fromPassword(rig, "admin", "test1234"))
        val file = context.filesDir.resolve("library/rig.db")
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val store = LibraryStore(context, file)
        val lib = AppLibrary(client, store, scope, MutableStateFlow(true), MutableStateFlow(OfflineLibrary(emptyList())), { true }, EditQueue(null))
        val differences = ArrayList<String>()
        fun compare(what: String, server: Any?, phone: Any?) {
            if (server == phone) return
            differences += what
            if (differences.size <= 20) println("DIFFERENT $what\n  server ${server.toString().take(400)}\n  phone  ${phone.toString().take(400)}")
        }
        val t0 = System.nanoTime()
        lib.sync.event(SyncRules.Event.signIn)
        lib.sync.join()
        assertTrue(lib.isStored)
        println("read in ${(System.nanoTime() - t0) / 1_000_000} ms, ${file.length() / 1_000_000} MB, ${lib.sync.state.value}")

        val albums = ArrayList<Album>()
        while (true) { val p = client.albumList("alphabeticalByName", 500, albums.size); albums += p; if (p.size < 500) break }
        compare("album list", albums.map { it.asStored() }, lib.albumList(size = Int.MAX_VALUE))
        compare("newest", client.albumList("newest", 500).map { it.id }, lib.albumList("newest", 500).map { it.id })
        for (a in albums) compare("album ${a.name}", client.album(a.id).asStored(), lib.album(a.id))

        val artists = client.artists()
        compare("artists", artists, lib.artists())
        for (a in artists) compare("artist ${a.name}", client.artist(a.id).let { x -> x.copy(album = x.album.map { it.asStored() }) }, lib.artist(a.id))

        var decades = 0
        for (from in 1900..2030 step 10) {
            // The app used to show the first 500 of a decade; the server's whole answer comes in pages.
            val all = ArrayList<String>()
            while (true) {
                val p = client.albumsOfYears(from, from + 9, all.size)
                all += p
                if (p.size < 500) break
            }
            if (all.isNotEmpty()) decades++
            compare("decade $from", all, lib.albumsByYear(from, from + 9).map { it.id })
        }

        val genres = client.genres()
        compare("genres", genres, lib.genres())
        var ofGenres = 0
        for (g in genres) {
            val all = ArrayList<Song>()
            while (true) { val p = client.songsByGenre(g.value, 500, all.size); all += p; if (p.size < 500) break }
            ofGenres += all.size
            compare("genre ${g.value}", all.map { it.asStored() }, lib.songsByGenre(g.value, Int.MAX_VALUE))
        }

        val lists = client.playlists()
        compare("playlists", lists, lib.playlists())
        for (l in lists) compare("playlist ${l.name}", client.playlist(l.id).entry.map { it.asStored() }, lib.playlist(l.id).entry)

        val songs = ArrayList<Song>()
        while (true) { val p = client.songs(500, songs.size); songs += p; if (p.isEmpty()) break }
        compare("songs", songs.map { it.asStored() }, lib.allSongs())
        val s = client.starred()
        compare("starred", Triple(s.artists, s.albums.map { it.asStored() }, s.songs.map { it.asStored() }), lib.starred().let { Triple(it.artists, it.albums, it.songs) })

        val asked = store.use { songs(1, 0); listOf("album", "artist", "years", "genre") }.associateWith { k -> store.use { keptLike("$k:%") } }
        println("compared ${albums.size} albums, ${artists.size} artists, $decades decades, ${genres.size} genres ($ofGenres songs), ${lists.size} playlists, ${songs.size} songs; ${differences.size} differences; asked behind: $asked")
        lib.close()
        scope.cancel()
        assertEquals(emptyList<String>(), differences)
    }

    private suspend fun SubsonicClient.albumsOfYears(from: Int, to: Int, offset: Int): List<String> {
        val text = java.net.URI(url("getAlbumList2", "type" to "byYear", "fromYear" to from, "toYear" to to, "size" to 500, "offset" to offset, "f" to "json")).toURL().readText()
        return Regex("\"albumList2\":\\{\"album\":(\\[.*])").find(text)?.groupValues?.get(1)?.let { SubsonicClient.json.decodeFromString<List<Album>>(it) }.orEmpty().map { it.id }
    }
}
