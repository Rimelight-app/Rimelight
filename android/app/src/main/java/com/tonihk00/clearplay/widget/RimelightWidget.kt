package com.tonihk00.clearplay.widget

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.os.Build
import androidx.annotation.OptIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.ColorFilter
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.Action
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.SizeMode
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ContentScale
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import androidx.media3.common.HeartRating
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import coil3.SingletonImageLoader
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.MainActivity
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.Session
import com.tonihk00.clearplay.player.AutoId
import com.tonihk00.clearplay.player.AutoIds
import com.tonihk00.clearplay.player.PlaybackService
import com.tonihk00.clearplay.player.QueueStore
import com.tonihk00.clearplay.ui.components.blurOnce
import com.tonihk00.clearplay.ui.components.coverRequest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * What the widget draws: the face ([WidgetView]), the cover (≤ 256 px) and the backdrop's colour.
 * [seq] is the request it was built for ([WidgetRepo]): a render older than the newest drawn is dropped.
 */
data class WidgetModel(val view: WidgetView, val cover: Bitmap? = null, val tint: Int? = null, val seq: Long = 0) {
    /** When it was made (SystemClock.elapsedRealtime). Not part of what is compared. */
    private var madeAt = android.os.SystemClock.elapsedRealtime()

    /** The same with its [cover], which may have taken a while to load. */
    fun withCover(cover: Bitmap) = copy(cover = cover, tint = WidgetRepo.backdropColour(cover)).also { it.madeAt = madeAt }

    /** Where [v] is now: a song that plays has moved on since this was made (Settings shows it later, a cover came late, an option changed). */
    fun positionNow(v: WidgetView.Song): Long {
        if (!v.playing) return v.positionMs
        val at = v.positionMs + (android.os.SystemClock.elapsedRealtime() - madeAt).coerceAtLeast(0)
        return if (v.durationMs > 0) at.coerceAtMost(v.durationMs) else at
    }
}

/**
 * The widget's one update path (1.6.5). The player service writes what it plays ([post]: on every
 * change of the current song, whatever caused it, and on play/pause; the file is written before
 * the redraw is asked for); sign-in/out, online/offline, likes, the app coming to the front or
 * going to the back and the service starting ask for a redraw of what is saved ([request]).
 *
 * Requests are numbered and handled one at a time, newest first (an older one still loading its
 * cover is cancelled): the new title is drawn at once, with the new song's cover only if it is
 * already on this phone (memory or disk), else the placeholder disc, never the old song's cover;
 * the cover follows when it has loaded, unless a newer request came. [model] only ever moves to the
 * newest request; every placed widget draws it through its own Glance session (the only writer:
 * a session open recomposes, else [GlanceAppWidget.update] starts one). Not GlanceAppWidget.compose
 * + updateAppWidget: compose() lays the widget out with a fresh layout configuration where the
 * session uses the saved one, so the two give different faces the same layout id and the launcher
 * reapplies one onto the other (an empty card, seen on the emulator while a session was open).
 *
 * 1.6.4's cause (§1): the service launched one coroutine per change, each writing widget.json and
 * then calling refresh(), which held one lock while it loaded the cover over the network
 * (WidgetRepo.refresh → build → loadCover); a skip right after a song started in the app (a new
 * album: its widget-size cover not on the phone yet) waited behind that load, so the widget kept
 * the old song until the cover came (slow or never on a slow connection), and nothing redrew it
 * when the app was opened or closed. The writes themselves could also land out of order.
 */
