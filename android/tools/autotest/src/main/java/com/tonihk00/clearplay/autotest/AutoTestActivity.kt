package com.tonihk00.clearplay.autotest

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.support.v4.media.MediaBrowserCompat
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaControllerCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Log
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * A fake Android Auto: connects to Rimelight's media browser service the way Auto does (legacy
 * MediaBrowserCompat with Auto's root hints) and runs one scenario. Every step is one JSON line
 * in <external files>/autotest.jsonl (and logcat, tag RimelightAutotest); the last line is
 * {"step":"done"}. tools/autotest/run_auto.py starts it and checks the lines.
 *
 *   adb shell am start -n <pkg>/com.tonihk00.clearplay.autotest.AutoTestActivity \
 *       --es scenario full --es target com.tonihk00.clearplay.debug [--es query Cold] …
 */
class AutoTestActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val view = TextView(this).apply { text = "Running…" }
        setContentView(view)
        val args = intent.extras ?: Bundle()
        Thread {
            val s = Script(applicationContext, args)
            try { s.run() } catch (e: Throwable) { s.log("crash", "error" to e.toString()) }
            s.log("done")
            runOnUiThread { view.text = "Done" }
        }.start()
    }
}

private const val TAG = "RimelightAutotest"
private const val SERVICE = "com.tonihk00.clearplay.player.PlaybackService"

class Script(private val ctx: Context, private val args: Bundle) {
    private val target = args.getString("target") ?: "com.tonihk00.clearplay.debug"
    private val out = File(ctx.getExternalFilesDir(null), "autotest.jsonl").also { it.writeText("") }
    private val thread = HandlerThread("browser").apply { start() }
    private val handler = Handler(thread.looper)
    private var browser: MediaBrowserCompat? = null
    private var controller: MediaControllerCompat? = null

    /** Every playback state seen (state, error code/message), and metadata ids, since the last reset. */
    private val states = ArrayList<JSONObject>()
    private val errors = ArrayList<String>()
    /** Queue updates the session sent (the radio scenario waits for one after its request). */
    @Volatile private var queueUpdates = 0

    fun log(step: String, vararg kv: Pair<String, Any?>) {
        val o = JSONObject().put("step", step).put("t", SystemClock.elapsedRealtime())
        kv.forEach { (k, v) -> o.put(k, v ?: JSONObject.NULL) }
        synchronized(out) { out.appendText(o.toString() + "\n") }
        Log.i(TAG, o.toString())
    }

    fun run() {
        when (args.getString("scenario") ?: "full") {
            "full" -> full()
            "denied" -> denied()
            "covers" -> covers()
            "recent" -> recent()
            "offline" -> offline()
            "signedout" -> signedOut()
            "coldstart" -> coldStart()
            "library" -> library()
            "error" -> playError()
            "homewatch" -> homeWatch()
            "queuetitle" -> queueTitle()
            "playlist" -> playlist()
            "now" -> now()
            "gapless" -> gapless()
            "radio" -> radio()
            else -> log("unknown-scenario")
        }
        handler.post { browser?.disconnect() }
    }

    // ------------------------------------------------------------------ helpers

    /** Android Auto's root hints: 4 tabs, browsable only, recent when asked. */
    private fun hints(recent: Boolean = false) = Bundle().apply {
        putInt("androidx.media.MediaBrowserCompat.Extras.KEY_ROOT_CHILDREN_LIMIT", 4)
        putInt("androidx.media.MediaBrowserCompat.Extras.KEY_ROOT_CHILDREN_SUPPORTED_FLAGS", MediaBrowserCompat.MediaItem.FLAG_BROWSABLE)
        putInt("android.media.extras.MEDIA_ART_SIZE_HINT_PIXELS", 300)
        if (recent) putBoolean("android.service.media.extra.RECENT", true)
    }

