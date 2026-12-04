package com.tonihk00.clearplay.live

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackParameters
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

/** One place's video: a muted, looping, video-only player on a stream. */
class LiveVideo(val place: LivePlace, val url: String, val player: Player) {
    /** In step since it last started playing in its place (main thread). */
    var steady = false

    /** The last frame sent to the screen: its time in the clip (µs) and when it was shown (System.nanoTime). */
    @Volatile private var frameUs = -1L
    @Volatile private var frameAtNs = 0L

    fun frameShown(presentationTimeUs: Long, releaseTimeNs: Long) {
        frameUs = presentationTimeUs
        frameAtNs = releaseTimeNs
    }

    /**
     * Where the picture on screen is in the clip now: the last frame shown plus the time since. A
     * bigger variant can be shown later than the player's position says (slower decoding), so places
     * are kept in step on what they show, not on the position.
     */
    fun shownPosition(durationMs: Long, nowNs: Long = System.nanoTime()): Long {
        val us = frameUs
        if (us < 0 || durationMs <= 0) return player.currentPosition
        val since = ((nowNs - frameAtNs) / 1_000_000).coerceIn(0, 1_000)
        return Math.floorMod(us / 1_000 + since, durationMs)
    }
}

/**
 * Live album covers for the whole app, created the first time a place that is switched on shows
 * an album (ClearPlayApp.liveCovers is lazy): with every place off, none of this exists.
 *
 * - Lookups copy the desktop: each artist name in order until one has a stream; found streams are
 *   kept on disk (cacheDir, cleared by Settings → Clear cache), "none" only in memory.
 * - Players: one per place (Media3 ExoPlayer, HLS, video renderer only: no audio track, no audio
 *   focus, never in the music's MediaSession). Places showing the same stream keep in step with a
 *   clock per stream: each plays at (now − start) mod duration and corrects drift over 100 ms.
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
                Log.i(TAG, "request ${r.url.host}${r.url.encodedPath.take(80)}")
                chain.proceed(r)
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

    /** Found streams by "<service>\n" + desktop disk key. Read once, lazily. */
    private val found: MutableMap<String, String> by lazy {
        java.util.concurrent.ConcurrentHashMap(runCatching { json.decodeFromString(mapSerializer, diskFile.readText()) }.getOrDefault(emptyMap()))
    }

    /** This session's lookups, per service, artist and album (lower case): found or not. */
    private val lookups = HashMap<String, Deferred<String?>>()

    /** Per album (all its candidates): the answer, once known. */
    private val answers = HashMap<String, String?>()

    /** The stream of [q] if it is already known (disk or this session), without asking anyone. */
    fun known(q: LiveCoverRules.Query): String? {
        answers[q.key]?.let { return it }
        for (artist in q.artists) found[diskKeyOf(artist, q.album)]?.let { return it }
        return null
    }

    /** Asked already this session, with no stream: don't ask again. */
    fun knownMissing(q: LiveCoverRules.Query): Boolean = answers.containsKey(q.key) && answers[q.key] == null

    private fun diskKeyOf(artist: String, album: String) = service + "\n" + LiveCoverRules.diskKey(artist, album)

    /** The album's stream: each artist name in order, stopping at the first that has one. */
    suspend fun find(q: LiveCoverRules.Query): String? {
        if (answers.containsKey(q.key)) return answers[q.key]
        for (artist in q.artists) {
            val url = lookup(artist, q.album)
            if (url != null) {
                answers[q.key] = url
                return url
            }
        }
        answers[q.key] = null
        return null
    }

    private suspend fun lookup(artist: String, album: String): String? {
        found[diskKeyOf(artist, album)]?.let { return it }
        val key = listOf(service, artist.lowercase(), album.lowercase()).joinToString("\n")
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
                    found[diskKeyOf(artist, album)] = url
                    saveFound()
                }
                url
            }
        }
        return pending.await()
    }

    /** On the lookup's IO thread. */
    private fun saveFound() = synchronized(diskFile) {
        runCatching { diskFile.writeText(json.encodeToString(mapSerializer, HashMap(found))) }
        Unit
    }

    /** Settings → Clear cache: found streams, this session's answers and the cached video. */
    fun clear() {
        found.clear()
        lookups.clear()
        answers.clear()
        runCatching { diskFile.delete() }
        mediaCacheOrNull?.let { c -> scope.launch(Dispatchers.IO) { runCatching { c.keys.toList().forEach(c::removeResource) } } }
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

    /** A player for [place] on [url]: the one it left a moment ago, or a new one. */
    fun acquire(place: LivePlace, url: String): LiveVideo {
        parked.remove(place to url)?.let { it.job.cancel(); return it.video }
        players++
        Log.i(TAG, "player + ${place.name} (now $players)")
        return LiveVideo(place, url, factory(place, url)).also { v ->
            (v.player as? ExoPlayer)?.setVideoFrameMetadataListener { presentationTimeUs, releaseTimeNs, _, _ -> v.frameShown(presentationTimeUs, releaseTimeNs) }
            byUrl.getOrPut(url) { mutableListOf() }.add(v)
        }
    }

    /** Every live video by stream, oldest first (main thread). */
    private val byUrl = HashMap<String, MutableList<LiveVideo>>()

    /**
     * The frame on screen in the place [v] should follow, or null when [v] leads its stream. A place
     * joining a stream that another place already plays in step follows that place: both stall at the
     * same points of the clip (segment and loop boundaries), so following each other keeps them on the
     * same frame where following the wall clock would show each stall as a short step apart. The place
     * that leads keeps its normal speed and follows the stream's clock only by seeking when far off.
     */
    fun leaderPosition(v: LiveVideo, durationMs: Long): Long? =
        byUrl[v.url]?.firstOrNull { it !== v && it.steady && it.player.isPlaying && it.player.playbackState == Player.STATE_READY }
            ?.shownPosition(durationMs)

    /** Released now ([park] false), or kept paused for [PARK_MS] first. */
    fun release(v: LiveVideo, park: Boolean) {
        v.player.pause()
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
        mediaCacheOrNull?.let { runCatching { it.release() } }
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
        byUrl[v.url]?.let { it.remove(v); if (it.isEmpty()) byUrl.remove(v.url) }
        runCatching { v.player.clearVideoSurface() }
        v.player.release()
        players--
        Log.i(TAG, "player - ${v.place.name} (now $players)")
    }

    /** Start of each stream's shared clock (elapsedRealtime): every place plays (now − start) mod duration. */
    private val clocks = HashMap<String, Long>()

    fun clockStart(url: String, now: Long = SystemClock.elapsedRealtime()): Long = clocks.getOrPut(url) { now }

    /** Where a player of [url] should be now, for a clip of [durationMs]. */
    fun expectedPosition(url: String, durationMs: Long, now: Long = SystemClock.elapsedRealtime()): Long =
        if (durationMs <= 0) 0 else Math.floorMod(now - clockStart(url, now), durationMs)

    // ------------------------------------------------------------------------------- ExoPlayer

    private var mediaCacheOrNull: SimpleCache? = null

    /** The clip's playlists and segments, kept so a loop doesn't download it again (64 MB, LRU). */
    private val mediaCache: SimpleCache by lazy {
        SimpleCache(File(context.cacheDir, "live-cover-media"), LeastRecentlyUsedCacheEvictor(64L * 1024 * 1024), StandaloneDatabaseProvider(context))
            .also { mediaCacheOrNull = it }
    }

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

        /** Clear cache without the engine (no place on): the found streams and the cached video. */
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

        /**
         * Keep a player in step: [position] (what it shows) to [expected]; seek when far off, else a
         * slightly faster or slower speed. [byClock]: [expected] is the stream's clock (the leading
         * place), which is only followed by seeking. [starting]: the first steer after this place started moving, which seeks as
         * soon as it is more than a frame off (else it would be visibly out of step while it catches up).
         */
        fun steer(player: Player, position: Long, expected: Long, durationMs: Long, starting: Boolean = false, byClock: Boolean = false) {
            if (durationMs <= 0 || !player.isPlaying) return
            val drift = drift(position, expected, durationMs)
            val far = if (starting) seekOnStart(drift) else speedFor(drift) == null
            if (byClock && !far) {
                // The leading place: normal speed (its followers copy its stalls; a speed change would not be copied).
                if (player.playbackParameters.speed != 1f) player.playbackParameters = PlaybackParameters(1f)
                return
            }
            // A seek moves the player by the gap measured on screen (+60 ms for the seek itself).
            val speed = if (far) run { player.seekTo(Math.floorMod(player.currentPosition - drift + 60, durationMs)); 1f } else speedFor(drift) ?: 1f
            if (player.playbackParameters.speed != speed) player.playbackParameters = PlaybackParameters(speed)
        }

        /** How far [position] is ahead of [expected] on a loop of [durationMs] (negative: behind). */
        fun drift(position: Long, expected: Long, durationMs: Long): Long {
            var d = position - expected
            if (d > durationMs / 2) d -= durationMs
            if (d < -durationMs / 2) d += durationMs
            return d
        }

        /**
         * The speed that pulls [drift] back to the shared clock within ~0.4 s (a loop wrap or a late
         * frame can't add up between two places), or null when it is too far off: seek instead.
         */
        fun speedFor(drift: Long): Float? = when {
            kotlin.math.abs(drift) > 400 -> null
            kotlin.math.abs(drift) > 12 -> (1f - drift / 400f).coerceIn(0.7f, 1.3f)
            else -> 1f
        }

        /** A place that starts moving more than one frame (30 fps) off its clock seeks instead of catching up. */
        fun seekOnStart(drift: Long): Boolean = kotlin.math.abs(drift) > FRAME_MS

        const val FRAME_MS = 34L

        /** How often a playing place is steered to the shared clock. */
        const val STEER_MS = 150L
    }
}