object WidgetRepo {
    private val _model = MutableStateFlow<WidgetModel?>(null)
    val model: StateFlow<WidgetModel?> = _model
    private val lock = Mutex()
    private val counter = java.util.concurrent.atomic.AtomicLong(0)
    private class Request(val app: ClearPlayApp, val seq: Long, val network: Boolean)
    /** The worker's own scope: not tied to one Application object's scope. */
    private val scope = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.SupervisorJob() + Dispatchers.Default)
    private val latest = MutableStateFlow<Request?>(null)
    /** Writes widget.json in order, off the caller's thread; a request follows each write. */
    private val writer = java.util.concurrent.Executors.newSingleThreadExecutor { r -> Thread(r, "rimelight-widget").apply { isDaemon = true } }
    private var worker: kotlinx.coroutines.Job? = null
    @Volatile private var drawn = 0L
    /** The newest request whose work is finished (its cover drawn, or none to get). */
    @Volatile private var finished = 0L

    /** Tests: how a cover is loaded (null: none) and how a model reaches the placed widgets. */
    @androidx.annotation.VisibleForTesting
    var coverLoader: suspend (ClearPlayApp, com.tonihk00.clearplay.data.api.Song, Boolean) -> Bitmap? = { app, song, network -> loadCover(app, song, network) }
    @androidx.annotation.VisibleForTesting
    var pusher: suspend (Context, WidgetModel) -> Unit = { ctx, _ -> pushAll(ctx) }

    fun store(context: Context) = WidgetStore(context.filesDir.resolve("widget.json"))

    /**
     * The player service's state now ([snapshot], read on its main thread): written to disk, then
     * drawn. [sync]: written before this returns (the service is being destroyed).
     */
    fun post(context: Context, snapshot: WidgetSnapshot, sync: Boolean = false, why: String = "change") {
        val app = context.applicationContext as? ClearPlayApp ?: return
        WidgetTrace.log("post", "why" to why, "song" to WidgetTrace.id(snapshot.song), "next" to WidgetTrace.id(snapshot.next),
            "playing" to snapshot.playing, "pos" to snapshot.positionMs, "sync" to sync)
        if (sync) {
            // After every write already asked for, and done before this returns.
            runCatching {
                writer.submit {
                    store(app).save(snapshot)
                    enqueue(app, network = false)
                }.get(2, java.util.concurrent.TimeUnit.SECONDS)
            }
            return
        }
        writer.execute {
            store(app).save(snapshot)
            enqueue(app, network = true)
        }
    }

    /**
     * Redraw every placed widget from what is saved (no new state). [network]: the cover may come
     * from the server (sign-in, back online, a like); otherwise only from this phone (the safety net:
     * the app to the front or the back, the service starting).
     */
    fun request(context: Context, network: Boolean = false, why: String = "request") {
        val app = context.applicationContext as? ClearPlayApp ?: return
        WidgetTrace.log("request", "why" to why, "network" to network)
        // After the writes already asked for, so it never draws a state older than theirs.
        writer.execute { enqueue(app, network) }
    }

    /**
     * The app's process starts (ClearPlayApp.onCreate, before anything else asks for a redraw). A
     * process killed while playing left widget.json at "playing" and the placed widgets showing
     * Pause, and nothing redrew them (1.6.6 §1.5 c, seen with kill -9 on the emulator): saved
     * paused, then drawn once from what is saved (no network); no redraw when no widget is placed.
     */
    fun processStarted(context: Context) {
        val app = context.applicationContext as? ClearPlayApp ?: return
        writer.execute {
            val paused = store(app).pauseAfterProcessDeath()
            if (!placed(app)) return@execute
            WidgetTrace.log("process-start-redraw", "was-playing" to paused)
            enqueue(app, network = false)
        }
    }

    private fun enqueue(app: ClearPlayApp, network: Boolean) {
        // A redraw cancels the request before it (collectLatest). If that one was still getting its cover
        // from the server, this one takes the load over: else a redraw without the network (the app
        // coming to the front) would leave the placeholder disc until the next song.
        val before = latest.value
        val carry = before != null && before.network && before.seq > finished
        val r = Request(app, counter.incrementAndGet(), network || carry)
        WidgetTrace.log("queued", "seq" to r.seq, "network" to r.network, "carry" to carry)
        latest.value = r
        synchronized(this) {
            if (worker == null) {
                worker = scope.launch {
                    latest.collectLatest { r ->
                        if (r == null) return@collectLatest
                        try {
                            handle(r.app, r)
                            WidgetTrace.log("finished", "seq" to r.seq, "network" to r.network)
                        } catch (e: kotlinx.coroutines.CancellationException) {
                            WidgetTrace.log("cancelled", "seq" to r.seq)
                            throw e
                        } catch (e: Exception) {
                            android.util.Log.w("RimelightWidget", "widget update failed", e)
                            WidgetTrace.log("failed", "seq" to r.seq, "error" to e.javaClass.simpleName)
                        }
                    }
                }
            }
        }
    }

    private suspend fun handle(app: ClearPlayApp, r: Request) {
        val text = lock.withLock { build(app, network = false) }.copy(seq = r.seq)
        blurAhead(app, text.cover)
        draw(app, text)
        val v = text.view as? WidgetView.Song
        if (v != null && text.cover == null && r.network) {
            // Cancelled here when a newer request comes (collectLatest); that one takes the load over.
            coverLoader(app, v.song, true)?.let { cover ->
                blurAhead(app, cover)
                draw(app, text.withCover(cover))
            }
        }
        finished = maxOf(finished, r.seq)
    }

    /** The Blurred cover's picture, made here and not on the main thread when the widget is drawn; only if a widget uses it. */
    private fun blurAhead(app: ClearPlayApp, cover: Bitmap?) {
        if (cover != null && app.widgetOptions.all.value.values.any { it.background == WidgetBackground.Blurred }) BlurredCover.of(cover)
    }

    private val drawLock = Mutex()
    private const val PUSH_TIMEOUT_MS = 10_000L

    /** Draws [m] unless something newer was drawn already (one draw at a time, in order). */
    private suspend fun draw(context: Context, m: WidgetModel) = drawLock.withLock {
        val v = m.view as? WidgetView.Song
        if (m.seq < drawn) {
            WidgetTrace.log("drop", "seq" to m.seq, "drawn" to drawn)
            return@withLock
        }
        drawn = m.seq
        _model.value = m
        WidgetTrace.log("draw", "seq" to m.seq, "view" to (if (v != null) "song" else m.view.javaClass.simpleName),
            "song" to WidgetTrace.id(v?.song), "playing" to v?.playing, "pos" to v?.positionMs, "cover" to (m.cover != null))
        pusher(context, m)
        checkDrawn(context, m)
    }

    /** What each widget's session last composed (by appWidgetId), from the session itself. */
    private val shown = java.util.concurrent.ConcurrentHashMap<Int, WidgetModel>()
    private var check: kotlinx.coroutines.Job? = null
    private const val CHECK_MS = 1_500L

    /** The session of widget [appWidgetId] composed [m] (RimelightWidget.provideGlance). */
    fun composed(appWidgetId: Int, m: WidgetModel?) {
        if (m != null) shown[appWidgetId] = m
    }

    /** Tests: the placed widgets' appWidgetIds. */
    @androidx.annotation.VisibleForTesting
    var placedIds: suspend (Context) -> List<Int> = { ctx -> placedAppWidgetIds(ctx) }

    private suspend fun placedAppWidgetIds(context: Context): List<Int> {
        val manager = GlanceAppWidgetManager(context)
        val ids = runCatching { manager.getGlanceIds(RimelightWidget::class.java) }.getOrDefault(emptyList())
        return ids.mapNotNull { id -> runCatching { manager.getAppWidgetId(id) }.getOrNull() }
    }

    /**
     * A moment after [m] was pushed: a widget whose session didn't draw it is updated once more. An update
     * that reaches a session Glance is closing (its idle timeout) is lost, and the widget kept its old face
     * until the next redraw (1.6.6 soak on rl-normal: Pause shown 10 s after a pause, "Closing session …
     * events=[]" 50 ms after the update). By now that session is closed: the update starts a new one.
     * A newer draw cancels this check and makes its own.
     */
    private fun checkDrawn(context: Context, m: WidgetModel) = synchronized(this) {
        check?.cancel()
        check = scope.launch {
            kotlinx.coroutines.delay(CHECK_MS)
            for (id in placedIds(context)) {
                if (_model.value !== m) return@launch
                val time = showsTime(context, id)
                if (WidgetRules.missedDraw(shown[id], m, time)) {
                    WidgetTrace.log("push-again", "id" to id, "shown" to (shown[id]?.seq ?: "-"), "seq" to m.seq)
                    redrawOne(context, id)
                }
            }
        }
    }

    /** A Rimelight widget is on the home screen (any size). */
    fun placed(context: Context): Boolean = runCatching {
        val m = android.appwidget.AppWidgetManager.getInstance(context)
        listOf(RimelightWidgetSmall::class.java, RimelightWidgetWide::class.java, RimelightWidgetLarge::class.java)
            .any { m.getAppWidgetIds(ComponentName(context, it)).isNotEmpty() }
    }.getOrDefault(false)

    /**
     * Widget [appWidgetId] shows the time and the progress line: a Large face with the option on. Small and Wide have
     * no time, whatever the option says; until 1.8.0 they were drawn again every 15 s for nothing.
     */
    fun showsTime(context: Context, appWidgetId: Int): Boolean {
        val on = (context.applicationContext as? ClearPlayApp)?.widgetOptions?.of(appWidgetId)?.time ?: true
        return on && WidgetPlacement.maybeLarge(context, appWidgetId)
    }

    /** A placed widget shows the time: only then the 15 s tick has something to draw. */
    fun timeShown(context: Context): Boolean = WidgetPlacement.ids(context).any { showsTime(context, it) }

    /** What each widget was last asked to draw (by appWidgetId), for the ones without the time (1.6.6 §7). */
    private val pushed = java.util.concurrent.ConcurrentHashMap<Int, WidgetModel>()

    /** Widgets that skipped a model because they show no time: made Large, they are drawn again with the time of now. */
    private val behind = java.util.concurrent.ConcurrentHashMap.newKeySet<Int>()

    /** Widget [appWidgetId] was resized: if it shows the time now and skipped a position before, it gets it. */
    fun resized(context: Context, appWidgetId: Int) {
        val app = context.applicationContext as? ClearPlayApp ?: return
        if (appWidgetId in behind && showsTime(context, appWidgetId)) { behind -= appWidgetId; enqueue(app, network = false) }
    }

    /**
     * Every placed widget draws [model] through its Glance session (no work at all when none is placed).
     * A widget that doesn't show the time isn't asked again for a model that only moved the position.
     */
    private suspend fun pushAll(context: Context) {
        val manager = GlanceAppWidgetManager(context)
        val ids = runCatching { manager.getGlanceIds(RimelightWidget::class.java) }.getOrDefault(emptyList())
        if (ids.isEmpty()) return
        val widget = RimelightWidget()
        val m = _model.value
        for (id in ids) {
            val appWidgetId = runCatching { manager.getAppWidgetId(id) }.getOrDefault(-1)
            val time = showsTime(context, appWidgetId)
            if (!time && m != null && WidgetRules.sameDrawing(pushed[appWidgetId], m, showsTime = false)) {
                WidgetTrace.log("push-same", "id" to id)
                if (pushed[appWidgetId] != m) behind += appWidgetId
                continue
            }
            if (m != null) pushed[appWidgetId] = m
            val t0 = android.os.SystemClock.elapsedRealtime()
            try {
                // Bounded: one that never returns must not hold up the next song's.
                if (withTimeoutOrNull(PUSH_TIMEOUT_MS) { widget.update(context, id) } == null) {
                    android.util.Log.w("RimelightWidget", "redraw took over $PUSH_TIMEOUT_MS ms")
                    WidgetTrace.log("push-timeout", "id" to id)
                } else {
                    WidgetTrace.log("push", "id" to id, "ms" to android.os.SystemClock.elapsedRealtime() - t0)
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                WidgetTrace.log("push-cancelled", "id" to id)
                throw e // a newer request: it draws next
            } catch (e: Exception) {
                android.util.Log.w("RimelightWidget", "redraw failed", e)
                WidgetTrace.log("push-failed", "id" to id, "error" to e.javaClass.simpleName)
            }
        }
    }

    /** Tests: how one widget is drawn again (by appWidgetId). */
    @androidx.annotation.VisibleForTesting
    var redrawOne: suspend (Context, Int) -> Unit = { ctx, id -> redrawNow(ctx, id) }

    private suspend fun redrawNow(context: Context, appWidgetId: Int) {
        val id = runCatching { GlanceAppWidgetManager(context).getGlanceIdBy(appWidgetId) }.getOrNull() ?: return
        WidgetTrace.log("options-redraw", "id" to appWidgetId)
        runCatching { withTimeoutOrNull(PUSH_TIMEOUT_MS) { RimelightWidget().update(context, id) } }
    }

    /** The editor changed one widget's options: saved, and only that widget is drawn again. */
    fun setOptions(app: ClearPlayApp, appWidgetId: Int, o: WidgetOptions) {
        if (app.widgetOptions.of(appWidgetId) == o) return
        app.widgetOptions.set(appWidgetId, o)
        scope.launch { redrawOne(app, appWidgetId) }
    }

    /** The app icon changed: the widgets whose colours match it are drawn again, the others aren't. */
    fun redrawMatchingIcon(app: ClearPlayApp) {
        val ids = app.widgetOptions.all.value.filterValues { it.matchesIcon }.keys
        if (ids.isEmpty()) return
        scope.launch { for (id in ids) redrawOne(app, id) }
    }

    /** Redraws now from what is saved, and waits for it (tests, the heart button). */
    suspend fun refresh(context: Context) {
        val app = context.applicationContext as ClearPlayApp
        val m = lock.withLock { build(app, network = false) }.copy(seq = counter.incrementAndGet())
        draw(app, m)
    }

    /**
     * Builds the model now from widget.json (or the saved queue), the signed-in account and the
     * cover: with [network] false only a cover already on this phone (Coil's memory and disk).
     */
    suspend fun build(context: Context, network: Boolean = true): WidgetModel {
        val app = context.applicationContext as ClearPlayApp
        val session = withTimeoutOrNull(5_000) { app.session.first { it !is Session.Loading } } ?: app.session.value
        val (account, key) = when (session) {
            is Session.Active -> WidgetRules.Account.Server to QueueStore.keyOf(session.client.server)
            Session.Local -> WidgetRules.Account.PhoneOnly to QueueStore.LOCAL
            else -> WidgetRules.Account.SignedOut to null
        }
        val (snap, saved) = withContext(Dispatchers.IO) {
            val snap = store(app).load()
            // The saved queue (up to 1,000 songs) only counts without a snapshot of this account ([WidgetRules.view]).
            // Until 1.8.0 it was read at every redraw, also every 15 s while playing.
            snap to if (WidgetRules.needsQueue(key, snap)) app.queueStore.load() else null
        }
        val view = WidgetRules.view(
            account, key, snap, saved,
            online = app.connection.online.value,
            serviceRunning = app.servicePlayer != null,
            edited = { app.edits.apply(it) },
            now = System.currentTimeMillis(),
        )
        if (view !is WidgetView.Song) return WidgetModel(view)
        val cover = coverLoader(app, view.song, network)
        return WidgetModel(view, cover, cover?.let(::backdropColour))
    }

    fun ensure(context: Context): suspend () -> Unit = { if (_model.value == null) lock.withLock { if (_model.value == null) _model.value = build(context, network = false) } }

    /** Through the app's cover cache (Coil: memory, disk, then with [network] the server), at most 256 px. */
    private suspend fun loadCover(app: ClearPlayApp, song: com.tonihk00.clearplay.data.api.Song, network: Boolean): Bitmap? = runCatching {
        val art = (if (app.client != null) song else app.withOfflineCover(song)).coverArt ?: return null
        val req = coverRequest(app, app.client, art, 300)
            ?.newBuilder()?.allowHardware(false)
            ?.apply { if (!network) networkCachePolicy(coil3.request.CachePolicy.DISABLED) }
            ?.build() ?: return null
        val key = "${req.data}|${req.diskCacheKey}"
        kept?.let { (k, b) -> if (k == key) return b }
        val loader = SingletonImageLoader.get(app)
        val bmp = when {
            // A server cover, only if it's on this phone: read Coil's caches directly. Coil's own
            // network-disabled request still makes an "only if cached" OkHttp call, which waits behind
            // OkHttp's limit of 5 calls per server, so covers loading slowly elsewhere in the app held up
            // the widget's new title by seconds (1.6.5 §1, seen with slow covers on the emulator).
            !network && (req.data as? String)?.startsWith("http") == true -> cachedCover(loader, req)
            else -> (loader.execute(req) as? SuccessResult)?.image?.toBitmap()
        } ?: return null
        val side = maxOf(bmp.width, bmp.height)
        val out = if (side <= 256) bmp.copy(Bitmap.Config.ARGB_8888, false)
        else Bitmap.createScaledBitmap(bmp, bmp.width * 256 / side, bmp.height * 256 / side, true)
        // (A smaller one, all there was without the server, gives way to the real one later.)
        if (side >= 256) kept = key to out
        out
    }.getOrNull()

    /** The last cover drawn, by its request: a pause, a tick or a like doesn't read and scale the same picture again. */
    @Volatile private var kept: Pair<String, Bitmap>? = null

    /** [req]'s cover from Coil's memory cache, else its disk cache (decoded here, ≤ 512 px), or null. No network call. */
    private suspend fun cachedCover(loader: coil3.ImageLoader, req: coil3.request.ImageRequest): Bitmap? {
        req.memoryCacheKey?.let { k ->
            loader.memoryCache?.get(coil3.memory.MemoryCache.Key(k))?.image?.toBitmap()?.let { b ->
                return if (b.config == Bitmap.Config.HARDWARE) b.copy(Bitmap.Config.ARGB_8888, false) else b
            }
        }
        val key = req.diskCacheKey ?: return null
        val cache = loader.diskCache ?: return null
        return withContext(Dispatchers.IO) {
            cache.openSnapshot(key)?.use { snap ->
                val path = snap.data.toFile().path
                val bounds = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
                android.graphics.BitmapFactory.decodeFile(path, bounds)
                var sample = 1
                while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= 512) sample *= 2
                android.graphics.BitmapFactory.decodeFile(path, android.graphics.BitmapFactory.Options().apply { inSampleSize = sample })
            }
        }
    }

    @Volatile private var lastColour: Pair<Bitmap, Int>? = null

    /** The colour the app's backdrop shows for this cover: the average of the cover blurred once (Backdrop.kt). Worked out once per picture. */
    fun backdropColour(cover: Bitmap): Int {
        lastColour?.let { (b, c) -> if (b === cover) return c }
        return averageOf(blurOnce(cover)).also { lastColour = cover to it }
    }

    private fun averageOf(b: Bitmap): Int {
        val px = IntArray(b.width * b.height).also { b.getPixels(it, 0, b.width, 0, 0, b.width, b.height) }
        var r = 0L; var g = 0L; var bl = 0L
        for (c in px) { r += (c shr 16) and 0xFF; g += (c shr 8) and 0xFF; bl += c and 0xFF }
        val n = px.size
        return android.graphics.Color.rgb((r / n).toInt(), (g / n).toInt(), (bl / n).toInt())
    }

    /** Tests: a model as if [refresh] had built it. */
    @androidx.annotation.VisibleForTesting
    fun setForTests(m: WidgetModel?) { _model.value = m }

    /** Tests: what each widget's session composed (appWidgetId to the model's seq). */
    @androidx.annotation.VisibleForTesting
    fun shownForTests(): Map<Int, Long> = shown.mapValues { it.value.seq }

    /** Tests: forget what was drawn (each test starts from nothing). */
    @androidx.annotation.VisibleForTesting
    fun resetForTests() {
        // Writes and requests an earlier test's app still had queued, then its worker.
        runCatching { writer.submit {}.get(5, java.util.concurrent.TimeUnit.SECONDS) }
        synchronized(this) { worker?.cancel(); worker = null; check?.cancel(); check = null }
        shown.clear()
        placedIds = { ctx -> placedAppWidgetIds(ctx) }
        drawn = 0L
        finished = 0L
        _model.value = null
        latest.value = null
        coverLoader = { app, song, network -> loadCover(app, song, network) }
        pusher = { ctx, _ -> pushAll(ctx) }
        redrawOne = { ctx, id -> redrawNow(ctx, id) }
        pushed.clear()
        behind.clear()
        kept = null
        lastColour = null
    }
}

