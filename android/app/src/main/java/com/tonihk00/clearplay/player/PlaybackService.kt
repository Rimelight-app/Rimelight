package com.tonihk00.clearplay.player

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Handler
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.audio.AudioRendererEventListener
import androidx.media3.exoplayer.audio.MediaCodecAudioRenderer
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.AudioTrackAudioOutputProvider
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.MainActivity
import com.tonihk00.clearplay.data.Downloads
import com.tonihk00.clearplay.R
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.guava.future
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient

/**
 * Playback runs here so it survives the UI: notification, lock screen, Bluetooth and
 * (later) Android Auto all talk to this MediaLibrarySession.
 */
@UnstableApi
class PlaybackService : MediaLibraryService() {
    private var session: MediaLibrarySession? = null
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var scrobbler: Scrobbler
    private var watcher: QueueWatcher? = null
    private var bitPerfect: BitPerfectOutputProvider? = null
    @Volatile private var nextBits: Int? = null
    /** Android Auto's browse tree. */
    private lateinit var auto: AutoBrowser
    /** What a play request from the car (or another app) means. */
    private lateinit var autoPlay: AutoPlay

    /** Screen on while playing: the widget's progress line gets the position once; screen off stops [widgetTick]. */
    private var screenOn: android.content.BroadcastReceiver? = null

    /**
     * The Large widget's progress line, redrawn every [WIDGET_TICK_MS] (1.6.6 §1.5 a) only while
     * playing with the screen on; a tick with no widget that shows the time does nothing. Its time counts by
     * itself (a Chronometer), so the redraw is for the line only.
     */
    private var widgetTick: kotlinx.coroutines.Job? = null

    private fun widgetTicking(player: Player) {
        val interactive = getSystemService(android.os.PowerManager::class.java)?.isInteractive != false
        val on = player.isPlaying && interactive
        if (on == (widgetTick?.isActive == true)) return
        widgetTick?.cancel()
        widgetTick = if (on) scope.launch {
            while (true) {
                kotlinx.coroutines.delay(WIDGET_TICK_MS)
                if (com.tonihk00.clearplay.widget.WidgetRepo.timeShown(this@PlaybackService)) widgetChanged(player, "tick")
            }
        } else null
    }

    /** The widget's snapshot, read here (main thread), then written and drawn in order (WidgetRepo.post). */
    private fun widgetChanged(p: Player, why: String = "change") {
        val app = ClearPlayApp.instance
        com.tonihk00.clearplay.widget.WidgetRepo.post(
            app, com.tonihk00.clearplay.widget.WidgetRules.snapshot(p, QueueStore.keyOf(app.client), System.currentTimeMillis()), why = why,
        )
    }

