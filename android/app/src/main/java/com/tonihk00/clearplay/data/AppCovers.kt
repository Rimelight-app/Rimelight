package com.tonihk00.clearplay.data

import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import coil3.SingletonImageLoader
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.ui.components.coverRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import java.io.File

/** When the covers are loaded that stay on the phone: those of the downloads ([DownloadCovers]) and the albums' ([CoversAhead]). */
internal class AppCovers(private val app: ClearPlayApp) {
    val ofDownloads = DownloadCovers(app.filesDir.resolve("download-covers"), ::otherAddresses)

    private val loader get() = SingletonImageLoader.get(app)

    /** The same server's other saved addresses: those with the same user name ([ScrobbleQueue] takes it the same way). */
    private fun otherAddresses(base: String): List<String> {
        val all = app.savedServers.value
        val user = all.firstOrNull { it.baseUrl == base }?.user ?: return emptyList()
        return all.mapNotNull { s -> s.baseUrl.takeIf { s.user == user && it != base } }
    }

    private fun sameServer(a: String?, b: String) = a != null && (a == b || a in otherAddresses(b))

    private class Need(val songs: List<Song>, val lastUrl: String?, val library: AppLibrary?, val ask: Boolean)

    /**
     * Follows the downloads and the library: the covers a song was downloaded with, and those that it and its album
     * have now, are kept. From the image cache if they are there, else from the server once it answers (with "Download
     * on Wi-Fi only" on Wi-Fi). One that can't be had isn't asked for again before the server was gone and is back.
     */
    @kotlin.OptIn(ExperimentalCoroutinesApi::class)
    @OptIn(UnstableApi::class)
    suspend fun keepThoseOf(downloads: Downloads) {
        withContext(Dispatchers.IO) { ofDownloads.open() }
        val stored = app.library.flatMapLatest { l ->
            (l as? AppLibrary)?.let { a -> combine(a.stamps("song", "album"), a.sync.state) { v, s -> (a to v).takeIf { s != null } } } ?: flowOf(null)
        }.distinctUntilChanged()
        val mayAsk = combine(app.connection.online, app.connection.unmetered, app.settings.state) { on, free, s -> on && (free || !s.downloadWifiOnly) }.distinctUntilChanged()
        val refused = HashSet<String>()
        var asked = false
        combine(downloads.all.filterNotNull(), app.lastServerUrl, stored, mayAsk) { songs, last, lib, ask -> Need(songs, last, lib?.first, ask) }.conflate().collect { need ->
            if (need.ask && !asked) refused.clear()
            asked = need.ask
            val wanted = HashMap<String, Set<String>>()
            val unsure = HashSet<String>()
            val from = need.songs.groupBy { it.server ?: need.lastUrl }
            for ((base, songs) in from) {
                if (base == null) continue
                val now = need.library?.takeIf { sameServer(it.client.server.baseUrl, base) }?.coversOf(songs.map { it.id })
                if (now == null) unsure += base
                wanted[base] = songs.mapNotNullTo(HashSet()) { it.coverArt?.substringAfter('|') }.apply { now?.let(::addAll) }
            }
            ofDownloads.keep(wanted, unsure.takeIf { null !in from }) { base, art, into -> load(base, art, into, mayAsk = { need.ask && refused.add("$base|$art") }) }
        }
    }

    private suspend fun load(base: String, art: String, into: File, mayAsk: () -> Boolean): Boolean {
        fun saved(key: String?) = key?.let { loader.diskCache?.openSnapshot(it) }?.use { it.data.toFile().copyTo(into, overwrite = true); true } == true
        val request = coverRequest(app, app.client, "srv:$base|$art", DownloadCovers.PX)
        // Kept already under the server's other address.
        (request?.data as? File)?.let { it.copyTo(into, overwrite = true); return true }
        if (saved(request?.diskCacheKey)) return true
        val client = app.client?.takeIf { sameServer(it.server.baseUrl, base) } ?: return false
        if (!mayAsk()) return false
        val asked = coverRequest(app, client, art, DownloadCovers.PX) ?: return false
        return loader.toDisk(asked) && saved(asked.diskCacheKey)
    }

    val ahead = CoversAhead(app.cacheDir.resolve("covers-ahead")) { art ->
        val request = app.client?.let { coverRequest(app, it, art, CoversAhead.PX) }
        request != null && (request.data is File || loader.toDisk(request))
    }

    /** The covers of a library that is read, while the app is on screen, the server answers and the network costs nothing. */
    @kotlin.OptIn(ExperimentalCoroutinesApi::class)
    suspend fun loadAhead() {
        val read = app.library.flatMapLatest { l -> (l as? AppLibrary)?.let { a -> a.sync.state.map { s -> s?.let { a to it.fullReadAt } } } ?: flowOf(null) }
        combine(read, app.onScreen, app.connection.online, app.connection.unmetered) { r, seen, on, free -> r?.takeIf { seen && on && free } }
            .distinctUntilChanged().collectLatest { r ->
                val library = r?.first ?: return@collectLatest
                delay(FIRST_MS)
                val albums = library.albumList("alphabeticalByName", CoversAhead.MAX + 1, 0)
                if (albums.size <= CoversAhead.MAX) ahead.run(library.client.server.baseUrl, albums.mapNotNull { it.coverArt })
            }
    }

    private companion object {
        /** What is on screen comes first. */
        const val FIRST_MS = 3_000L
    }
}