/** One widget in three sizes (Small 2×2, Wide 4×1, Large 4×2): resizing switches between them. */
class RimelightWidget : GlanceAppWidget() {
    override val sizeMode: SizeMode = SizeMode.Exact

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        WidgetTrace.log("session", "id" to id, "model" to (WidgetRepo.model.value?.seq ?: "-"))
        WidgetRepo.ensure(context)()
        val app = context.applicationContext as ClearPlayApp
        val appWidgetId = runCatching { GlanceAppWidgetManager(context).getAppWidgetId(id) }.getOrDefault(-1)
        // This widget's options only (1.6.6 §7): another widget's change doesn't recompose this one.
        val options = app.widgetOptions.flowOf(appWidgetId)
        // Without the time shown, a model that only moved the position (the 15 s tick) isn't drawn again. (Asked each
        // time: a widget can be made larger while its session runs.)
        val model = combine(WidgetRepo.model, options) { m, o -> m to o }
            .distinctUntilChanged { a, b ->
                a.second == b.second && (a.first == b.first ||
                    WidgetRules.sameDrawing(a.first, b.first, showsTime = false) && !WidgetRepo.showsTime(context, appWidgetId))
            }
        val first = WidgetRepo.model.value to app.widgetOptions.of(appWidgetId)
        provideContent {
            val mo by model.collectAsState(first)
            // What this session drew, for WidgetRepo's check that every widget drew the newest model.
            androidx.compose.runtime.SideEffect { WidgetRepo.composed(appWidgetId, mo.first) }
            val icon by app.appIcon.collectAsState()
            WidgetContent(mo.first ?: WidgetModel(WidgetView.NothingYet), mo.second, icon.accent.toInt())
        }
    }
}