    /** Connects; returns the root id (null when the connection failed). */
    private fun connect(recent: Boolean = false): String? {
        val latch = CountDownLatch(1)
        var ok = false
        val t0 = SystemClock.elapsedRealtime()
        handler.post {
            val b = MediaBrowserCompat(ctx, ComponentName(target, SERVICE), object : MediaBrowserCompat.ConnectionCallback() {
                override fun onConnected() { ok = true; latch.countDown() }
                override fun onConnectionFailed() { latch.countDown() }
                override fun onConnectionSuspended() { latch.countDown() }
            }, hints(recent))
            browser = b
            b.connect()
        }
        latch.await(20, TimeUnit.SECONDS)
        val ms = SystemClock.elapsedRealtime() - t0
        val b = browser
        if (!ok || b == null) { log("connect", "ok" to false, "ms" to ms); return null }
        val root = b.root
        val extras = b.extras
        val c = MediaControllerCompat(ctx, b.sessionToken)
        controller = c
        handler.post {
            c.registerCallback(object : MediaControllerCompat.Callback() {
                override fun onQueueChanged(queue: MutableList<MediaSessionCompat.QueueItem>?) { queueUpdates++ }
                override fun onPlaybackStateChanged(state: PlaybackStateCompat?) {
                    state ?: return
                    synchronized(states) {
                        states += JSONObject().put("state", state.state).put("code", state.errorCode).put("msg", state.errorMessage?.toString() ?: JSONObject.NULL)
                        state.errorMessage?.let { errors += it.toString() }
                    }
                }
            }, handler)
        }
        log(
            "connect", "ok" to true, "ms" to ms, "root" to root,
            "searchSupported" to extras?.getBoolean("android.media.browse.SEARCH_SUPPORTED"),
            "state" to c.playbackState?.state, "error" to c.playbackState?.errorMessage?.toString(),
        )
        return root
    }

    class Children(val items: List<MediaBrowserCompat.MediaItem>?, val ms: Long, val error: Boolean)

    private fun children(id: String, timeoutS: Long = 30): Children {
        val latch = CountDownLatch(1)
        var items: List<MediaBrowserCompat.MediaItem>? = null
        var error = false
        val t0 = SystemClock.elapsedRealtime()
        val cb = object : MediaBrowserCompat.SubscriptionCallback() {
            override fun onChildrenLoaded(parentId: String, children: MutableList<MediaBrowserCompat.MediaItem>) {
                if (latch.count == 0L) return
                items = children.toList(); latch.countDown()
            }
            override fun onError(parentId: String) { error = true; latch.countDown() }
        }
        handler.post { browser?.subscribe(id, cb) }
        val arrived = latch.await(timeoutS, TimeUnit.SECONDS)
        val ms = SystemClock.elapsedRealtime() - t0
        handler.post { runCatching { browser?.unsubscribe(id, cb) } }
        return Children(items, ms, error || !arrived)
    }

    private fun describe(i: MediaBrowserCompat.MediaItem) = JSONObject()
        .put("id", i.mediaId)
        .put("title", i.description.title?.toString())
        .put("subtitle", i.description.subtitle?.toString() ?: JSONObject.NULL)
        .put("browsable", i.isBrowsable).put("playable", i.isPlayable)
        .put("icon", i.description.iconUri?.toString() ?: JSONObject.NULL)
        .put("group", i.description.extras?.getString("android.media.browse.CONTENT_STYLE_GROUP_TITLE_HINT") ?: JSONObject.NULL)
        .put("browsableStyle", i.description.extras?.getInt("android.media.browse.CONTENT_STYLE_BROWSABLE_HINT", -1) ?: -1)

    private fun listStep(step: String, id: String, keep: Int = 12): Children {
        val c = children(id)
        log(
            step, "parent" to id, "ok" to !c.error, "ms" to c.ms, "count" to (c.items?.size ?: -1),
            "items" to JSONArray((c.items ?: emptyList()).take(keep).map(::describe)),
            "last" to c.items?.lastOrNull()?.let(::describe),
            "state" to controller?.playbackState?.state, "error" to controller?.playbackState?.errorMessage?.toString(),
        )
        return c
    }

    private fun waitFor(timeoutMs: Long, cond: () -> Boolean): Boolean {
        val end = SystemClock.elapsedRealtime() + timeoutMs
        while (SystemClock.elapsedRealtime() < end) { if (cond()) return true; Thread.sleep(100) }
        return cond()
    }

