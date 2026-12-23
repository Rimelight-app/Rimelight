package com.tonihk00.clearplay.player

import android.os.SystemClock
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.Session
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.library.WhatPlays
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** What Android Auto's browse tree and the car's play requests read: the app ([AppAutoSource]), or fakes in tests. */
interface AutoSource {
    sealed interface Where {
        /** The signed-in account is still being read after 5 s. */
        data object Starting : Where
        data object SignedOut : Where
        data class Online(val library: MusicLibrary, val client: SubsonicClient, val server: String) : Where
        /** Signed in, but the server doesn't answer: [offline] lists only what plays (WhatPlays). */
        data class Offline(val server: String, val offline: MusicLibrary) : Where
        /** "Use music on this phone": no server. */
        data class Local(val library: MusicLibrary) : Where
    }

    /** Waits up to 5 s while the signed-in account is still being read (cold start), then says where the library is. */
    suspend fun where(): Where

    /** Finished downloads that play (covers as srv:<base>|<id>). */
    fun downloads(): List<Song>

    /** The phone's own music, empty when Settings → phone music is off. */
    fun phoneMusic(): List<Song>

    /** The queue saved on this phone, if it belongs to the account in use (disk only). */
    suspend fun savedQueue(): SavedPlayback?

    /** The signed-in server's client (stream URLs, cover URIs), or null. */
    fun client(): SubsonicClient?

    /** Queue items, built exactly as the app builds them (bitrate, format, downloads, phone music). */
    fun items(songs: List<Song>): List<MediaItem>

    /** Emits when the account or what plays (online, offline, downloads, phone music) changes. */
    val changes: Flow<Unit>

    /** The server didn't answer a request: check again (the app then switches to downloads). */
    fun serverFailed() {}

    /** Ask the server whether it still answers (Android Auto shows Home and nothing else would notice). */
    fun checkServer() = serverFailed()

    /** Where Start radio gets similar songs: the server while it answers, else null (ClearPlayApp.similarSource). */
    fun similar(): SimilarSource? = null

    /** A radio started in the car turns on "Keep playing similar music", as the app's does (1.6.5 §4). */
    suspend fun similarOn() {}
}

/** The app's own state, as the car sees it. */
@OptIn(UnstableApi::class)
class AppAutoSource(private val app: ClearPlayApp) : AutoSource {
    override suspend fun where(): AutoSource.Where {
        val s = withTimeoutOrNull(5_000) { app.session.first { it !is Session.Loading } } ?: return AutoSource.Where.Starting
        return when (s) {
            is Session.Active -> {
                val name = serverName(s.client)
                // Cold start (Android Auto started the process): the first moments can look offline
                // (no network for a process started in the background yet, the first ping not back).
                // Wait a little for the server check rather than show the car the offline library.
                val age = SystemClock.elapsedRealtime() - android.os.Process.getStartElapsedRealtime()
                if (!app.connection.online.value && age < COLD_START_MS) {
                    withTimeoutOrNull((COLD_START_MS - age).coerceAtMost(5_000)) { app.connection.online.first { it } }
                }
                if (app.connection.online.value) AutoSource.Where.Online(app.appLibrary ?: s.client, s.client, name)
                else AutoSource.Where.Offline(name, WhatPlays(app.appLibrary ?: app.onPhone.value, app.playable.value, downloads() + phoneMusic()))
            }
            Session.Local -> AutoSource.Where.Local(app.library.value ?: OfflineLibrary(downloads() + phoneMusic(), app.downloads::savedLyrics))
            else -> AutoSource.Where.SignedOut
        }
    }

    /** With the library's tags where it knows the song; none offline when Playback source is "Always server". */
    override fun downloads(): List<Song> {
        val plays = app.playable.value
        val now = app.downloadedSongs.value.associateBy { it.id }
        return app.downloads.songs.value.filter(plays::song).map { now[it.id] ?: app.withOfflineCover(it) }
    }

    override fun phoneMusic(): List<Song> = if (app.settings.state.value.phoneMusic) app.phone.songs.value else emptyList()

    override suspend fun savedQueue(): SavedPlayback? {
        val s = withTimeoutOrNull(5_000) { app.session.first { it !is Session.Loading } } ?: return null
        if (s !is Session.Active && s !is Session.Local) return null
        val key = QueueStore.keyOf((s as? Session.Active)?.client)
        return withContext(Dispatchers.IO) { app.queueStore.load() }?.takeIf { it.server == key && it.songs.isNotEmpty() }
    }

    override fun client(): SubsonicClient? = app.client

    override fun items(songs: List<Song>): List<MediaItem> = queueItems(songs, app.client, app)

    /** The library is the same object online and offline, and whatever is downloaded: those count on their own. */
    override val changes: Flow<Unit> =
        combine(app.session, app.playable, app.connection.online, app.onPhone) { s, plays, on, ph -> listOf(s, plays, on, ph) }.distinctUntilChanged().drop(1).map { }

    override fun serverFailed() = app.connection.recheck()
    override fun similar(): SimilarSource? = app.similarSource()
    override suspend fun similarOn() = app.settings.update { it.copy(similarMusic = true) }

    companion object {
        /** How long after the process starts an offline look may still be the start-up (see where()). */
        private const val COLD_START_MS = 10_000L

        /** The server as the user named it, else its host (never the whole address with a path). */
        fun serverName(c: SubsonicClient): String =
            c.server.name.ifBlank { runCatching { java.net.URI(c.server.baseUrl).host }.getOrNull() ?: "your server" }
    }
}