/** The three home-screen entries (each with its own picker preview), all the same widget. */
class RimelightWidgetSmall : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = RimelightWidget()
    override fun onAppWidgetOptionsChanged(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetId: Int, newOptions: android.os.Bundle) {
        traceOptions("small", appWidgetId, newOptions)
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        WidgetRepo.resized(context, appWidgetId)
    }
    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        forgetOptions(context, appWidgetIds)
        super.onDeleted(context, appWidgetIds)
    }
}
class RimelightWidgetWide : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = RimelightWidget()
    override fun onAppWidgetOptionsChanged(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetId: Int, newOptions: android.os.Bundle) {
        traceOptions("wide", appWidgetId, newOptions)
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        WidgetRepo.resized(context, appWidgetId)
    }
    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        forgetOptions(context, appWidgetIds)
        super.onDeleted(context, appWidgetIds)
    }
}
class RimelightWidgetLarge : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = RimelightWidget()
    override fun onAppWidgetOptionsChanged(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetId: Int, newOptions: android.os.Bundle) {
        traceOptions("large", appWidgetId, newOptions)
        super.onAppWidgetOptionsChanged(context, appWidgetManager, appWidgetId, newOptions)
        WidgetRepo.resized(context, appWidgetId)
    }
    override fun onDeleted(context: Context, appWidgetIds: IntArray) {
        forgetOptions(context, appWidgetIds)
        super.onDeleted(context, appWidgetIds)
    }
}

/** A widget was removed from the home screen: its options go with it (1.6.6 §7). */
private fun forgetOptions(context: Context, ids: IntArray) {
    val app = context.applicationContext as? ClearPlayApp ?: return
    WidgetTrace.log("options-removed", "ids" to ids.joinToString(","))
    app.widgetOptions.remove(ids.toList())
}

/** A widget was resized (its face follows its size): the trace gets the new size range in dp. */
private fun traceOptions(receiver: String, id: Int, o: android.os.Bundle) {
    WidgetTrace.log("options", "receiver" to receiver, "id" to id,
        "w" to "${o.getInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)}-${o.getInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH)}",
        "h" to "${o.getInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)}-${o.getInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)}")
}

enum class WidgetSize { Small, Wide, Large }

/**
 * Which layout a widget of [size] gets: low ones (one row) are Wide, wide ones Large, the rest Small.
 * Large needs [LARGE_MIN_HEIGHT] for its text, progress line, buttons and "Up next": a wide widget
 * lower than that is Wide (launchers with tall cells make a 4×1 widget ~156 dp high).
 */
fun widgetSizeOf(size: DpSize): WidgetSize = when {
    size.height < 100.dp -> WidgetSize.Wide
    size.width >= 250.dp && size.height < LARGE_MIN_HEIGHT -> WidgetSize.Wide
    size.width >= 250.dp && size.width >= size.height * 1.3f -> WidgetSize.Large
    else -> WidgetSize.Small
}

/** Padding 24 + title, artist, album ~55 + progress and times ~21 + buttons 46 + "Up next" 22, with room. */
val LARGE_MIN_HEIGHT = 180.dp

private val White = ColorProvider(Color.White)
private val Soft = ColorProvider(Color.White.copy(alpha = 0.72f))
private val Faint = ColorProvider(Color.White.copy(alpha = 0.5f))
private val Radius = 22.dp

/** One widget's options and the colours they give (1.6.6 §7); the defaults draw 1.6.5's widget. */
private class Look(val o: WidgetOptions, val accent: Int, tint: Int?) {
    val scale = o.textSize.scale
    val playDisc: Int? = WidgetColours.playDisc(o, tint, accent)
    val glyph: ColorProvider = WidgetColours.buttons(o, accent)?.let { ColorProvider(Color(it)) } ?: White
    val fade: Int = WidgetOptions.textFadeAlpha(o)
}

private val LocalLook = staticCompositionLocalOf { Look(WidgetOptions(), 0xFFF4F4F5.toInt(), null) }

/** [o]: this widget's options; [accent]: the app icon's (for the colours that match it). */
@Composable
fun WidgetContent(m: WidgetModel, o: WidgetOptions = WidgetOptions(), accent: Int = 0xFFF4F4F5.toInt()) {
    val size = LocalSize.current
    val kind = widgetSizeOf(size)
    CompositionLocalProvider(LocalLook provides Look(o, accent, m.tint)) {
        when (val v = m.view) {
            is WidgetView.Song -> when (kind) {
                WidgetSize.Small -> SmallSong(m, v)
                WidgetSize.Wide -> WideSong(m, v)
                WidgetSize.Large -> LargeSong(m, v)
            }
            WidgetView.NothingYet -> Placeholder(kind, signedOut = false)
            WidgetView.SignedOut -> Placeholder(kind, signedOut = true)
        }
    }
}

// ------------------------------------------------------------------------------------------- actions

object WidgetActions {
    val Command = ActionParameters.Key<String>("cmd")
    const val TOGGLE = "toggle"
    const val NEXT = "next"
    const val PREVIOUS = "previous"
    const val HEART = "heart"
    const val SHUFFLE = "shuffle"

    /** MainActivity: open on the full player. */
    const val ACTION_OPEN_PLAYER = "com.tonihk00.clearplay.action.OPEN_PLAYER"