    private fun nowPlaying(): JSONObject {
        val c = controller ?: return JSONObject()
        val q = c.queue.orEmpty()
        val active = c.playbackState?.activeQueueItemId
        val idx = q.indexOfFirst { it.queueId == active }
        return JSONObject()
            .put("state", c.playbackState?.state ?: JSONObject.NULL)
            .put("mediaId", c.metadata?.getString(MediaMetadataCompat.METADATA_KEY_MEDIA_ID) ?: JSONObject.NULL)
            .put("title", c.metadata?.getString(MediaMetadataCompat.METADATA_KEY_TITLE) ?: JSONObject.NULL)
            .put("album", c.metadata?.getString(MediaMetadataCompat.METADATA_KEY_ALBUM) ?: JSONObject.NULL)
            .put("art", c.metadata?.getString(MediaMetadataCompat.METADATA_KEY_ALBUM_ART_URI) ?: c.metadata?.getString(MediaMetadataCompat.METADATA_KEY_DISPLAY_ICON_URI) ?: JSONObject.NULL)
            .put("queueSize", q.size).put("index", idx)
            .put("queueTitle", c.queueTitle?.toString() ?: JSONObject.NULL)
            .put("queueIds", JSONArray(q.take(5).map { it.description.mediaId }))
            .put("shuffle", c.shuffleMode)
    }

    /** playFromMediaId, then waits until [expectId] is current (or 15 s). */
    private fun playId(step: String, id: String, expectId: String?) {
        synchronized(states) { states.clear(); errors.clear() }
        controller?.transportControls?.playFromMediaId(id, null)
        val ok = waitFor(15_000) {
            val np = nowPlaying()
            np.optString("mediaId") == (expectId ?: np.optString("mediaId")) && np.optInt("queueSize") > 0 &&
                (np.optInt("state") == PlaybackStateCompat.STATE_PLAYING || np.optInt("state") == PlaybackStateCompat.STATE_BUFFERING)
        }
        log(step, "request" to id, "expect" to expectId, "ok" to ok, "now" to nowPlaying(), "errors" to JSONArray(synchronized(states) { errors.toList() }))
    }

    private fun playSearch(step: String, query: String) {
        synchronized(states) { states.clear(); errors.clear() }
        val before = nowPlaying().optString("mediaId")
        controller?.transportControls?.playFromSearch(query, Bundle())
        waitFor(12_000) { synchronized(states) { errors.isNotEmpty() } || nowPlaying().optString("mediaId") != before }
        Thread.sleep(1_500)
        log(step, "query" to query, "before" to before, "now" to nowPlaying(), "errors" to JSONArray(synchronized(states) { errors.toList() }))
    }

    private fun search(query: String): List<MediaBrowserCompat.MediaItem>? {
        val latch = CountDownLatch(1)
        var found: List<MediaBrowserCompat.MediaItem>? = null
        val t0 = SystemClock.elapsedRealtime()
        handler.post {
            browser?.search(query, null, object : MediaBrowserCompat.SearchCallback() {
                override fun onSearchResult(q: String, extras: Bundle?, items: MutableList<MediaBrowserCompat.MediaItem>) { found = items.toList(); latch.countDown() }
                override fun onError(q: String, extras: Bundle?) { latch.countDown() }
            })
        }
        latch.await(30, TimeUnit.SECONDS)
        log("search", "query" to query, "ms" to (SystemClock.elapsedRealtime() - t0), "count" to (found?.size ?: -1), "items" to JSONArray(found.orEmpty().take(45).map(::describe)))
        return found
    }

    private fun readCover(uri: String): JSONObject {
        val o = JSONObject().put("uri", uri)
        try {
            ctx.contentResolver.openInputStream(Uri.parse(uri)).use { s ->
                val head = ByteArray(3)
                val n = s!!.read(head)
                var size = n.toLong()
                val buf = ByteArray(8192)
                while (true) { val r = s.read(buf); if (r < 0) break; size += r }
                o.put("ok", true).put("jpeg", n == 3 && head[0] == 0xFF.toByte() && head[1] == 0xD8.toByte()).put("bytes", size)
            }
        } catch (e: Exception) {
            o.put("ok", false).put("error", e.javaClass.simpleName + ": " + e.message)
        }
        return o
    }

    // ------------------------------------------------------------------ scenarios

