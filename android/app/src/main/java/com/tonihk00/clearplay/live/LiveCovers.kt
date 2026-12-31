package com.tonihk00.clearplay.live

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.PowerManager
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.RenderersFactory
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.mediacodec.MediaCodecAdapter
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.video.MediaCodecVideoRenderer
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.util.concurrent.TimeUnit

/** The four places live covers may play. Nowhere else (lists, the car, the notification, the widget). */
enum class LivePlace { AlbumPage, NowPlayingBar, FullPlayer, AlbumsGrid }

/** What a place's video should do now. */
enum class LiveMode {
    /** Nothing: no player (released at once). */
    Off,
    /** Keep the player and its frame, paused (the grid while it scrolls). */
    Hold,
    Play,
}

/**
 * One stream's player, shared by every place that shows it, like the desktop's shared cover player:
 * one download, one decoder, and every place on the same frame. ExoPlayer draws into one surface:
 * the biggest place showing the stream gets it ([output]); the others copy that picture at each
 * new frame (LiveCoverView).
 */
class LiveStream(val url: String, val player: Player, place: LivePlace) {
    /** The biggest place it was made or asked for (which variant it plays). */
    var place = place
        internal set
    /** The places holding it (on screen or kept ~2 s after they left). */
    internal val holders = ArrayList<LiveVideo>()
    /** The view the player draws into now (the others copy it). */
    var output: LiveCoverView? = null
        internal set
}

/** One place's hold on a stream: it plays while any place holding it plays. */
class LiveVideo(val place: LivePlace, val stream: LiveStream) {
    val url: String get() = stream.url
    val player: Player get() = stream.player
    /** Moving in its place (not held while the grid scrolls, not covered, not kept after leaving). */
    var playing = false
        internal set
    /** Its view on screen, if any. */
    var view: LiveCoverView? = null
        internal set
}

/**
 * Live album covers for the whole app, created the first time a place that is switched on shows
 * an album (ClearPlayApp.liveCovers is lazy): with every place off, none of this exists.
 *
 * - Lookups copy the desktop: each artist name in order until one has a stream; found streams are
 *   kept on disk (cacheDir, cleared by Settings → Clear cache), "none" only in memory.
 * - Players: one per stream, shared by the places that show it (Media3 ExoPlayer, HLS, video
 *   renderer only: no audio track, no audio focus, never in the music's MediaSession). It runs
 *   while one of them plays and pauses otherwise; the last place to let go destroys it ~2 s later.
 *   Every place shows the same decoded frame, so they are in step without any correction.
 * - Nothing is requested on a metered network unless "Use mobile data" is on, nor in battery saver.
 */