    fun run(cmd: String): Action = actionRunCallback<WidgetActionCallback>(actionParametersOf(Command to cmd))

    fun openPlayer(context: Context): Action = actionStartActivity(
        Intent(context, MainActivity::class.java).setAction(ACTION_OPEN_PLAYER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
    )

    fun openApp(context: Context): Action = actionStartActivity(
        Intent(context, MainActivity::class.java).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )
}

/**
 * A widget button (a user's tap, so the app may start its foreground service from the background).
 * Goes through a MediaController to PlaybackService, which works whether or not the app or its
 * service is running: play on an empty player is Media3's playback resumption (the saved queue,
 * like the Resume shortcut and a Bluetooth play); with nothing saved, the recently played queue.
 */
class WidgetActionCallback : ActionCallback {
    @OptIn(UnstableApi::class)
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val cmd = parameters[WidgetActions.Command] ?: return
        WidgetTrace.log("button", "cmd" to cmd, "id" to glanceId)
        // Glance runs this from its BroadcastReceiver, whose context may not bind to a service
        // (ReceiverCallNotAllowedException): the controller uses the application context.
        val app = context.applicationContext as ClearPlayApp
        val token = SessionToken(app, ComponentName(app, PlaybackService::class.java))
        val c = withContext(Dispatchers.Main) { MediaController.Builder(app, token).buildAsync().await() }
        try {
            withContext(Dispatchers.Main) {
                when (cmd) {
                    WidgetActions.TOGGLE -> when {
                        c.mediaItemCount > 0 -> if (c.playWhenReady) c.pause() else c.play()
                        hasSaved(app) -> c.play()
                        else -> {
                            c.setMediaItem(MediaItem.Builder().setMediaId(AutoIds.encode(AutoId.RecentQueue)).build())
                            c.prepare()
                            c.play()
                        }
                    }
                    WidgetActions.NEXT, WidgetActions.PREVIOUS -> {
                        val next = cmd == WidgetActions.NEXT
                        val command = if (next) Player.COMMAND_SEEK_TO_NEXT else Player.COMMAND_SEEK_TO_PREVIOUS
                        if (loadSaved(c, app) && c.isCommandAvailable(command)) {
                            if (next) c.seekToNext() else c.seekToPrevious()
                        }
                    }
                    WidgetActions.SHUFFLE -> if (loadSaved(c, app)) {
                        // The player's own shuffle mode, as the app's shuffle button sets it.
                        c.shuffleModeEnabled = !c.shuffleModeEnabled
                    }
                    WidgetActions.HEART -> if (loadSaved(c, app)) {
                        // In a process that just started, wait for the server check and build the like state
                        // as the widget shows it.
                        withTimeoutOrNull(5_000) { app.connection.online.first { it } }
                        val m = WidgetRepo.build(app).view as? WidgetView.Song
                        if (m != null && m.showHeart) c.setRating(HeartRating(!m.liked)).await()
                    }
                }
            }
            // Keep the connection until the service has taken the request (it starts in the
            // foreground once playing), at most a few seconds.
            withTimeoutOrNull(6_000) {
                while (true) {
                    val settled = withContext(Dispatchers.Main) {
                        when (cmd) {
                            WidgetActions.TOGGLE -> c.mediaItemCount > 0 && (c.isPlaying || !c.playWhenReady || c.playerError != null)
                            else -> true
                        }
                    }
                    if (settled) break
                    kotlinx.coroutines.delay(100)
                }
            }
            if (cmd == WidgetActions.HEART) WidgetRepo.request(app)
        } finally {
            withContext(Dispatchers.Main) { c.release() }
        }
    }

    /**
     * True when the player has a queue: the one playing, or (nothing loaded, after a restart or with
     * the app killed) the saved queue, loaded paused. The controller shows the requested item at
     * once; this waits until the session has replaced it with the saved queue, else a skip would
     * land on that one-item placeholder.
     */
    private suspend fun loadSaved(c: MediaController, app: ClearPlayApp): Boolean {
        if (c.mediaItemCount > 0) return true
        if (!hasSaved(app)) return false
        val resumeId = AutoIds.encode(AutoId.Resume)
        c.setMediaItem(MediaItem.Builder().setMediaId(resumeId).build())
        c.prepare()
        withTimeoutOrNull(8_000) {
            while (c.mediaItemCount == 0 || c.currentMediaItem?.mediaId == resumeId) kotlinx.coroutines.delay(50)
        }
        return c.mediaItemCount > 0 && c.currentMediaItem?.mediaId != resumeId
    }

    private suspend fun hasSaved(app: ClearPlayApp): Boolean {
        val session = withTimeoutOrNull(5_000) { app.session.first { it !is Session.Loading } } ?: return false
        val key = when (session) {
            is Session.Active -> QueueStore.keyOf(session.client.server)
            Session.Local -> QueueStore.LOCAL
            else -> return false
        }
        return withContext(Dispatchers.IO) { app.queueStore.load() }?.server == key
    }
}

// ------------------------------------------------------------------------------------------- drawing

/**
 * The card's tint: from the backdrop's colour at ~55 % in the top-left corner to near-black at ~82 % (1.6.5's,
 * the default). 1.6.6 §7: [o]'s style and opacity ([blurred]: the Blurred cover's picture, when there is one).
 */
private fun cardBitmap(tint: Int?, wPx: Int, hPx: Int, radiusPx: Float, roundCorners: Boolean, o: WidgetOptions = WidgetOptions(), blurred: Bitmap? = null): Bitmap {
    val bmp = Bitmap.createBitmap(wPx.coerceAtLeast(2), hPx.coerceAtLeast(2), Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    val (a0, a1) = WidgetOptions.cardAlphas(o.opacity)
    if (o.background == WidgetBackground.Transparent) return bmp
    val (rgb0, rgb1) = when (o.background) {
        WidgetBackground.Dark -> android.graphics.Color.rgb(30, 30, 38) to android.graphics.Color.rgb(11, 11, 14)
        WidgetBackground.Black -> android.graphics.Color.BLACK to android.graphics.Color.BLACK
        else -> (tint ?: android.graphics.Color.rgb(40, 40, 52)) to android.graphics.Color.rgb(11, 11, 14)
    }
    val from = rgb0 and 0x00FFFFFF or (a0 shl 24)
    val to = rgb1 and 0x00FFFFFF or (a1 shl 24)
    val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        if (o.background == WidgetBackground.Blurred && blurred != null) {
            // The blurred cover, stretched over the card, at the opacity's end alpha.
            shader = android.graphics.BitmapShader(blurred, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
                setLocalMatrix(android.graphics.Matrix().apply { setScale(bmp.width / blurred.width.toFloat(), bmp.height / blurred.height.toFloat()) })
            }
            alpha = a1
        } else {
            shader = LinearGradient(0f, 0f, bmp.width.toFloat(), bmp.height.toFloat(), from, to, Shader.TileMode.CLAMP)
        }
    }
    val r = RectF(0f, 0f, bmp.width.toFloat(), bmp.height.toFloat())
    if (roundCorners) {
        c.drawRoundRect(r, radiusPx, radiusPx, p)
        val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 1f; color = android.graphics.Color.argb(36, 255, 255, 255) }
        r.inset(0.5f, 0.5f)
        c.drawRoundRect(r, radiusPx, radiusPx, stroke)
    } else {
        c.drawRect(r, p)
    }
    return bmp
}

/**
 * The Blurred cover background (1.6.6 §7): the cover through the app's blurOnce, darkened, ≤ 256 px; made once per
 * song (per cover picture) and only when a widget uses it.
 */
@androidx.annotation.VisibleForTesting
internal object BlurredCover {
    private var source: Bitmap? = null
    private var made: Bitmap? = null