    private fun full() {
        connect() ?: return
        val tabs = listStep("root", "root").items.orEmpty()
        for (t in tabs) listStep("tab", t.mediaId!!)
        listStep("home-list", "list/newest", keep = 3)
        // A big library comes as letter folders: the albums / artists of the first one.
        val albums = firstRows(listStep("albums-az", "lib/albums", keep = 5).items.orEmpty())
        val artists = firstRows(listStep("artists-az", "lib/artists", keep = 5).items.orEmpty())
        artists.firstOrNull { it.description.subtitle?.toString()?.startsWith("0 ") == false }?.let { listStep("artist", it.mediaId!!, keep = 5) }
        listStep("favourites", "fav", keep = 3)
        val playlists = children("tab/playlists").items.orEmpty()
        playlists.firstOrNull { it.description.title.toString() == (args.getString("playlist") ?: "Big Playlist 10000") }?.let { listStep("playlist", it.mediaId!!, keep = 3) }

        // An album with at least 3 songs: play its third song.
        val albumName = args.getString("album")
        val album = albums.firstOrNull { albumName != null && it.description.title.toString() == albumName }
            ?: albums.asSequence().filter { it.description.iconUri?.scheme == "content" }.take(50)
                .firstOrNull { (children(it.mediaId!!).items?.size ?: 0) >= 4 }
        if (album != null) {
            val songs = listStep("album", album.mediaId!!, keep = 5).items.orEmpty()
            val third = songs.filter { it.isPlayable && it.mediaId!!.startsWith("song/") }.getOrNull(2)
            log("album-songs", "album" to album.mediaId, "count" to songs.size, "songIds" to JSONArray(songs.filter { it.mediaId!!.startsWith("song/") }.map { it.mediaId!!.substringAfterLast('/') }))
            if (third != null) playId("play-third", third.mediaId!!, Uri.decode(third.mediaId!!.substringAfterLast('/')))
        }
        // A search result song: its album from that song.
        val found = search(args.getString("query") ?: "Cold").orEmpty()
        found.firstOrNull { it.mediaId!!.startsWith("song/search-album/") }?.let {
            val songId = Uri.decode(it.mediaId!!.substringAfterLast('/'))
            playId("play-search-song", it.mediaId!!, songId)
        }
        // Voice.
        playSearch("voice-graduation", args.getString("voice") ?: "Graduation")
        playSearch("voice-empty", "")
        playSearch("voice-nonsense", "zzqx qwvj nonsense")
        // Transport controls.
        controller?.transportControls?.pause()
        val paused = waitFor(5_000) { controller?.playbackState?.state == PlaybackStateCompat.STATE_PAUSED }
        controller?.transportControls?.play()
        val played = waitFor(10_000) { controller?.playbackState?.state == PlaybackStateCompat.STATE_PLAYING || controller?.playbackState?.state == PlaybackStateCompat.STATE_BUFFERING }
        log("transport", "paused" to paused, "played" to played, "now" to nowPlaying())
        controller?.transportControls?.pause()
        // Covers of what was shown, as Android Auto would read them.
        val art = (albums.take(2) + found.take(1)).mapNotNull { it.description.iconUri?.toString() }
        log("covers", "results" to JSONArray(art.map(::readCover)))
    }

    private fun denied() {
        val root = connect() ?: return
        listStep("root", root)
        listStep("album", "lib/albums")
        val found = search("Cold")
        log("search-denied", "count" to (found?.size ?: -1))
        val before = nowPlaying()
        controller?.transportControls?.play()
        val played = waitFor(5_000) { controller?.playbackState?.state == PlaybackStateCompat.STATE_PLAYING }
        controller?.transportControls?.pause()
        val paused = waitFor(5_000) { controller?.playbackState?.state == PlaybackStateCompat.STATE_PAUSED }
        controller?.transportControls?.playFromMediaId("shuffle", null)
        Thread.sleep(3_000)
        log("transport-denied", "before" to before, "playWorked" to played, "pauseWorked" to paused, "after" to nowPlaying(),
            "actions" to (controller?.playbackState?.actions ?: -1L))
    }

