package com.tonihk00.clearplay.data

import android.content.Context
import androidx.core.net.toUri
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.NoOpCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.DownloadService
import androidx.media3.exoplayer.scheduler.Requirements
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.player.CpDownloadService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import java.io.File
import java.util.concurrent.Executors

/**
 * One song's download state for the UI. [transcode] is (kbps, format) when the file was saved
 * converted (Settings → Downloads quality), null when it is the original file.
 */
@androidx.annotation.OptIn(UnstableApi::class)
data class DownloadState(val state: Int, val percent: Float, val transcode: Pair<Int, String?>? = null) {
    val done get() = state == Download.STATE_COMPLETED
    val active get() = state == Download.STATE_QUEUED || state == Download.STATE_DOWNLOADING || state == Download.STATE_RESTARTING
    val failed get() = state == Download.STATE_FAILED
}

/** Why a download failed, as far as the user can do something about it. */
enum class DownloadError(val text: String) {
    NoSpace("Not enough space on this phone"),
    Login("Your server rejected the login"),
    Missing("The song is no longer on your server"),
    Network("Your server couldn't be reached"),
    Other("The download failed"),
    ;

    companion object {
        /** Never the exception's own words: they can hold the address with its login. */
        fun of(e: Throwable?): DownloadError {
            var at = e
            while (at != null) {
                if (at is androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException) return when (at.responseCode) {
                    401, 403 -> Login
                    404, 410 -> Missing
                    else -> Network
                }
                if (at is android.system.ErrnoException && at.errno == android.system.OsConstants.ENOSPC || at.message?.contains("ENOSPC") == true) return NoSpace
                if (at is androidx.media3.datasource.HttpDataSource.HttpDataSourceException) return Network
                at = at.cause
            }
            return Other
        }
    }
}

/**
 * A Subsonic server refuses with "200 OK" and an error in JSON or XML, and a hotel's network answers
 * everything with its login page: saved as they came, they were songs that never played. Such an
 * answer gets the status that says what it is, so the download fails with that reason.
 */
internal object OnlyMusic : okhttp3.Interceptor {
    private val code = Regex("""["\s]code"?\s*[:=]\s*"?(\d+)""")

    override fun intercept(chain: okhttp3.Interceptor.Chain): okhttp3.Response {
        val answer = chain.proceed(chain.request())
        val type = answer.body.contentType() ?: return answer
        val text = type.type == "text" || type.subtype.contains("json") || type.subtype.contains("xml")
        if (!answer.isSuccessful || !text) return answer
        val status = when (runCatching { code.find(answer.peekBody(4_096).string())?.groupValues?.get(1)?.toInt() }.getOrNull()) {
            40, 41, 42, 43, 44, 50 -> 401 // wrong login, or one that may not do this
            70 -> 404
            else -> 502
        }
        return answer.newBuilder().code(status).build()
    }
}

/** Downloads that aren't playable yet: [running] (or waiting), and the [failed] ones with their reason, if it is known. */
data class PendingDownloads(val running: List<Song> = emptyList(), val failed: List<Pair<Song, DownloadError>> = emptyList(), val waitingForWifi: Boolean = false)

/**
 * Offline downloads (Media3 DownloadManager). Files live in a private cache that is never
 * evicted; playback reads through the same cache, keyed by song id, so a downloaded song
 * plays from storage at any streaming setting and with no network.
 */
// Uses Media3's DownloadManager (unstable API) inside; callers don't need to opt in.
@androidx.annotation.OptIn(UnstableApi::class)
class Downloads(private val context: Context, private val scope: CoroutineScope, parts: Parts = Parts(context)) {
    /** What can be made on any thread: the app does it while it starts, so the first frame doesn't wait for it. */
    class Parts(context: Context) {
        val db = StandaloneDatabaseProvider(context)
        val cache = SimpleCache(File(context.filesDir, "downloads"), NoOpCacheEvictor(), db)
        val upstream: DataSource.Factory = OkHttpDataSource.Factory(OkHttpClient.Builder().addInterceptor(OnlyMusic).build())
    }

    val cache = parts.cache

    val manager = DownloadManager(context, parts.db, cache, parts.upstream, Executors.newFixedThreadPool(2)).apply {
        maxParallelDownloads = 2
    }

    private val _states = MutableStateFlow<Map<String, DownloadState>>(emptyMap())
    val states: StateFlow<Map<String, DownloadState>> = _states

    private val _songs = MutableStateFlow<List<Song>>(emptyList())
    /** Completed downloads (newest album first, songs in track order), with the metadata saved at download time. */
    val songs: StateFlow<List<Song>> = _songs

    private val _all = MutableStateFlow<List<Song>?>(null)
    /** Every song that was asked for, finished or not: their covers are kept ([DownloadCovers]). Null until the index is read. */
    val all: StateFlow<List<Song>?> = _all

    private val _pending = MutableStateFlow(PendingDownloads())
    val pending: StateFlow<PendingDownloads> = _pending
    /** Why each failed one failed, since the app started (the index keeps no reason). */
    private val errors = java.util.concurrent.ConcurrentHashMap<String, DownloadError>()