    @Synchronized
    fun of(cover: Bitmap?): Bitmap? {
        if (cover == null) return null
        // The next draw's copy of the same cover keeps the blur made for it (once per cover).
        if (WidgetRules.sameCover(cover, source)) return made
        val b = blurOnce(cover, size = 64, radius = 4)
        val out = b.copy(Bitmap.Config.ARGB_8888, true)
        Canvas(out).drawColor(android.graphics.Color.argb(0x73, 0, 0, 0))
        source = cover
        made = out
        return out
    }
}

/** A solid round disc of [colour] (the play button in a colour other than 1.6.5's white). */
private fun disc(colour: Int): Bitmap {
    val bmp = androidx.core.graphics.createBitmap(96, 96)
    Canvas(bmp).drawOval(RectF(0f, 0f, 96f, 96f), Paint(Paint.ANTI_ALIAS_FLAG).apply { color = colour })
    return bmp
}

/** A soft dark patch behind text ([alpha] 0–255 black, round ends): the text stays readable on any wallpaper. */
private fun fadeBitmap(alpha: Int): Bitmap {
    val bmp = androidx.core.graphics.createBitmap(64, 32)
    Canvas(bmp).drawRoundRect(RectF(0f, 0f, 64f, 32f), 12f, 12f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = android.graphics.Color.argb(alpha, 0, 0, 0) })
    return bmp
}

/** The text's fade (1.6.6 §7) under [this], when the card is lighter than 1.6.5's; nothing at the default. */
@Composable
private fun GlanceModifier.textFade(): GlanceModifier {
    val a = LocalLook.current.fade
    return if (a <= 0) this else this.background(ImageProvider(androidx.compose.runtime.remember(a) { fadeBitmap(a) }), ContentScale.FillBounds)
}

/** The Small size's bottom fade: 1.6.5's drawable at the default, else at the card's alphas. */
private fun smallFade(o: WidgetOptions): ImageProvider {
    if (o.opacity == WidgetOptions.DEFAULT_OPACITY) return ImageProvider(R.drawable.widget_fade)
    val (a0, a1) = WidgetOptions.cardAlphas(if (o.background == WidgetBackground.Transparent) maxOf(o.opacity, WidgetOptions.MIN_OPACITY) else o.opacity)
    val bmp = androidx.core.graphics.createBitmap(4, 64)
    val p = Paint().apply {
        shader = LinearGradient(0f, 0f, 0f, 64f, intArrayOf(0, android.graphics.Color.argb(a0, 0, 0, 0), android.graphics.Color.argb(a1, 0, 0, 0)), null, Shader.TileMode.CLAMP)
    }
    Canvas(bmp).drawRect(0f, 0f, 4f, 64f, p)
    return ImageProvider(bmp)
}

/**
 * [smallFade] at its real size with the widget's bottom corners rounded ([Radius]), for launchers that don't round
 * the widget (before Android 12): the same gradient as R.drawable.widget_fade at the default opacity.
 */
private fun roundedSmallFade(o: WidgetOptions, width: androidx.compose.ui.unit.Dp, height: androidx.compose.ui.unit.Dp, density: Float): Bitmap {
    val w = (width.value * density).toInt().coerceAtLeast(1)
    val h = (height.value * density).toInt().coerceAtLeast(1)
    val colours = if (o.opacity == WidgetOptions.DEFAULT_OPACITY) {
        intArrayOf(0, android.graphics.Color.argb(0x8C, 0, 0, 0), android.graphics.Color.argb(0xD1, 0, 0, 0))
    } else {
        val (a0, a1) = WidgetOptions.cardAlphas(maxOf(o.opacity, WidgetOptions.MIN_OPACITY))
        intArrayOf(0, android.graphics.Color.argb(a0, 0, 0, 0), android.graphics.Color.argb(a1, 0, 0, 0))
    }
    val r = Radius.value * density
    val bmp = androidx.core.graphics.createBitmap(w, h)
    val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = LinearGradient(0f, 0f, 0f, h.toFloat(), colours, null, Shader.TileMode.CLAMP) }
    val path = android.graphics.Path().apply {
        addRoundRect(RectF(0f, 0f, w.toFloat(), h.toFloat()), floatArrayOf(0f, 0f, 0f, 0f, r, r, r, r), android.graphics.Path.Direction.CW)
    }
    Canvas(bmp).drawPath(path, p)
    return bmp
}

/** Android 12+ clips with cornerRadius; older ones get the corners (and the border) drawn into the card. */
private val clips get() = clipsForTests ?: (Build.VERSION.SDK_INT >= 31)

/** Tests: draw as before Android 12 (false) or from 12 on (true); null: this device. */
@androidx.annotation.VisibleForTesting
@Volatile internal var clipsForTests: Boolean? = null

@Composable
private fun Card(m: WidgetModel?, onClick: Action?, content: @Composable () -> Unit) {
    val ctx = LocalContext.current
    val size = LocalSize.current
    val d = ctx.resources.displayMetrics.density
    val o = LocalLook.current.o
    val blurred = if (o.background == WidgetBackground.Blurred) BlurredCover.of(m?.cover) else null
    // Smooth gradient: a small bitmap stretched on Android 12+; at half size with the corners drawn in below.
    // Kept while nothing in it changes: this runs on the main thread, at every redraw.
    val card = androidx.compose.runtime.remember(m?.tint, o, blurred, size, d, clips) {
        if (clips) cardBitmap(m?.tint, 48, 24, 0f, false, o, blurred)
        else cardBitmap(m?.tint, (size.width.value * d / 2).toInt(), (size.height.value * d / 2).toInt(), Radius.value * d / 2, true, o, blurred)
    }
    val border = o.background != WidgetBackground.Transparent
    Box(
        GlanceModifier.fillMaxSize()
            .then(if (clips) GlanceModifier.cornerRadius(Radius) else GlanceModifier)
            .background(ImageProvider(card), ContentScale.FillBounds)
            .then(if (onClick != null) GlanceModifier.clickable(onClick, rippleOverride = R.drawable.widget_ripple_card) else GlanceModifier),
    ) {
        if (clips && border) Box(GlanceModifier.fillMaxSize().background(ImageProvider(R.drawable.widget_border), ContentScale.FillBounds)) {}
        content()
    }
}

@Composable
private fun CoverImage(m: WidgetModel, side: Dp, radius: Dp, onClick: Action) {
    val mod = GlanceModifier.size(side).then(if (clips) GlanceModifier.cornerRadius(radius) else GlanceModifier).clickable(onClick)
    if (m.cover != null) {
        val picture = androidx.compose.runtime.remember(m.cover, radius, side, clips) { if (clips) m.cover else rounded(m.cover, radius.value / side.value) }
        Image(ImageProvider(picture), "Cover", mod, contentScale = ContentScale.Crop)
    } else {
        // The app's placeholder: the disc on the cover card colour.
        Box(mod.background(ColorProvider(Color(0xFF1E1E24))), contentAlignment = Alignment.Center) {
            Image(ImageProvider(R.drawable.ic_disc_3), null, GlanceModifier.size(side * 0.36f), colorFilter = ColorFilter.tint(Faint))
        }
    }
}

/** A square crop of [src] with round corners ([frac] of its side), for Android before 12. */
private fun rounded(src: Bitmap, frac: Float): Bitmap {
    val s = minOf(src.width, src.height)
    val out = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888)
    val c = Canvas(out)
    val p = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        shader = android.graphics.BitmapShader(src, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
            setLocalMatrix(android.graphics.Matrix().apply { setTranslate(-(src.width - s) / 2f, -(src.height - s) / 2f) })
        }
    }
    c.drawRoundRect(RectF(0f, 0f, s.toFloat(), s.toFloat()), s * frac, s * frac, p)
    return out
}