    private fun covers() {
        connect() ?: return
        val uris = args.getString("uris")?.split(' ')?.filter { it.isNotBlank() }.orEmpty()
        log("covers", "results" to JSONArray(uris.map(::readCover)))
    }

    private fun recent() {
        val root = connect(recent = true) ?: return
        listStep("recent", root)
    }

    private fun offline() {
        connect() ?: return
        listStep("home", "tab/home")
        listStep("library", "tab/library")
        val dl = listStep("downloads", "tab/downloads").items.orEmpty()
        dl.firstOrNull()?.let { a ->
            val songs = listStep("dl-album", a.mediaId!!).items.orEmpty().filter { it.mediaId!!.startsWith("song/") }
            songs.firstOrNull()?.let { playId("play-download", it.mediaId!!, Uri.decode(it.mediaId!!.substringAfterLast('/'))) }
        }
        val found = search(args.getString("query") ?: "Cold")
        log("offline-search", "count" to (found?.size ?: -1))
    }

    private fun signedOut() {
        connect() ?: return
        listStep("root-children", "root")
        Thread.sleep(500)
        val s = controller?.playbackState
        log("signedout-state", "state" to s?.state, "code" to s?.errorCode, "message" to s?.errorMessage?.toString())
    }

    private fun coldStart() {
        val t0 = SystemClock.elapsedRealtime()
        connect() ?: return
        listStep("root", "root")
        listStep("home", "tab/home")
        log("coldstart", "totalMs" to (SystemClock.elapsedRealtime() - t0))
    }

    private fun isLetter(i: MediaBrowserCompat.MediaItem) = i.mediaId?.contains("/letter/") == true

    /** [items] themselves, or when they are letter folders the rows of the first folder (as deep as needed). */
    private fun firstRows(items: List<MediaBrowserCompat.MediaItem>): List<MediaBrowserCompat.MediaItem> {
        var rows = items
        while (rows.isNotEmpty() && rows.all(::isLetter)) rows = children(rows.first().mediaId!!).items.orEmpty()
        return rows
    }

    /**
     * Every list under [id]: one "folder" line per list (its count, and for a letter folder the
     * count its row promised), then one "crawl" line with every leaf row counted.
     */
    private fun crawl(name: String, id: String) {
        val leaves = ArrayList<String>()
        var lists = 0
        var largest = 0
        var cut = 0
        var showing = 0
        val t0 = SystemClock.elapsedRealtime()
        fun walk(parent: String, title: String?, promised: Int?) {
            val c = children(parent, timeoutS = 60)
            val items = c.items.orEmpty()
            lists++
            largest = maxOf(largest, items.size)
            val before = leaves.size
            for (i in items) {
                when {
                    isLetter(i) -> walk(i.mediaId!!, i.description.title?.toString(), i.description.subtitle?.toString()?.substringBefore(' ')?.toIntOrNull())
                    i.description.title?.toString()?.startsWith("Showing ") == true -> showing++
                    else -> leaves += i.mediaId!!
                }
            }
            val got = leaves.size - before
            if (promised != null && got != promised) cut++
            log("folder", "list" to name, "parent" to parent, "title" to title, "ok" to !c.error, "count" to items.size, "promised" to promised, "leaves" to got)
        }
        walk(id, null, null)
        log("crawl", "list" to name, "ms" to (SystemClock.elapsedRealtime() - t0), "leaves" to leaves.size, "unique" to leaves.toSet().size,
            "lists" to lists, "largest" to largest, "cut" to cut, "showing" to showing)
    }

    /** The big lists (Albums A–Z, Artists A–Z): first answer timed, then every letter folder crawled. */
    private fun library() {
        connect() ?: return
        listStep("albums-az", "lib/albums", keep = 3)
        listStep("artists-az", "lib/artists", keep = 3)
        crawl("albums", "lib/albums")
        crawl("artists", "lib/artists")
    }