    private val _bytes = MutableStateFlow(0L)
    val bytes: StateFlow<Long> = _bytes

    private var poller: Job? = null

    /** Asked for by every change of a download; changes during a scan are one more scan after it. */
    private val refreshes = Channel<Unit>(Channel.CONFLATED)

    /** A download's song with the request data it was read from (the same data isn't decoded again). */
    private class Known(val data: ByteArray, val song: Song?)
    @Volatile private var known = emptyMap<String, Known>()
    /** Being removed: the index still lists them for a moment, but nothing may be saved for them any more. */
    private val leaving = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    private val fills = java.util.Collections.synchronizedSet(HashSet<Job>())

    init {
        manager.addListener(object : DownloadManager.Listener {
            override fun onDownloadChanged(m: DownloadManager, download: Download, finalException: Exception?) {
                if (download.state == Download.STATE_FAILED) errors[download.request.id] = DownloadError.of(finalException) else errors.remove(download.request.id)
                refresh()
            }
            override fun onWaitingForRequirementsChanged(m: DownloadManager, waiting: Boolean) = refresh()
            override fun onDownloadRemoved(m: DownloadManager, download: Download) = refresh()
            override fun onInitialized(m: DownloadManager) = refresh()
        })
        manager.resumeDownloads()
        refresh()
        scope.launch { keepIndexed() }
    }

    fun setWifiOnly(wifiOnly: Boolean) {
        manager.requirements = Requirements(if (wifiOnly) Requirements.NETWORK_UNMETERED else Requirements.NETWORK)
    }