@OptIn(UnstableApi::class)
class LiveCovers(
    private val context: Context,
    val service: String = serviceOf(context),
    /** GET [url] → (status, body), or null on a network error. Tests pass a fake. */
    fetch: (suspend (String) -> Pair<Int, String>?)? = null,
    /** Builds a place's player (tests count the calls). */
    playerFactory: ((LivePlace, String) -> Player)? = null,
    /** Watch the network and battery saver (off in tests). */
    watch: Boolean = true,
    /** Tests: whether the network is metered now. */
    private val isMetered: (() -> Boolean)? = null,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    /** Every request to the live-cover host goes through here (logged under [TAG]; counted). */
    val http: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .addInterceptor { chain ->
                val r = chain.request()
                requests++
                val response = chain.proceed(r)
                // The size it brings (Content-Length; -1 when the server doesn't say): data per album.
                Log.i(TAG, "request ${r.url.host}${r.url.encodedPath.take(80)} ${response.body?.contentLength() ?: -1} B")
                response
            }
            .build()
    }

    /** Requests made so far (lookups, playlists and segments). */
    @Volatile var requests = 0
        private set

    private val fetcher: suspend (String) -> Pair<Int, String>? = fetch ?: { url ->
        withContext(Dispatchers.IO) {
            runCatching { http.newCall(Request.Builder().url(url).build()).execute().use { it.code to (it.body?.string() ?: "") } }.getOrNull()
        }
    }
    private val factory: (LivePlace, String) -> Player = playerFactory ?: ::exoPlayer

    /** How many players exist now (all places). */
    @Volatile var players = 0
        private set

    // ------------------------------------------------------------------------------- lookups

    private val diskFile = File(context.cacheDir, "live-covers.json")
    private val json = Json { ignoreUnknownKeys = true }
    private val mapSerializer = MapSerializer(String.serializer(), String.serializer())

    /** Found streams by "<service>\n" + desktop disk key: this session's, and once [loaded] the saved ones. */
    private val found = java.util.concurrent.ConcurrentHashMap<String, String>()

    /** Goes up with every [clear]: what was read or asked before it is not stored after it. Under [diskFile]. */
    @Volatile private var generation = 0

    /** live-covers.json, read once, on the first use, off the main thread. */
    private val saved: Deferred<Unit> by lazy {
        val asked = generation
        scope.async(Dispatchers.IO) {
            val map = runCatching { json.decodeFromString(mapSerializer, synchronized(diskFile) { diskFile.readText() }) }.getOrDefault(emptyMap())
            synchronized(diskFile) { if (asked == generation) for ((k, v) in map) found.putIfAbsent(k, v) }
        }
    }

    /** Returns once the streams found in earlier sessions are [known]. */
    suspend fun loaded() = saved.await()

    /** This session's lookups, per service, artist and album (lower case): found or not. */
    private val lookups = HashMap<String, Deferred<String?>>()

    /** Per album (all its candidates): the answer, once known. */
    private val answers = HashMap<String, String?>()

    /**
     * The stream of [q] if it is already known, without asking anyone or touching the disk (it is
     * called while composing). Streams saved in earlier sessions are known once [loaded].
     */
    fun known(q: LiveCoverRules.Query): String? {
        saved // starts the read
        answers[q.key]?.let { return it }
        for (artist in q.artists) found[diskKeyOf(artist, q.album)]?.let { return it }
        return null
    }

    /** Asked already this session, with no stream: don't ask again. */
    fun knownMissing(q: LiveCoverRules.Query): Boolean = answers.containsKey(q.key) && answers[q.key] == null

    private fun diskKeyOf(artist: String, album: String) = service + "\n" + LiveCoverRules.diskKey(artist, album)

    /** The album's stream: each artist name in order, stopping at the first that has one. */
    suspend fun find(q: LiveCoverRules.Query): String? {
        loaded()
        if (answers.containsKey(q.key)) return answers[q.key]
        val asked = generation
        for (artist in q.artists) {
            val url = lookup(artist, q.album)
            if (url != null) {
                if (asked == generation) answers[q.key] = url
                return url
            }
        }
        if (asked == generation) answers[q.key] = null
        return null
    }

    private suspend fun lookup(artist: String, album: String): String? {
        found[diskKeyOf(artist, album)]?.let { return it }
        val key = listOf(service, artist.lowercase(), album.lowercase()).joinToString("\n")
        val asked = generation
        val pending = lookups.getOrPut(key) {
            scope.async(Dispatchers.IO) {
                val answer = try {
                    fetcher(LiveCoverRules.searchUrl(service, artist, album))
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    null
                }
                val url = answer?.takeIf { it.first in 200..299 }?.let { LiveCoverRules.streamOf(it.second) }
                if (url != null) {
                    save(diskKeyOf(artist, album), url, asked)
                }
                url
            }
        }
        return pending.await()
    }

    /** On the lookup's IO thread. */
    private fun save(key: String, url: String, asked: Int) = synchronized(diskFile) {
        if (asked != generation) return@synchronized // cleared meanwhile
        found[key] = url
        runCatching { diskFile.writeText(json.encodeToString(mapSerializer, HashMap(found))) }
        Unit
    }

    /** Bumped by [clear]: every place showing a live cover looks its album up again. */
    private val _cleared = MutableStateFlow(0)
    val cleared: StateFlow<Int> = _cleared

    /** Settings → Clear cache: found streams, this session's answers and the cached video. */
    fun clear() {
        val now = synchronized(diskFile) { found.clear(); ++generation }
        lookups.clear()
        answers.clear()
        _cleared.value++
        val open = mediaCacheOrNull
        scope.launch(Dispatchers.IO) {
            synchronized(diskFile) { if (now == generation && found.isEmpty()) runCatching { diskFile.delete() } }
            runCatching {
                if (open != null) open.keys.toList().forEach(open::removeResource)
                // Not opened since the app started: delete the cached video on disk without opening it.
                else synchronized(CACHE_LOCK) {
                    if (mediaCacheOrNull == null) SimpleCache.delete(File(context.cacheDir, "live-cover-media"), StandaloneDatabaseProvider(context))
                }
            }
        }
    }

    // ------------------------------------------------------------------------------- conditions

    /** A place's player kept ~2 s after it left, so back-and-forth doesn't restart the clip. */
    private class Parked(val video: LiveVideo, val job: Job)
    private val parked = HashMap<Pair<LivePlace, String>, Parked>()


    private val _allowed = MutableStateFlow(true)

    /** Not metered (or mobile data allowed), not in battery saver. The screens add the rest. */
    val allowed: StateFlow<Boolean> = _allowed

    @Volatile var mobileData = false
        set(value) { field = value; recheck() }

    private val cm = context.getSystemService(ConnectivityManager::class.java)
    private var netCallback: ConnectivityManager.NetworkCallback? = null
    private var powerReceiver: BroadcastReceiver? = null
    private val power = context.getSystemService(PowerManager::class.java)

    /** A metered network (mobile data, a Wi-Fi the system marks metered), or none. */
    fun metered(): Boolean {
        isMetered?.let { return it() }
        val caps = cm?.getNetworkCapabilities(cm.activeNetwork) ?: return true
        return !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    }

    fun recheck() {
        _allowed.value = (mobileData || !metered()) && power?.isPowerSaveMode != true
        if (!_allowed.value) releaseParked()
    }

    init {
        recheck()
        if (watch) {
            runCatching {
                val cb = object : ConnectivityManager.NetworkCallback() {
                    override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) { scope.launch { recheck() } }
                    override fun onLost(network: Network) { scope.launch { recheck() } }
                }
                cm?.registerDefaultNetworkCallback(cb)
                netCallback = cb
            }
            val r = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { recheck() } }
            androidx.core.content.ContextCompat.registerReceiver(
                context, r, IntentFilter(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED),
                androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED,
            )
            powerReceiver = r
        }
    }

    // ------------------------------------------------------------------------------- players

    /** Every stream with a player, by URL (main thread). */
    private val streams = HashMap<String, LiveStream>()

    /** [place]'s hold on [url]: the one it left a moment ago, or a new one (on the stream's player, made if needed). */
    fun acquire(place: LivePlace, url: String): LiveVideo {
        parked.remove(place to url)?.let { it.job.cancel(); return it.video }
        val s = streams[url] ?: run {
            players++
            Log.i(TAG, "player + ${place.name} (now $players)")
            LiveStream(url, factory(place, url), place).also { streams[url] = it }
        }
        if (big(place) && !big(s.place)) {
            // The album page or full player joins a stream a small place started: up to their size.
            s.place = place
            (s.player as? ExoPlayer)?.let { p -> p.trackSelectionParameters = p.trackSelectionParameters.buildUpon().setForceLowestBitrate(false).setMaxVideoSize(1080, 1080).build() }
        }
        return LiveVideo(place, s).also {
            s.holders += it
            Log.i(TAG, "show + ${place.name} (${s.holders.size} on this player)")
        }
    }

    private fun big(place: LivePlace) = place == LivePlace.AlbumPage || place == LivePlace.FullPlayer

    /** [v]'s place plays (true) or holds its frame (false); the stream runs while any of its places plays. */
    fun setPlaying(v: LiveVideo, playing: Boolean) {
        v.playing = playing
        refresh(v.stream)
    }

    private fun refresh(s: LiveStream) {
        if (s.holders.any { it.playing }) s.player.play() else s.player.pause()
        route(s)
    }

    /** [view] shows [v] now. */
    fun attach(v: LiveVideo, view: LiveCoverView) {
        if (view.video === v && v.view === view) return
        detach(view)
        v.view?.let { detach(it) }
        view.video = v
        v.view = view
        view.onSizeChange = { route(v.stream) }
        if (v.stream.holders.contains(v)) route(v.stream)
    }

    /** [view] left the screen. */
    fun detach(view: LiveCoverView) {
        val v = view.video ?: return
        view.video = null
        view.onSizeChange = null
        if (v.view === view) v.view = null
        val s = v.stream
        if (s.output === view) { view.stopDrawing(s.player); s.output = null }
        if (s.holders.isNotEmpty()) route(s)
    }

    /**
     * Which view the player draws into: the biggest view of a playing place (else the biggest
     * view); every other view of the stream shows that picture too.
     */
    private fun route(s: LiveStream) {
        val views = s.holders.mapNotNull { h -> h.view?.let { h to it } }
        val best = (views.filter { it.first.playing }.ifEmpty { views }).maxByOrNull { it.second.area }?.second
        if (best !== s.output) {
            s.output?.stopDrawing(s.player)
            s.output = best
            best?.startDrawing(s.player)
        }
        best?.followers = views.map { it.second }.filter { it !== best }
    }

    /** Released now ([park] false), or kept paused for [PARK_MS] first. */
    fun release(v: LiveVideo, park: Boolean) {
        setPlaying(v, false)
        if (!park || !_allowed.value) {
            destroy(v)
            return
        }
        val key = v.place to v.url
        parked.remove(key)?.let { it.job.cancel(); if (it.video !== v) destroy(it.video) }
        parked[key] = Parked(v, scope.launch { delay(PARK_MS); parked.remove(key); destroy(v) })
    }

    /** A place was switched off: its kept player goes now. */
    fun settingsChanged(on: (LivePlace) -> Boolean) {
        val gone = parked.filterKeys { !on(it.first) }
        gone.forEach { (k, p) -> parked.remove(k); p.job.cancel(); destroy(p.video) }
    }

    /** Every place is off: players, listeners, the network callback and the video cache go. */
    fun close() {
        releaseParked()
        netCallback?.let { runCatching { cm?.unregisterNetworkCallback(it) } }
        powerReceiver?.let { runCatching { context.unregisterReceiver(it) } }
        netCallback = null
        powerReceiver = null
        // The video cache closes its files off the main thread; a new engine waits for it (CACHE_LOCK).
        mediaCacheOrNull?.let { cache -> Thread({ synchronized(CACHE_LOCK) { runCatching { cache.release() } } }, "RimelightLiveCache").start() }
        mediaCacheOrNull = null
        scope.coroutineContext[Job]?.cancel()
    }

    /** The app went to the background or the screen went off: nothing kept. */
    fun releaseParked() {
        val all = parked.values.toList()
        parked.clear()
        all.forEach { it.job.cancel(); destroy(it.video) }
    }

    private fun destroy(v: LiveVideo) {
        val s = v.stream
        v.view?.let { detach(it) }
        if (!s.holders.remove(v)) return
        Log.i(TAG, "show - ${v.place.name} (${s.holders.size} on this player)")
        if (s.holders.isNotEmpty()) {
            refresh(s)
            return
        }
        streams.remove(s.url)
        s.output?.stopDrawing(s.player)
        s.output = null
        OnTime.hurry()
        runCatching { s.player.clearVideoSurface() }
        s.player.release()
        players--
        Log.i(TAG, "player - ${s.place.name} (now $players)")
    }

    // ------------------------------------------------------------------------------- ExoPlayer

    @Volatile private var mediaCacheOrNull: SimpleCache? = null

    /** The clip's playlists and segments, kept so a loop doesn't download it again (64 MB, LRU). */
    private val mediaCache: SimpleCache by lazy {
        synchronized(CACHE_LOCK) {
            SimpleCache(File(context.cacheDir, "live-cover-media"), LeastRecentlyUsedCacheEvictor(64L * 1024 * 1024), StandaloneDatabaseProvider(context))
                .also { mediaCacheOrNull = it }
        }
    }

    @OptIn(androidx.media3.common.util.ExperimentalApi::class) // setEarlySchedulingThresholdUs
    private fun exoPlayer(place: LivePlace, url: String): Player {
        val selector = DefaultTrackSelector(context).apply {
            parameters = buildUponParameters().apply {
                setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true)
                setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                when (place) {
                    // Small places: the lowest variant (never the highest in the grid).
                    LivePlace.AlbumsGrid, LivePlace.NowPlayingBar -> setForceLowestBitrate(true)
                    // The album page's 232 dp and the full player: up to about their size on screen.
                    LivePlace.AlbumPage, LivePlace.FullPlayer -> setMaxVideoSize(1080, 1080)
                }
            }.build()
        }
        // The video renderer only: no audio renderer, so no AudioTrack and no audio focus at all.
        val renderers = RenderersFactory { handler, video, _, _, _ ->
            arrayOf(
                MediaCodecVideoRenderer.Builder(context)
                    .setEventHandler(handler).setEventListener(video)
                    .setEnableDecoderFallback(true)
                    .setAllowedJoiningTimeMs(0)
                    .setCodecAdapterFactory(OnTime.factory(MediaCodecAdapter.Factory.getDefault(context)))
                    .setEarlySchedulingThresholdUs(OnTime.EARLY_US)
                    .build(),
            )
        }
        val upstream = OkHttpDataSource.Factory(http)
        val source = HlsMediaSource.Factory(CacheDataSource.Factory().setCache(mediaCache).setUpstreamDataSourceFactory(upstream))
        val p = ExoPlayer.Builder(context, renderers)
            .setTrackSelector(selector)
            .setLoadControl(DefaultLoadControl.Builder().setBufferDurationsMs(2_000, 6_000, 500, 500).build())
            .setMediaSourceFactory(source)
            .setHandleAudioBecomingNoisy(false)
            .setWakeMode(C.WAKE_MODE_NONE)
            .setUsePlatformDiagnostics(false)
            .build()
        p.volume = 0f
        p.repeatMode = Player.REPEAT_MODE_ONE
        p.setMediaItem(MediaItem.Builder().setUri(url).setMimeType(MimeTypes.APPLICATION_M3U8).build())
        p.prepare()
        return p
    }

    companion object {
        const val TAG = "RimelightLive"

        /** One video cache folder: a closing engine's cache is released before a new one opens it. */
        private val CACHE_LOCK = Any()

        /** Clear cache without the engine (no place on): the found streams and the cached video. Deletes files: not on the main thread. */
        fun clearDisk(context: Context) {
            runCatching { File(context.cacheDir, "live-covers.json").delete() }
            runCatching { File(context.cacheDir, "live-cover-media").deleteRecursively() }
        }
        const val PARK_MS = 2_000L

        /** -PcpLiveCoverUrl (local test builds: the rig's fake service), else the desktop's service. */
        fun serviceOf(context: Context): String = runCatching {
            val ai = context.packageManager.getApplicationInfo(context.packageName, android.content.pm.PackageManager.GET_META_DATA)
            ai.metaData?.getString("com.tonihk00.clearplay.LIVE_COVER_SERVICE")?.takeIf { it.startsWith("http") }
        }.getOrNull() ?: LiveCoverRules.DEFAULT_SERVICE
    }
}