    /**
     * Stays on Home as Android Auto does (subscribed, not reopened) for [args.seconds] (default 150)
     * and logs every list it is sent; tools/autotest/run_auto.py stops the server meanwhile and
     * checks that Home changed without being asked again.
     */
    private fun homeWatch() {
        connect() ?: return
        val seconds = args.getString("seconds")?.toLongOrNull() ?: 150L
        var n = 0
        val cb = object : MediaBrowserCompat.SubscriptionCallback() {
            override fun onChildrenLoaded(parentId: String, children: MutableList<MediaBrowserCompat.MediaItem>) {
                n++
                log("home-update", "n" to n, "count" to children.size, "titles" to JSONArray(children.take(8).map { it.description.title?.toString() }))
            }
            override fun onError(parentId: String) { log("home-error", "n" to n) }
        }
        handler.post { browser?.subscribe("tab/home", cb) }
        log("home-watching", "seconds" to seconds)
        Thread.sleep(seconds * 1000)
        handler.post { runCatching { browser?.unsubscribe("tab/home", cb) } }
        log("home-watch-end", "updates" to n)
    }

    /** What plays and the whole queue as a car sees it (artist – title per entry). */
    /**
     * 1.6.5 §3: plays one album from song 1 to the end (`album`, `songs` = its song ids in order).
     * With `lead` (ms, default 0 = play every song through) it seeks to that much before each
     * song's end, so a boundary is reached quickly; the boundary itself is always played through.
     */
    private fun gapless() {
        connect() ?: return
        val album = args.getString("album") ?: return log("gapless-error", "error" to "no album")
        val songs = args.getString("songs").orEmpty().split(',').filter { it.isNotBlank() }
        val lead = args.getString("lead")?.toLongOrNull() ?: 0L
        playId("gapless-play", "song/album/$album/${Uri.encode(songs.first())}", songs.first())
        for ((i, id) in songs.withIndex()) {
            val current = waitFor(15 * 60_000L) { nowPlaying().optString("mediaId") == id }
            val c = controller
            val dur = c?.metadata?.getLong(MediaMetadataCompat.METADATA_KEY_DURATION) ?: 0L
            log("gapless-song", "i" to i, "id" to id, "current" to current, "duration" to dur, "now" to nowPlaying())
            if (!current) return
            if (lead > 0 && dur > lead + 2_000) {
                Thread.sleep(1_000)
                c?.transportControls?.seekTo(dur - lead)
            }
        }
        // The last song ends: playback stops (or pauses) at the end of the queue, or goes on past the
        // album (a queue the app extends, e.g. with similar music).
        val ended = waitFor(15 * 60_000L) {
            val st = controller?.playbackState?.state
            st == PlaybackStateCompat.STATE_PAUSED || st == PlaybackStateCompat.STATE_STOPPED || st == PlaybackStateCompat.STATE_NONE ||
                nowPlaying().optString("mediaId").let { it.isNotEmpty() && it !in songs }
        }
        log("gapless-end", "ended" to ended, "now" to nowPlaying(), "errors" to JSONArray(synchronized(states) { errors.toList() }))
    }

    /**
     * 1.6.5 §4: walks to an album (`album`, a title) and an artist (`artist`, a name) the way Auto
     * does, plays their "Start radio" rows and logs the queue each one gave.
     */
    private fun radio() {
        connect() ?: return
        fun find(list: String, title: String?): MediaBrowserCompat.MediaItem? {
            val rows = children(list).items.orEmpty()
            rows.firstOrNull { it.description.title?.toString() == title }?.let { return it }
            // Letter folders (big libraries): look inside the one the title starts with.
            val letter = title?.firstOrNull()?.uppercaseChar()?.toString()
            val folder = rows.firstOrNull { isLetter(it) && it.description.title?.toString()?.startsWith(letter ?: "?") == true } ?: return null
            return children(folder.mediaId!!).items.orEmpty().firstOrNull { it.description.title?.toString() == title }
        }
        for ((kind, list, name) in listOf(Triple("album", "lib/albums", args.getString("album")), Triple("artist", "lib/artists", args.getString("artist")))) {
            val item = find(list, name)
            if (item == null) { log("radio-$kind", "found" to false, "name" to name); continue }
            val rows = children(item.mediaId!!).items.orEmpty()
            val radioRow = rows.indexOfFirst { it.mediaId?.startsWith("radio-") == true }
            log("radio-$kind-rows", "id" to item.mediaId, "rows" to JSONArray(rows.take(4).map { describe(it) }), "radioAt" to radioRow)
            if (radioRow < 0) continue
            synchronized(states) { states.clear(); errors.clear() }
            // This radio's own queue: its title, and a queue sent after the request (an earlier radio's
            // "Radio: …" queue may still be there).
            val updates = queueUpdates
            controller?.transportControls?.playFromMediaId(rows[radioRow].mediaId, null)
            val ok = waitFor(30_000) {
                queueUpdates > updates && controller?.queueTitle?.toString() == "Radio: $name" && (controller?.queue?.size ?: 0) > 0
            }
            log("radio-$kind", "found" to true, "ok" to ok, "title" to controller?.queueTitle?.toString(), "now" to nowPlaying(),
                "queue" to JSONArray(controller?.queue.orEmpty().take(10).map { "${it.description.subtitle ?: ""} – ${it.description.title ?: ""}" }),
                "errors" to JSONArray(synchronized(states) { errors.toList() }))
            controller?.transportControls?.pause()
        }
    }