@Composable
private fun PlayButton(playing: Boolean, side: Dp, enabled: Boolean = true) {
    val discColour = LocalLook.current.playDisc
    Box(
        GlanceModifier.size(side).background(if (discColour == null) ImageProvider(R.drawable.widget_play_bg) else ImageProvider(androidx.compose.runtime.remember(discColour) { disc(discColour) }), ContentScale.FillBounds)
            .then(if (clips) GlanceModifier.cornerRadius(side / 2) else GlanceModifier)
            .clickable(WidgetActions.run(WidgetActions.TOGGLE), rippleOverride = R.drawable.widget_ripple_oval)
            .semantics { contentDescription = if (playing) "Pause" else "Play" },
        contentAlignment = Alignment.Center,
    ) {
        Image(
            ImageProvider(if (playing) R.drawable.ic_pause_filled else R.drawable.ic_play_filled), null,
            GlanceModifier.size(side * 0.42f), colorFilter = ColorFilter.tint(ColorProvider(Color(0xFF0B0B0E).copy(alpha = if (enabled) 1f else 0.5f))),
        )
    }
}

@Composable
private fun IconButton(icon: Int, label: String, cmd: String?, side: Dp = 38.dp, enabled: Boolean = true, faint: Boolean = false) {
    Box(
        GlanceModifier.size(side)
            .then(if (clips) GlanceModifier.cornerRadius(side / 2) else GlanceModifier)
            .then(if (enabled && cmd != null) GlanceModifier.clickable(WidgetActions.run(cmd), rippleOverride = R.drawable.widget_ripple_oval) else GlanceModifier)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        val look = LocalLook.current
        val on = if (look.glyph === White) White else look.glyph
        val off = if (look.glyph === White) ColorProvider(Color.White.copy(alpha = 0.3f)) else ColorProvider(Color(WidgetColours.buttons(look.o, look.accent)!!).copy(alpha = 0.3f))
        if (faint && enabled) {
            // RemoteViews drop a tint colour's alpha (both states drew full white on the launcher): the image's
            // own alpha makes it faint.
            Image(ImageProvider(icon), null, 0.3f, GlanceModifier.size(side * 0.52f), colorFilter = ColorFilter.tint(on))
        } else {
            Image(ImageProvider(icon), null, GlanceModifier.size(side * 0.52f), colorFilter = ColorFilter.tint(if (enabled) on else off))
        }
    }
}

@Composable
private fun Controls(v: WidgetView.Song?, play: Dp, small: Dp, dim: Boolean = false, shuffle: Boolean = false) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton(R.drawable.ic_skip_back_filled, "Previous", WidgetActions.PREVIOUS, small, enabled = !dim)
        Spacer(GlanceModifier.width(4.dp))
        PlayButton(v?.playing == true, play)
        Spacer(GlanceModifier.width(4.dp))
        IconButton(R.drawable.ic_skip_forward_filled, "Next", WidgetActions.NEXT, small, enabled = !dim)
        val o = LocalLook.current.o
        if (v != null && v.showHeart && o.heart) {
            Spacer(GlanceModifier.width(2.dp))
            IconButton(if (v.liked) R.drawable.ic_heart_filled else R.drawable.ic_heart, if (v.liked) "Unlike" else "Like", WidgetActions.HEART, small)
        }
        if (v != null && shuffle && o.shuffle) {
            Spacer(GlanceModifier.width(2.dp))
            // Off: faint, like the app's shuffle button.
            IconButton(R.drawable.ic_shuffle, if (v.shuffle) "Shuffle on" else "Shuffle off", WidgetActions.SHUFFLE, small, enabled = true, faint = !v.shuffle)
        }
    }
}

private fun style(size: TextUnit, color: ColorProvider = White, bold: Boolean = false) =
    TextStyle(color = color, fontSize = size, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)

/** [size] at this widget's text size (1.6.6 §7: 0.9 / 1 / 1.15). */
@Composable
private fun sized(size: TextUnit): TextUnit {
    val k = LocalLook.current.scale
    return if (k == 1f) size else (size.value * k).sp
}

@Composable
private fun SmallSong(m: WidgetModel, v: WidgetView.Song) {
    val o = LocalLook.current.o
    if (o.background != WidgetBackground.Cover) return SmallOnCard(m, v)
    val ctx = LocalContext.current
    val open = WidgetActions.openPlayer(ctx)
    Box(GlanceModifier.fillMaxSize().then(if (clips) GlanceModifier.cornerRadius(Radius) else GlanceModifier).background(ColorProvider(Color(0xFF14141A)))) {
        // The cover fills the widget.
        if (m.cover != null) {
            Image(ImageProvider(if (clips) m.cover else rounded(m.cover, Radius.value / LocalSize.current.width.value)), "Cover",
                GlanceModifier.fillMaxSize().clickable(open, rippleOverride = R.drawable.widget_ripple_card), contentScale = ContentScale.Crop)
        } else {
            Card(m, open) {
                Box(GlanceModifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Image(ImageProvider(R.drawable.ic_disc_3), null, GlanceModifier.size(40.dp), colorFilter = ColorFilter.tint(Faint))
                }
            }
        }
        // A dark fade at the bottom with the title and the round play button.
        Column(GlanceModifier.fillMaxSize()) {
            Spacer(GlanceModifier.defaultWeight())
            Box(GlanceModifier.fillMaxWidth().height(76.dp).background(smallFade(o), ContentScale.FillBounds)) {
                SmallBottomRow(v, open)
            }
        }
        if (clips) Box(GlanceModifier.fillMaxSize().background(ImageProvider(R.drawable.widget_border), ContentScale.FillBounds)) {}
    }
}