    override fun onCreate() {
        super.onCreate()
        val http = OkHttpClient.Builder().build()
        // Downloaded songs are read from the offline cache or streamed, as Settings → Playback →
        // Playback source says (decided per song when it starts); everything else streams.
        val app = ClearPlayApp.instance
        val network = DefaultDataSource.Factory(this, OkHttpDataSource.Factory(http))
        val dataSource = SourceRouter(
            local = app.downloads.playbackFactory(network),
            network = network,
            useDownload = { key -> app.playsFromDownload(key.removePrefix("song:")) },
            downloadedLength = app.downloads::downloadedLength,
            mayFallBack = { app.settings.state.value.playbackSource != com.tonihk00.clearplay.data.PlaybackSource.Server },
        )
        // Float output keeps 24-bit songs at full resolution (the default cuts them to 16 bits), and
        // BitPerfectOutputProvider sends a USB DAC the exact samples when Settings → Playback asks for it.
        val output = BitPerfectOutputProvider(
            this,
            AudioTrackAudioOutputProvider.Builder(this).build(),
            enabled = { app.settings.state.value.bitPerfect },
            sourceBits = { nextBits },
        )
        bitPerfect = output
        val played = PlayedPosition()
        val renderers = object : DefaultRenderersFactory(this) {
            // Float decoding only for songs above 16 bits (see HiResAudioRenderer).
            override fun buildAudioRenderers(
                context: Context, extensionRendererMode: Int, mediaCodecSelector: MediaCodecSelector, enableDecoderFallback: Boolean,
                audioSink: AudioSink, eventHandler: Handler, eventListener: AudioRendererEventListener, out: ArrayList<Renderer>,
            ) {
                val built = ArrayList<Renderer>()
                super.buildAudioRenderers(context, extensionRendererMode, mediaCodecSelector, enableDecoderFallback, audioSink, eventHandler, eventListener, built)
                built.mapTo(out) {
                    if (it.javaClass == MediaCodecAudioRenderer::class.java) {
                        HiResAudioRenderer(context, codecAdapterFactory, mediaCodecSelector, enableDecoderFallback, eventHandler, eventListener, audioSink, played::looked)
                    } else it
                }
            }

            override fun buildAudioSink(context: Context, enableFloatOutput: Boolean, enableAudioOutputPlaybackParams: Boolean): AudioSink =
                DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(true)
                    .setAudioOutputProvider(PcmTapProvider.wrap(context, output))
                    .build()
        }
        val player = ExoPlayer.Builder(this, renderers)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSource))
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
                /* handleAudioFocus = */ true,
            )
            .setHandleAudioBecomingNoisy(true) // pause when headphones / Bluetooth drop
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()

        val autoSource = sourceForTests ?: AppAutoSource(app)
        auto = AutoBrowser(this, scope, autoSource)
        scrobbler = Scrobbler(player, scope, client = { ClearPlayApp.instance.client })
        player.addListener(scrobbler)
        // Saved queue (playback resumption), "Continue on other devices", the Resume shortcut and
        // shuffle library's refill all follow this player, so they work without the UI.
        app.queueFiller.attach(player)
        app.similarFiller.attach(player)
        watcher = QueueWatcher(
            player, scope, app.queueStore,
            serverKey = { QueueStore.keyOf(app.client) },
            endless = { app.queueFiller.endless.value },
            autoEdit = { app.queueFiller.adding || app.similarFiller.adding },
            similarFor = { app.similarFiller.lastSeed },
            handoff = { app.handoff },
            onSongChange = { app.shortcuts.songChanged(it); auto.songChanged(it) },
        ).also(player::addListener)
        app.serviceQueue = watcher
        // The home-screen widget: a song change or a play/pause, nothing else (widget/WidgetState.kt).
        player.addListener(com.tonihk00.clearplay.widget.WidgetUpdater(player) { widgetChanged(it) })
        screenOn = object : android.content.BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                com.tonihk00.clearplay.widget.WidgetTrace.log(if (intent.action == Intent.ACTION_SCREEN_ON) "screen-on" else "screen-off", "playing" to player.isPlaying)
                if (intent.action == Intent.ACTION_SCREEN_ON && player.isPlaying) widgetChanged(player, "screen-on")
                widgetTicking(player)
            }
        }.also {
            val filter = android.content.IntentFilter(Intent.ACTION_SCREEN_ON).apply { addAction(Intent.ACTION_SCREEN_OFF) }
            androidx.core.content.ContextCompat.registerReceiver(this, it, filter, androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED)
        }
        player.addListener(object : Player.Listener {
            override fun onIsPlayingChanged(isPlaying: Boolean) = widgetTicking(player)
        })
        // Android Auto's queue title (album, playlist, Shuffle library, …).
        QueueTitleKeeper(player, scope, app.queueFiller.endless)
        scope.launch { QueueTitle.renames.drop(1).collect { watcher?.renamed() } }
        app.servicePlayer = player
        val main = Handler(mainLooper)
        autoPlay = AutoPlay(
            autoSource, auto,
            setEndless = app.queueFiller::setEndless,
            setShuffle = { player.shuffleModeEnabled = it },
            resume = { Resumption.restore(this, player, forPlayback = true) },
            afterSet = { main.post(it) },
            similarOn = { autoSource.similarOn() },
        )
        // Songs that can't be played: retry once, then skip with a message; pause when the server
        // can't be reached; stop after 3 in a row or on the last song (PlaybackErrors).
        var lastAnswer = com.tonihk00.clearplay.data.ConnectionMonitor.Answer.Ok
        player.addListener(
            PlaybackErrors(
                player, scope,
                isLocalItem = { item -> item.toSong().isLocal || app.playsFromDownload(item.mediaId) },
                serverAnswers = {
                    val c = app.client
                    lastAnswer = if (c == null) com.tonihk00.clearplay.data.ConnectionMonitor.Answer.None else app.connection.ask(c)
                    lastAnswer == com.tonihk00.clearplay.data.ConnectionMonitor.Answer.Ok
                },
                loginRefused = { lastAnswer == com.tonihk00.clearplay.data.ConnectionMonitor.Answer.Refused },
                songGone = { id ->
                    val c = app.client
                    c != null && try {
                        c.song(id); false
                    } catch (e: com.tonihk00.clearplay.data.api.SubsonicException) {
                        e.code == 70
                    } catch (e: Exception) {
                        false
                    }
                },
                markUnreachable = { app.connection.recheck() },
                message = { app.playbackMessages.tryEmit(it); tellCars(it) },
            ),
        )
        player.addListener(object : Player.Listener {
            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) { noteBits(player) }
            override fun onTimelineChanged(timeline: androidx.media3.common.Timeline, reason: Int) { noteBits(player) }
            override fun onIsPlayingChanged(isPlaying: Boolean) {
                // Playing again after the queue ended: Media3's usual grace after a pause.
                if (isPlaying) setForegroundServiceTimeoutMs(DEFAULT_FOREGROUND_SERVICE_TIMEOUT_MS)
            }
            override fun onPlaybackStateChanged(state: Int) {
                if (state == Player.STATE_ENDED) playbackEnded(player)
            }
        })
        // Turning bit-perfect on or off, or plugging a USB DAC in, takes effect at once: re-seeking
        // makes the player open a new output for the playing song. (Media3 skips a seek to the exact
        // current millisecond, so it moves 1 ms.)
        fun reopenOutput() {
            if (player.mediaItemCount == 0 || player.playbackState == Player.STATE_IDLE) return
            val pos = player.currentPosition
            player.seekTo(if (pos > 0) pos - 1 else 1)
        }
        scope.launch { AudioPath.state.collect { logAudioPathForCar("audio output changed") } }
        output.onUsbChanged = { scope.launch { if (app.settings.state.value.bitPerfect) reopenOutput() } }
        scope.launch {
            app.settings.state.map { it.bitPerfect }.distinctUntilChanged().drop(1).collect { reopenOutput() }
        }

        val open = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        // ClearPlay logo in the status bar instead of Media3's generic note icon.
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this).build().also { it.setSmallIcon(R.drawable.ic_stat_clearplay) },
        )
        // The system's media card gets the playing song's cover in full (ActiveArt), and the
        // app the position of this moment (PlayedPosition); all else is the player's own.
        val shown = ActiveArtPlayer(player, played)
        val covers = CoverBitmapLoader(this, scope, onSharp = shown::show)
        scope.launch {
            app.session.map { app.client?.server?.baseUrl }.distinctUntilChanged().drop(1).collect {
                shown.show(null, null)
                ActiveArt.clear(this@PlaybackService)
            }
        }
        scope.launch { app.connection.online.collect { if (it) covers.retrySmall() } }
        session = MediaLibrarySession.Builder(this, shown, LibraryCallback())
            .setBitmapLoader(covers)
            .setSessionActivity(open)
            // Signed out, the car's lists answer ERROR_SESSION_AUTHENTICATION_EXPIRED; FATAL turns that
            // into the platform session's STATE_ERROR with the message, which Android Auto shows.
            .setLibraryErrorReplicationMode(MediaLibrarySession.LIBRARY_ERROR_REPLICATION_MODE_FATAL)
            .build()
        auto.session = session
        com.tonihk00.clearplay.widget.WidgetTrace.log("service-create")
        // The widget, once, as the service starts (what is saved; nothing from the network).
        com.tonihk00.clearplay.widget.WidgetRepo.request(app, why = "service-start")
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

    override fun onTaskRemoved(rootIntent: Intent?) {
        val player = session?.player
        if (player == null || !player.playWhenReady || player.mediaItemCount == 0) {
            // The service stops: keep the queue now (onDestroy may not come before the process goes).
            watcher?.saveBlocking()
            ClearPlayApp.instance.handoff.saveNow(QueueHandoff.SaveEvent.quit)
            stopSelf()
        }
    }

    /** Bit depth of the playing song and the next one (a 16-bit-only DAC may only take 16-bit songs). */
    private fun noteBits(player: Player) {
        val next = player.nextMediaItemIndex.takeIf { it != C.INDEX_UNSET }?.let(player::getMediaItemAt)
        val bits = listOfNotNull(player.currentMediaItem, next).map { it.toSong().bitDepth ?: 24 }
        nextBits = bits.maxOrNull()
    }

    /**
     * The queue played to its end (repeat off): stop on the last song, paused at its start, the
     * queue kept (like the desktop), so Resume, the notification and media buttons play it from
     * the beginning, also after the app was killed (the saved position is 0, not the song's end).
     * Being a pause, it is saved, also to the server with Continue on other devices on.
     * Playback is over, so the service leaves the foreground now instead of after Media3's
     * 10-minute grace (Android 17's background-audio rules). Playing again (a user action:
     * notification, media button, the app) brings it back.
     */
    private fun playbackEnded(player: Player) {
        stopOnLastSong(player)
        setForegroundServiceTimeoutMs(0)
    }

    override fun onDestroy() {
        val app = ClearPlayApp.instance
        com.tonihk00.clearplay.widget.WidgetTrace.log("service-destroy")
        (session?.player as? ActiveArtPlayer)?.raw?.let { p ->
            // Last chance to keep the queue: written synchronously, and sent to the server if
            // "Continue on other devices" is on.
            watcher?.saveBlocking()
            // The widget: nothing plays once the service is gone.
            if (p.currentMediaItem != null) runCatching {
                com.tonihk00.clearplay.widget.WidgetRepo.post(
                    app,
                    com.tonihk00.clearplay.widget.WidgetRules.snapshot(p, QueueStore.keyOf(app.client), System.currentTimeMillis()).copy(playing = false),
                    sync = true, why = "service-destroy",
                )
            }
            app.handoff.saveNow(QueueHandoff.SaveEvent.quit)
            app.queueFiller.detach(p)
            app.similarFiller.detach(p)
        }
        app.servicePlayer = null
        app.serviceQueue = null
        screenOn?.let { runCatching { unregisterReceiver(it) } }
        widgetTick?.cancel()
        com.tonihk00.clearplay.widget.WidgetRepo.request(app, why = "service-gone")
        AutoAccess.clear()
        bitPerfect?.clear()
        scrobbler.release()
        scope.cancel()
        session?.run {
            player.release()
            release()
        }
        session = null
        ActiveArt.clear(this)
        super.onDestroy()
    }

    /**
     * Playback messages ("Couldn't play …") reach the app's toast; Android Auto / Automotive hear
     * them as a session error. Legacy controllers all read the one platform session, so it is sent
     * there once.
     */
    private fun tellCars(message: String) {
        if (AutoAccess.carControllers().isEmpty()) return
        scope.launch {
            // While the player itself is in error, the platform session shows the player's message
            // ("Source error") and not this one: wait until it has moved on (retry or next song).
            kotlinx.coroutines.withTimeoutOrNull(5_000) {
                while (session?.player?.playerError != null) kotlinx.coroutines.delay(50)
            }
            val s = session ?: return@launch
            var legacySent = false
            for (c in AutoAccess.carControllers()) {
                val legacy = c.controllerVersion == MediaSession.ControllerInfo.LEGACY_CONTROLLER_VERSION
                if (legacy && legacySent) continue
                legacySent = legacySent || legacy
                s.sendError(c, androidx.media3.session.SessionError(androidx.media3.session.SessionError.ERROR_UNKNOWN, message))
            }
        }
    }

    /** Debug builds: what the bit-perfect output sees while a car is connected (no change in behaviour). */
    private fun logAudioPathForCar(why: String) {
        if (!debuggable || !AutoAccess.anyCarConnected()) return
        val app = ClearPlayApp.instance
        android.util.Log.d(
            AutoAccess.TAG,
            "$why: bit-perfect setting ${app.settings.state.value.bitPerfect}, USB DAC ${app.usbDacConnected()}, output ${AudioPath.state.value}",
        )
    }

    private fun withStreamUrl(item: MediaItem): MediaItem {
        val uri = item.requestMetadata.mediaUri ?: return item
        return item.buildUpon().setUri(uri).setCustomCacheKey(Downloads.cacheKey(item.mediaId)).build()
    }

    /** Debug build (the test hooks and RimelightAuto logs are on). */
    private val debuggable by lazy { applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0 }

    private inner class LibraryCallback : MediaLibrarySession.Callback {
        /** Who gets what: [AutoAccess] (full access for this app, the system, Android Auto; Media3's untrusted defaults, without browsing, for the rest). */
        override fun onConnectAsync(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
        ): ListenableFuture<MediaSession.ConnectionResult> {
            val rule = AutoAccess.ruleFor(session, controller, packageName, debuggable)
            AutoAccess.connected(controller, rule, debuggable)
            if (rule == AutoAccess.Rule.AndroidAuto || rule == AutoAccess.Rule.Automotive || rule == AutoAccess.Rule.DebugTestApp) {
                logAudioPathForCar("car connected (${controller.packageName})")
                ClearPlayApp.instance.libraryEvent(com.tonihk00.clearplay.data.library.SyncRules.Event.carConnected)
            }
            return Futures.immediateFuture(AutoAccess.result(session, controller, rule))
        }

        override fun onDisconnected(session: MediaSession, controller: MediaSession.ControllerInfo) {
            AutoAccess.disconnected(controller)
            auto.disconnected(controller)
        }

        /**
         * Lists of the car's tree can be subscribed to, so notifyChildrenChanged reaches the car
         * (Home's Resume row, the server going away). Media3's default asked onGetItem first.
         */
        override fun onSubscribe(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            parentId: String,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<Void>> {
            if (!auto.subscribed(browser, parentId)) {
                return Futures.immediateFuture(LibraryResult.ofError(androidx.media3.session.SessionError.ERROR_BAD_VALUE))
            }
            // As Media3 does: a legacy browser (Android Auto) gets the list through onLoadChildren itself.
            if (browser.controllerVersion != MediaSession.ControllerInfo.LEGACY_CONTROLLER_VERSION) {
                session.notifyChildrenChanged(browser, parentId, Int.MAX_VALUE, params)
            }
            return Futures.immediateFuture(LibraryResult.ofVoid())
        }

        override fun onUnsubscribe(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            parentId: String,
        ): ListenableFuture<LibraryResult<Void>> {
            auto.unsubscribed(browser, parentId)
            return Futures.immediateFuture(LibraryResult.ofVoid())
        }

        /**
         * The app's own items get back the stream URL Media3 strips between controller and session;
         * anything else (a song id from another app, a list from the car) goes through [AutoPlay].
         */
        override fun onAddMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>,
        ): ListenableFuture<MutableList<MediaItem>> {
            if (mediaItems.all { it.requestMetadata.mediaUri != null }) {
                return Futures.immediateFuture(mediaItems.map(::withStreamUrl).toMutableList())
            }
            return scope.future { autoPlay.add(mediaItems).toMutableList() }
        }

        /**
         * The app's own queue (every item has its stream URL): as Media3 does it, through
         * onAddMediaItems. Otherwise (Android Auto, a song id) [AutoPlay] builds the whole queue.
         */
        /** The home-screen widget's heart (own app only): like or unlike the current song, as the app does. */
        override fun onSetRating(
            session: MediaSession,
            controller: MediaSession.ControllerInfo,
            rating: androidx.media3.common.Rating,
        ): ListenableFuture<androidx.media3.session.SessionResult> {
            val app = ClearPlayApp.instance
            val heart = rating as? androidx.media3.common.HeartRating
            val item = session.player.currentMediaItem
            val client = app.client
            if (controller.packageName != packageName || heart == null || !heart.isRated || item == null || client == null) {
                return Futures.immediateFuture(androidx.media3.session.SessionResult(androidx.media3.session.SessionError.ERROR_NOT_SUPPORTED))
            }
            return scope.future {
                val song = item.toSong()
                if (song.isLocal) return@future androidx.media3.session.SessionResult(androidx.media3.session.SessionError.ERROR_NOT_SUPPORTED)
                if (app.edits.apply(song).isStarred != heart.isHeart) app.toggleLike(song)
                androidx.media3.session.SessionResult(androidx.media3.session.SessionResult.RESULT_SUCCESS)
            }
        }

        override fun onSetMediaItems(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>,
            startIndex: Int,
            startPositionMs: Long,
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            if (mediaItems.isNotEmpty() && mediaItems.all { it.requestMetadata.mediaUri != null }) {
                return super.onSetMediaItems(mediaSession, controller, mediaItems, startIndex, startPositionMs)
            }
            return scope.future {
                try {
                    autoPlay.set(mediaItems, startIndex, startPositionMs)
                } catch (e: AutoPlay.NothingToPlay) {
                    // Legacy controllers (Android Auto) only hear about it this way: the car shows the message.
                    mediaSession.sendError(controller, androidx.media3.session.SessionError(androidx.media3.session.SessionError.ERROR_BAD_VALUE, e.message ?: "Couldn't play this"))
                    throw e
                }
            }
        }

        /** Car search: the server (downloads and phone music offline); results are announced when ready. */
        override fun onSearch(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            query: String,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<Void>> = auto.search(browser, query, params)

        override fun onGetSearchResult(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            query: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = auto.searchResult(query, params)

        /**
         * Playback resumption (media button or the system's resume card after the app was killed
         * or the phone restarted): the queue the service saved, if it belongs to the account in
         * use. Items are built again with today's client, bitrate and format; saved stream URLs
         * are never reused. [isForPlayback] false (the resume card after a reboot): disk only, no
         * network; only the current song, with the saved title and the cached cover.
         */
        override fun onPlaybackResumption(
            mediaSession: MediaSession,
            controller: MediaSession.ControllerInfo,
            isForPlayback: Boolean,
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            val future = com.google.common.util.concurrent.SettableFuture.create<MediaSession.MediaItemsWithStartPosition>()
            scope.launch {
                try {
                    val restored = Resumption.restore(this@PlaybackService, mediaSession.player, isForPlayback)
                    if (restored == null) future.setException(IllegalStateException("No saved queue for this account"))
                    else future.set(restored)
                } catch (e: Exception) {
                    future.setException(e)
                }
            }
            return future
        }

        /** Answers at once: the root (Android Auto's tabs), or with isRecent the saved song. */
        override fun onGetLibraryRoot(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<MediaItem>> = Futures.immediateFuture(auto.root(browser, params))

        /** Android Auto's tabs and lists (AutoBrowser; pages are ignored: the car takes whole lists). */
        override fun onGetChildren(
            session: MediaLibrarySession,
            browser: MediaSession.ControllerInfo,
            parentId: String,
            page: Int,
            pageSize: Int,
            params: LibraryParams?,
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = auto.children(browser, parentId, params)
    }

    companion object {
        /** The Large widget's progress line while playing with the screen on (1.6.6 §1.5 a). */
        const val WIDGET_TICK_MS = 15_000L

        /** Tests: what the car's tree reads instead of the app (FakeServer). */
        @androidx.annotation.VisibleForTesting
        var sourceForTests: AutoSource? = null
    }
}
