package com.tonihk00.clearplay

import androidx.media3.exoplayer.offline.Download
import com.tonihk00.clearplay.data.DownloadState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.0 D2: what a pause and a download compose again. Counted in the running app, by the compiler's own trace marks. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xhdpi")
class V180ComposeTest : V180App() {
    private fun Map<String, Int>.of(vararg names: String) = names.associateWith { this[it] ?: 0 }

    @Test fun aPauseComposesTheMiniPlayerAndNothingAroundIt() {
        signIn(); show()
        plays(nd.songs)
        libraryTab("Songs")
        val ran = composed { rule.runOnUiThread { playerSays.value = playerSays.value.copy(isPlaying = false) } }
        assertTrue("the button changed: $ran", ran.getValue("MiniPlayer") >= 1)
        assertEquals("$ran", mapOf("MainScaffold" to 0, "Dock" to 0, "DockContent" to 0, "SongsTab" to 0, "SongRow" to 0, "LibraryScreen" to 0),
            ran.of("MainScaffold", "Dock", "DockContent", "SongsTab", "SongRow", "LibraryScreen"))
    }

    @Test fun aPauseWithTheFullPlayerOpenLeavesItsCoverAndQueueAlone() {
        signIn(); show()
        plays(nd.songs)
        rule.runOnUiThread { app.openPlayerRequests.tryEmit(Unit) }
        await("the full player") { seesIcon("Queue") }
        settle()
        val pause = { rule.runOnUiThread { playerSays.value = playerSays.value.let { it.copy(isPlaying = !it.isPlaying) } } }
        val cover = composed(pause)
        assertTrue("$cover", cover.getValue("TransportRow") >= 1)
        assertEquals("$cover", mapOf("MainScaffold" to 0, "CoverAndTitle" to 0), cover.of("MainScaffold", "CoverAndTitle"))
        tapIcon("Queue")
        val queue = composed(pause)
        assertEquals("$queue", mapOf("MainScaffold" to 0, "QueueList" to 0, "QueueRow" to 0), queue.of("MainScaffold", "QueueList", "QueueRow"))
    }

    @Test fun aDownloadThatMovesOnComposesItsRowAlone() {
        signIn(); show()
        val (a, b) = nd.songs.sortedBy { it.title }
        downloads(mapOf(a.id to DownloadState(Download.STATE_DOWNLOADING, 10f), b.id to DownloadState(Download.STATE_COMPLETED, 100f)))
        libraryTab("Songs")
        val ran = composed { downloads(mapOf(a.id to DownloadState(Download.STATE_DOWNLOADING, 11f), b.id to DownloadState(Download.STATE_COMPLETED, 100f))) }
        assertEquals("$ran", mapOf("DownloadBadge" to 1, "SongRow" to 0, "SongsTab" to 0, "MainScaffold" to 0), ran.of("DownloadBadge", "SongRow", "SongsTab", "MainScaffold"))
    }

    @Test fun anAlbumPageFollowsItsOwnSongsOnly() {
        signIn(); show()
        val album = nd.albums.first()
        val mine = nd.songs.first { it.albumId == album.id }
        val other = nd.songs.first { it.albumId != album.id }
        tap(album.name)
        await("the album") { sees(mine.title) }
        plays(nd.songs)
        fun moved(id: String) = composed { downloads(mapOf(id to DownloadState(Download.STATE_DOWNLOADING, Math.random().toFloat() * 50 + 1))) }
        moved(mine.id)
        val away = moved(other.id).let { moved(other.id) }
        assertEquals("another album's song: $away", mapOf("DetailHeader" to 0, "DownloadButton" to 0, "SongRow" to 0, "DownloadBadge" to 0), away.of("DetailHeader", "DownloadButton", "SongRow", "DownloadBadge"))
        val own = moved(mine.id).let { moved(mine.id) }
        assertEquals("one of its songs: $own", mapOf("DetailHeader" to 0, "DownloadButton" to 1, "SongRow" to 0, "DownloadBadge" to 1), own.of("DetailHeader", "DownloadButton", "SongRow", "DownloadBadge"))
        val pause = composed { rule.runOnUiThread { playerSays.value = playerSays.value.copy(isPlaying = false) } }
        assertEquals("a pause: $pause", mapOf("DetailHeader" to 0, "SongRow" to 0), pause.of("DetailHeader", "SongRow"))
    }
}