/** The Small size's title (unless turned off: the play button alone, at the end) and play button. */
@Composable
private fun SmallBottomRow(v: WidgetView.Song, open: Action) {
    val o = LocalLook.current.o
    Row(GlanceModifier.fillMaxSize().padding(start = 12.dp, end = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.Bottom) {
        if (o.title) {
            Text(v.song.title, GlanceModifier.defaultWeight().padding(bottom = 12.dp).clickable(open, rippleOverride = R.drawable.widget_ripple_card), style = style(sized(14.sp), bold = true), maxLines = 1)
        } else {
            Spacer(GlanceModifier.defaultWeight())
        }
        PlayButton(v.playing, 46.dp)
    }
}

/**
 * The Small size on a card (1.6.6 §7: Blurred cover, Dark, Black, Transparent): the cover as a round tile on the
 * card, the title and the play button below it (Transparent keeps the bottom fade under them).
 */
@Composable
private fun SmallOnCard(m: WidgetModel, v: WidgetView.Song) {
    val ctx = LocalContext.current
    val open = WidgetActions.openPlayer(ctx)
    val o = LocalLook.current.o
    val size = LocalSize.current
    val side = minOf(size.width, size.height) - 24.dp - 54.dp
    Card(m, open) {
        Column(GlanceModifier.fillMaxSize()) {
            Row(GlanceModifier.fillMaxWidth().padding(start = 12.dp, top = 12.dp)) {
                CoverImage(m, side.coerceAtLeast(32.dp), 14.dp, open)
            }
            Spacer(GlanceModifier.defaultWeight())
            // Before Android 12 the launcher doesn't round the widget: the fade gets the card's bottom corners itself.
            val fade = when {
                o.background != WidgetBackground.Transparent -> null
                clips -> smallFade(o)
                else -> ImageProvider(roundedSmallFade(o, size.width, 62.dp, ctx.resources.displayMetrics.density))
            }
            Box(GlanceModifier.fillMaxWidth().height(62.dp).then(if (fade != null) GlanceModifier.background(fade, ContentScale.FillBounds) else GlanceModifier)) {
                SmallBottomRow(v, open)
            }
        }
    }
}

@Composable
private fun WideSong(m: WidgetModel, v: WidgetView.Song) {
    val ctx = LocalContext.current
    val open = WidgetActions.openPlayer(ctx)
    val h = LocalSize.current.height
    val o = LocalLook.current.o
    // Heart and shuffle both shown: the small buttons a little smaller, so the title keeps its room.
    // (Four of them and the play button still fit where launchers have narrow cells.)
    val side = minOf(62.dp, h - 14.dp)
    val small = if (o.shuffle && o.heart && v.showHeart)
        ((LocalSize.current.width - 16.dp - side - 44.dp - 12.dp) / 4).coerceIn(28.dp, 32.dp) else 36.dp
    Card(m, null) {
        Row(GlanceModifier.fillMaxSize().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            CoverImage(m, side, 14.dp, open)
            Column(GlanceModifier.defaultWeight().padding(start = 10.dp, end = 4.dp).clickable(open).textFade()) {
                Text(v.song.title, style = style(sized(15.sp), bold = true), maxLines = 1)
                Text(v.song.artist.orEmpty(), style = style(sized(13.sp), Soft), maxLines = 1)
            }
            Controls(v, 44.dp, small, shuffle = true)
        }
    }
}

@Composable
private fun LargeSong(m: WidgetModel, v: WidgetView.Song) {
    val ctx = LocalContext.current
    val open = WidgetActions.openPlayer(ctx)
    val size = LocalSize.current
    val o = LocalLook.current.o
    val upNext = v.next != null && o.upNext
    // What the buttons need beside the cover: the small ones 28 to 36 dp each, the play button's 44 and the gaps
    // (see Controls). In a narrow widget the cover gives way, so that no button is cut off.
    val heart = o.heart && v.showHeart
    val smalls = 2 + (if (heart) 1 else 0) + (if (o.shuffle) 1 else 0)
    val others = 44.dp + 8.dp + 2.dp * (smalls - 2)
    val beside = size.width - 24.dp - 12.dp
    val coverSide = minOf(150.dp, size.height - 24.dp - (if (upNext) 22.dp else 0.dp), size.width * 0.45f)
        .coerceAtMost(beside - others - 28.dp * smalls)
    Card(m, null) {
        Column(GlanceModifier.fillMaxSize().padding(12.dp)) {
            Row(GlanceModifier.fillMaxWidth().defaultWeight(), verticalAlignment = Alignment.CenterVertically) {
                CoverImage(m, coverSide, 16.dp, open)
                Column(GlanceModifier.defaultWeight().fillMaxHeight().padding(start = 12.dp)) {
                    Column(GlanceModifier.fillMaxWidth().clickable(open).textFade()) {
                        Text(v.song.title, style = style(sized(16.sp), bold = true), maxLines = 1)
                        Text(v.song.artist.orEmpty(), style = style(sized(13.sp), Soft), maxLines = 1)
                        if (o.upNext) Text(v.song.album.orEmpty(), style = style(sized(12.sp), Faint), maxLines = 1)
                    }
                    Spacer(GlanceModifier.defaultWeight())
                    if (o.time) {
                        val at = m.positionNow(v)
                        val frac = if (v.durationMs > 0) (at.toFloat() / v.durationMs).coerceIn(0f, 1f) else 0f
                        LinearProgressIndicator(frac, GlanceModifier.fillMaxWidth().height(3.dp), color = White, backgroundColor = ColorProvider(Color.White.copy(alpha = 0.22f)))
                        Row(GlanceModifier.fillMaxWidth().padding(top = 2.dp).textFade()) {
                            if (v.playing) {
                                // Counted up by the launcher (1.6.6 §1.5 a): the position before stood still
                                // at the last play/pause or song change.
                                val views = android.widget.RemoteViews(ctx.packageName, R.layout.widget_elapsed)
                                views.setChronometer(R.id.widget_elapsed, WidgetRules.chronometerBase(at, android.os.SystemClock.elapsedRealtime()), null, true)
                                // In a box: by itself it takes the whole line, and the total had no room.
                                Box(GlanceModifier.defaultWeight()) { androidx.glance.appwidget.AndroidRemoteViews(views) }
                            } else {
                                Text(time(at), style = style(sized(11.sp), Faint))
                                Spacer(GlanceModifier.defaultWeight())
                            }
                            Text(time(v.durationMs), style = style(sized(11.sp), Faint))
                        }
                        Spacer(GlanceModifier.height(2.dp))
                    }
                    // The small buttons share the room beside the cover.
                    val small = ((beside - coverSide - others) / smalls).coerceIn(28.dp, 36.dp)
                    Controls(v, 44.dp, small, shuffle = true)
                }
            }
            if (upNext) {
                Text("Up next: ${v.next?.title.orEmpty()}", GlanceModifier.padding(top = 6.dp, start = 2.dp).clickable(open).textFade(), style = style(sized(12.sp), Faint), maxLines = 1)
            }
        }
    }
}

/** "1:05", "12:40", "1:02:03". */
fun time(ms: Long): String {
    val s = (ms / 1000).coerceAtLeast(0)
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, (s / 60) % 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}

@Composable
private fun LogoTile(side: Dp) {
    Box(
        GlanceModifier.size(side).then(if (clips) GlanceModifier.cornerRadius(side * 0.22f) else GlanceModifier).background(ColorProvider(Color(0xFF2A2A31))),
        contentAlignment = Alignment.Center,
    ) {
        Image(ImageProvider(R.drawable.ic_logo_monochrome), "Rimelight", GlanceModifier.size(side * 1.15f), colorFilter = ColorFilter.tint(White))
    }
}

@Composable
private fun OpenButton() {
    val ctx = LocalContext.current
    Box(
        GlanceModifier.height(36.dp).width(84.dp).background(ImageProvider(R.drawable.widget_pill_bg), ContentScale.FillBounds)
            .clickable(WidgetActions.openApp(ctx)),
        contentAlignment = Alignment.Center,
    ) {
        Text("Open", style = style(14.sp, ColorProvider(Color(0xFF0B0B0E)), bold = true))
    }
}

/** Nothing saved yet, or signed out: the logo on a dark grey tile. */
@Composable
private fun Placeholder(kind: WidgetSize, signedOut: Boolean) {
    val ctx = LocalContext.current
    val line = if (signedOut) "Open Rimelight to sign in" else "Tap play for recently played"
    Card(null, if (signedOut) WidgetActions.openApp(ctx) else null) {
        when (kind) {
            WidgetSize.Small -> Column(GlanceModifier.fillMaxSize().padding(12.dp)) {
                LogoTile(48.dp)
                Spacer(GlanceModifier.defaultWeight())
                Text("Rimelight", style = style(15.sp, bold = true), maxLines = 1)
                Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
                    Text(line, GlanceModifier.defaultWeight(), style = style(12.sp, Soft), maxLines = 2)
                    if (signedOut) Spacer(GlanceModifier.width(0.dp)) else PlayButton(false, 44.dp)
                }
            }
            WidgetSize.Wide -> Row(GlanceModifier.fillMaxSize().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                LogoTile(minOf(62.dp, LocalSize.current.height - 14.dp))
                Column(GlanceModifier.defaultWeight().padding(start = 10.dp, end = 4.dp)) {
                    Text("Rimelight", style = style(15.sp, bold = true), maxLines = 1)
                    Text(line, style = style(13.sp, Soft), maxLines = 1)
                }
                if (signedOut) OpenButton() else Controls(null, 44.dp, 36.dp, dim = true)
            }
            WidgetSize.Large -> Row(GlanceModifier.fillMaxSize().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                LogoTile(minOf(110.dp, LocalSize.current.height - 24.dp))
                Column(GlanceModifier.defaultWeight().padding(start = 14.dp)) {
                    Text("Rimelight", style = style(16.sp, bold = true), maxLines = 1)
                    Text(line, style = style(13.sp, Soft), maxLines = 2)
                    Spacer(GlanceModifier.height(10.dp))
                    if (signedOut) OpenButton() else Controls(null, 44.dp, 36.dp, dim = true)
                }
            }
        }
    }
}