    private fun now() {
        connect() ?: return
        waitFor(3_000) { controller?.queue?.isNotEmpty() == true }
        val q = controller?.queue.orEmpty()
        log("now", "now" to nowPlaying(), "queue" to JSONArray(q.map { "${it.description.subtitle ?: ""} – ${it.description.title ?: ""}" }),
            "ids" to JSONArray(q.map { it.description.mediaId }))
    }

    /** The queue's title (what Android Auto shows above its queue) for an album and Shuffle library. */
    private fun queueTitle() {
        connect() ?: return
        val albums = firstRows(children("lib/albums").items.orEmpty())
        val album = albums.firstOrNull { it.description.title.toString() == (args.getString("album") ?: "") }
            ?: albums.firstOrNull { (children(it.mediaId!!).items?.size ?: 0) >= 3 }
        if (album != null) {
            val songs = children(album.mediaId!!).items.orEmpty().filter { it.isPlayable && it.mediaId!!.startsWith("song/") }
            songs.getOrNull(1)?.let { playId("qt-album-play", it.mediaId!!, Uri.decode(it.mediaId!!.substringAfterLast('/'))) }
            waitFor(5_000) { controller?.queueTitle != null }
            log("qt-album", "album" to album.description.title?.toString(), "title" to controller?.queueTitle?.toString())
        }
        synchronized(states) { states.clear(); errors.clear() }
        controller?.transportControls?.playFromMediaId("shuffle", null)
        waitFor(15_000) { controller?.queueTitle?.toString() == "Shuffle library" }
        log("qt-shuffle", "title" to controller?.queueTitle?.toString(), "now" to nowPlaying())
        controller?.transportControls?.pause()
    }

    /** The playlists as the car lists them; opens the one called [args.list], and with [args.play] plays its first song. */
    private fun playlist() {
        connect() ?: return
        val lists = firstRows(children("tab/playlists").items.orEmpty())
        log("pl-lists", "titles" to JSONArray(lists.map { it.description.title.toString() }))
        val list = lists.firstOrNull { it.description.title.toString() == args.getString("list") } ?: return
        val songs = children(list.mediaId!!).items.orEmpty().filter { it.isPlayable && it.mediaId!!.startsWith("song/") }
        log("pl-songs", "titles" to JSONArray(songs.map { it.description.title.toString() }))
        if (args.getString("play") == null) return
        songs.firstOrNull()?.let { playId("pl-play", it.mediaId!!, Uri.decode(it.mediaId!!.substringAfterLast('/'))) }
        waitFor(5_000) { controller?.queueTitle?.toString() == args.getString("list") }
        log("pl-now", "now" to nowPlaying())
    }

    /** Plays [args.id] (a song the proxy breaks) and collects the error messages the session shows. */
    private fun playError() {
        connect() ?: return
        synchronized(states) { states.clear(); errors.clear() }
        controller?.transportControls?.playFromMediaId(args.getString("id"), null)
        // The player's own error first ("Source error"), then Rimelight retries once and skips with its message.
        waitFor(40_000) { synchronized(states) { errors.any { it.startsWith("Couldn't") } } }
        Thread.sleep(2_000)
        log("play-error", "errors" to JSONArray(synchronized(states) { errors.toList() }), "now" to nowPlaying())
    }
}
