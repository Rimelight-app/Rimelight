package com.tonihk00.clearplay.auto

import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import com.tonihk00.clearplay.FakeServer
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.player.AutoSource
import com.tonihk00.clearplay.player.SavedPlayback
import com.tonihk00.clearplay.player.queueItems
import kotlinx.coroutines.flow.MutableSharedFlow

/** The car's view of the app, made of FakeServer data; tests change [where] and friends as they go. */
@UnstableApi
class FakeAutoSource(
    var client: SubsonicClient? = FakeServer.client,
    var downloads: List<Song> = emptyList(),
    var phone: List<Song> = emptyList(),
    var saved: SavedPlayback? = null,
) : AutoSource {
    /** null: online with [client]; otherwise this. */
    var override: AutoSource.Where? = null
    var serverFailures = 0
    override val changes = MutableSharedFlow<Unit>(extraBufferCapacity = 4)

    val offline: MusicLibrary get() = OfflineLibrary(downloads + phone)

    override suspend fun where(): AutoSource.Where = override ?: client?.let { AutoSource.Where.Online(it, it, "Demo server") } ?: AutoSource.Where.SignedOut
    override fun downloads() = downloads
    override fun phoneMusic() = phone
    override suspend fun savedQueue() = saved
    override fun client() = client
    override fun items(songs: List<Song>): List<MediaItem> = queueItems(songs, client, null)
    override fun serverFailed() { serverFailures++ }
    /** Start radio's songs (1.6.5): FakeServer's getSimilarSongs / getSimilarSongs2, or this. */
    var similarOverride: com.tonihk00.clearplay.player.SimilarSource? = null
    override fun similar(): com.tonihk00.clearplay.player.SimilarSource? = similarOverride ?: client
    /** Times a radio turned "Keep playing similar music" on. */
    @Volatile var similarTurnedOn = 0
    override suspend fun similarOn() { similarTurnedOn++ }

    fun goOffline() { override = AutoSource.Where.Offline("Demo server", offline) }
    fun signOut() { override = AutoSource.Where.SignedOut; client = null }
}