    /** Playback data source: cached (downloaded) bytes first, the network otherwise. Never writes. */
    fun playbackFactory(network: DataSource.Factory): DataSource.Factory =
        CacheDataSource.Factory()
            .setCache(cache)
            .setUpstreamDataSourceFactory(network)
            .setCacheWriteDataSinkFactory(null)
            .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)

    /** Size of a completed download (by cache key), or null if it isn't fully downloaded. */
    fun downloadedLength(key: String): Long? {
        val id = key.removePrefix("song:")
        if (_states.value[id]?.done != true) return null
        val len = androidx.media3.datasource.cache.ContentMetadata.getContentLength(cache.getContentMetadata(key))
        return len.takeIf { it > 0 }
    }

    fun download(client: SubsonicClient, songs: List<Song>, maxBitRate: Int, format: String?) {
        val todo = songs.filter { !it.isLocal && _states.value[it.id]?.let { st -> st.done || st.active } != true }
        leaving.removeAll(todo.map { it.id }.toSet())
        for (s in todo) {
            val meta = s.copy(server = client.server.baseUrl)
            val request = DownloadRequest.Builder(s.id, client.streamUrl(s.id, maxBitRate, format).toUri())
                .setCustomCacheKey(cacheKey(s.id))
                .setData(SubsonicClient.json.encodeToString(Song.serializer(), meta).toByteArray())
                .build()
            DownloadService.sendAddDownload(context, CpDownloadService::class.java, request, false)
        }
        // Lyrics too, so the lyrics view works offline. After the downloads were asked for: a server
        // that doesn't answer writes nothing and never holds a download up.
        val fill = scope.launch(Dispatchers.IO) { LyricsSync.fill(client, todo, lyrics, client.server.baseUrl) { it !in leaving } }
        fills += fill
        fill.invokeOnCompletion { fills -= fill }
    }

    /**
     * The failed ones again, in the quality they were asked for, with today's login. Only the
     * signed-in server's; what was already loaded stays. Songs that are done are never asked for.
     */
    fun retryFailed(client: SubsonicClient) {
        scope.launch {
            val again = withContext(Dispatchers.IO) {
                val out = ArrayList<DownloadRequest>()
                manager.downloadIndex.getDownloads(Download.STATE_FAILED).use { c ->
                    while (c.moveToNext()) {
                        val old = c.download.request
                        val song = runCatching { SubsonicClient.json.decodeFromString(Song.serializer(), String(old.data)) }.getOrNull() ?: continue
                        if (song.server != client.server.baseUrl) continue
                        val (kbps, format) = transcodeOf(old.uri.toString()) ?: (0 to null)
                        out += DownloadRequest.Builder(old.id, client.streamUrl(old.id, kbps, format).toUri())
                            .setCustomCacheKey(old.customCacheKey).setData(old.data).build()
                    }
                }
                out
            }
            again.forEach { DownloadService.sendAddDownload(context, CpDownloadService::class.java, it, false) }
        }
    }

    /** filesDir/lyrics: the lyrics saved with downloads (kept up to date by [LyricsSync]). */
    val lyrics: LyricsStore = LyricsStore(File(context.filesDir, "lyrics").apply { mkdirs() }) { id ->
        // Versions before 1.8.2 named the file only after the id, with "_" for what a name can't have.
        fun plain(x: String) = x.replace(Regex("[^A-Za-z0-9_-]"), "_")
        val name = plain(id)
        known.keys.any { it != id && it.length == id.length && plain(it) == name }
    }

    /** The server the download of [id] came from (its address), or null: none, or one from before that was kept. */
    fun serverOf(id: String): String? = known[id]?.song?.server

    /** [id] is a finished download of [server]'s song, not one with the same id from elsewhere, and it stays. An unknown origin counts as [server]'s. */
    fun holds(id: String, server: String?): Boolean =
        _states.value[id]?.done == true && id !in leaving && (server == null || serverOf(id).let { it == null || it == server })

    /** Lyrics saved with a download, or null. */
    fun savedLyrics(id: String): com.tonihk00.clearplay.data.api.Lyrics? = lyrics.load(id, serverOf(id))

    fun remove(ids: Collection<String>) {
        leaving += ids
        ids.forEach {
            DownloadService.sendRemoveDownload(context, CpDownloadService::class.java, it, false)
            lyrics.remove(it, serverOf(it))
        }
    }

    fun removeAll() {
        synchronized(fills) { fills.toList() }.forEach { it.cancel() }
        leaving += _states.value.keys
        DownloadService.sendRemoveAllDownloads(context, CpDownloadService::class.java, false)
        lyrics.deleteAll()
    }

    private fun refresh() { refreshes.trySend(Unit) }

    private class Scan(val states: Map<String, DownloadState>, val songs: List<Song>, val all: List<Song>, val bytes: Long, val running: Boolean, val pending: PendingDownloads)

    /** One scan at a time, in order; results are published on the main thread, as the progress is. */
    private suspend fun keepIndexed() {
        for (r in refreshes) {
            val scan = try {
                withContext(Dispatchers.IO) { scan() }
            } catch (e: java.io.IOException) {
                android.util.Log.w("Downloads", "download index not read", e)
                continue // the next change reads it again
            }
            _states.value = scan.states
            _songs.value = scan.songs
            _all.value = scan.all
            _bytes.value = scan.bytes
            _pending.value = scan.pending.copy(waitingForWifi = scan.pending.running.isNotEmpty() && manager.notMetRequirements and Requirements.NETWORK_UNMETERED != 0)
            // DownloadManager does not report progress on its own; poll while something runs.
            if (scan.running && poller?.isActive != true) poller = scope.launch { poll() }
        }
    }

    private suspend fun poll() {
        while (manager.currentDownloads.isNotEmpty()) {
            delay(1000)
            _states.value = _states.value + manager.currentDownloads.associate { it.request.id to stateOf(it) }
        }
    }

    private fun stateOf(d: Download) = DownloadState(d.state, d.percentDownloaded.coerceAtLeast(0f), transcodeOf(d.request.uri.toString()))

    private fun scan(): Scan {
        val all = ArrayList<Download>()
        manager.downloadIndex.getDownloads().use { c -> while (c.moveToNext()) all += c.download }
        val before = known
        known = all.associate { d ->
            val id = d.request.id
            id to (before[id]?.takeIf { it.data.contentEquals(d.request.data) }
                ?: Known(d.request.data, runCatching { SubsonicClient.json.decodeFromString(Song.serializer(), String(d.request.data)) }.getOrNull()))
        }
        return Scan(
            states = all.associate { it.request.id to stateOf(it) },
            songs = all.filter { it.state == Download.STATE_COMPLETED }
                .sortedByDescending { it.updateTimeMs }
                .mapNotNull { known.getValue(it.request.id).song }
                // Newest album first, its songs in track order.
                .groupBy { it.albumId ?: it.id }
                .values
                .flatMap { album -> album.sortedWith(compareBy({ it.discNumber ?: 0 }, { it.track ?: 0 })) },
            all = all.mapNotNull { known.getValue(it.request.id).song },
            bytes = runCatching { cache.cacheSpace }.getOrDefault(0L),
            running = all.any { it.state == Download.STATE_DOWNLOADING },
            pending = PendingDownloads(
                running = all.filter { it.state == Download.STATE_QUEUED || it.state == Download.STATE_DOWNLOADING || it.state == Download.STATE_RESTARTING }
                    .mapNotNull { known.getValue(it.request.id).song },
                failed = all.filter { it.state == Download.STATE_FAILED }
                    .mapNotNull { d -> known.getValue(d.request.id).song?.let { it to (errors[d.request.id] ?: DownloadError.Other) } },
            ),
        )
    }

    companion object {
        fun cacheKey(songId: String) = "song:$songId"

        /**
         * (kbps, format) when a download URL asked the server to convert, null for the original file
         * (no cap, cap 0, or format=raw; downloads from before 1.5 had no format at all).
         */
        fun transcodeOf(url: String): Pair<Int, String?>? {
            val q = url.substringAfter('?', "").split('&').associate { it.substringBefore('=') to it.substringAfter('=', "") }
            val cap = q["maxBitRate"]?.toIntOrNull() ?: 0
            val format = q["format"]?.takeIf { it.isNotBlank() }
            return if (cap <= 0 || format == "raw") null else cap to format
        }
    }
}
