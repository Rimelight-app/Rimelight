package com.tonihk00.clearplay

import android.app.Application
import androidx.core.content.edit
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.disk.DiskCache
import coil3.disk.directory
import coil3.memory.MemoryCache
import coil3.request.crossfade
import com.tonihk00.clearplay.data.AppCovers
import com.tonihk00.clearplay.data.AppSettings
import com.tonihk00.clearplay.data.ConnectionMonitor
import com.tonihk00.clearplay.data.PhoneMusic
import com.tonihk00.clearplay.data.Playable
import com.tonihk00.clearplay.data.Downloads
import com.tonihk00.clearplay.data.flushTo
import com.tonihk00.clearplay.data.ServerStore
import com.tonihk00.clearplay.data.api.OfflineLibrary
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.data.library.EditQueue
import com.tonihk00.clearplay.data.library.LibraryStore
import com.tonihk00.clearplay.data.library.SyncRules
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.player.toSong
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.guava.await

/** Plain constructor-injected app graph; no DI framework. */
class ClearPlayApp : Application(), SingletonImageLoader.Factory {
    val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    lateinit var servers: ServerStore
        private set

    /** Loading until DataStore answers, then logged out or a client for the active server. */
    lateinit var session: StateFlow<Session>
        private set

    val client: SubsonicClient? get() = (session.value as? Session.Active)?.client

    lateinit var player: PlayerConnection
        private set

    /** The queue as last left on this phone (filesDir/queue.json), written by the player service. */
    val queueStore by lazy { com.tonihk00.clearplay.player.QueueStore(filesDir.resolve("queue.json")) }
    /** Each placed widget's look (1.6.6 §7); not in the settings backup. */
    val widgetOptions by lazy { com.tonihk00.clearplay.widget.WidgetOptionsStore(filesDir.resolve("widget-options.json")) }

    /** Shuffle library's refill, attached to the player service's player. */
    val queueFiller by lazy {
        com.tonihk00.clearplay.player.QueueFiller(appScope, { library.value }) { songs ->
            com.tonihk00.clearplay.player.queueItems(songs, client, this)
        }
    }

    /** Keep playing similar music's refill, attached to the player service's player next to [queueFiller]. */
    val similarFiller by lazy {
        com.tonihk00.clearplay.player.SimilarFiller(
            appScope,
            enabled = { settings.state.value.similarMusic },
            source = { similarSource() },
            shuffleLibrary = { queueFiller.endless.value },
        ) { songs -> com.tonihk00.clearplay.player.queueItems(songs, client, this) }
    }

    /** Similar songs come from the server only while it answers: null offline, with music on this phone, or signed out. */
    fun similarSource(): com.tonihk00.clearplay.player.SimilarSource? = client?.takeIf { connection.online.value }

    /** The player service's own player while the service runs (main thread only). */
    @Volatile var servicePlayer: androidx.media3.common.Player? = null

    /** What follows that player and knows its queue's song ids. */
    @Volatile var serviceQueue: com.tonihk00.clearplay.player.QueueWatcher? = null

    /** Continue on other devices. */
    lateinit var handoff: com.tonihk00.clearplay.player.Handoff
        private set

    /** Launcher shortcuts (Shuffle library, Resume, Downloads). */
    val shortcuts by lazy { Shortcuts(this, appScope) { com.tonihk00.clearplay.icon.AppIcon(this).component(appIcon.value) } }

    /**
     * The app icon in use (1.6.6 §8). Shown from the copy in the app's own preferences at once, then
     * read back from PackageManager (the enabled alias wins). Not in the settings backup.
     */
    private val iconPrefs by lazy { getSharedPreferences("app_icon", MODE_PRIVATE) }
    val appIcon: kotlinx.coroutines.flow.MutableStateFlow<com.tonihk00.clearplay.icon.IconPreset> by lazy {
        kotlinx.coroutines.flow.MutableStateFlow(com.tonihk00.clearplay.icon.IconPresets.byId(iconPrefs.getString("id", null)))
    }

    /** Switches the launcher entry to [p] (enable new, disable old; playback goes on), then re-publishes the shortcuts. */
    suspend fun switchAppIcon(p: com.tonihk00.clearplay.icon.IconPreset) {
        kotlinx.coroutines.withContext(Dispatchers.Default) { com.tonihk00.clearplay.icon.AppIcon(this@ClearPlayApp).switchTo(p) }
        appIcon.value = p
        iconPrefs.edit { putString("id", p.id) }
        com.tonihk00.clearplay.widget.WidgetTrace.log("app-icon", "id" to p.id)
        // Widgets whose buttons match the icon (1.6.6 §7) are redrawn; the others aren't.
        com.tonihk00.clearplay.widget.WidgetRepo.redrawMatchingIcon(this)
        shortcuts.republish()
    }

    /**
     * Playback messages from the player service ("Couldn't play …"), shown by the app's toast when
     * the UI is open; dropped when it isn't (no replay).
     */
    val playbackMessages = kotlinx.coroutines.flow.MutableSharedFlow<String>(extraBufferCapacity = 4)

    /** Shortcut actions from MainActivity, waiting for the UI (replayed once to a late collector). */
    val shortcutRequests = kotlinx.coroutines.flow.MutableSharedFlow<String>(replay = 1, extraBufferCapacity = 4)

    /** The home-screen widget's cover or title was tapped: open the full player (replayed once to a late collector). */
    val openPlayerRequests = kotlinx.coroutines.flow.MutableSharedFlow<Unit>(replay = 1, extraBufferCapacity = 1)

    /** Lyrics imported on this phone, and corrections of their timing. */
    val ownLyrics by lazy { com.tonihk00.clearplay.data.OwnLyricsStore(filesDir.resolve("lyrics-own")) }

    /** Likes and ratings: shown at once, kept until the server has them. */
    val edits: EditQueue by lazy { EditQueue(filesDir.resolve("edits.json")) }

    /** Live album covers: created when a place that is switched on first shows an album; closed when all are off. */
    @Volatile private var live: com.tonihk00.clearplay.live.LiveCovers? = null

    fun liveCovers(): com.tonihk00.clearplay.live.LiveCovers =
        live ?: synchronized(this) { live ?: com.tonihk00.clearplay.live.LiveCovers(this).also { live = it } }

    fun liveCoversOrNull() = live

    fun closeLiveCovers() {
        val l = synchronized(this) { live.also { live = null } } ?: return
        l.close()
    }

    lateinit var phone: PhoneMusic
        private set

    /** Server reachability; offline means the library comes from downloads and phone music. */
    val connection: ConnectionMonitor by lazy { ConnectionMonitor(this, appScope) { client } }

    /** What plays now: everything while the server answers, else what is on the phone. */
    @get:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    val playable: StateFlow<Playable> by lazy {
        combine(session, connection.online, downloads.songs, settings.state.map { it.playbackSource }.distinctUntilChanged()) { s, on, dl, source ->
            Playable.of(hasServer = s is Session.Active, online = on, source = source, downloads = dl)
        }.stateIn(appScope, SharingStarted.Eagerly, Playable())
    }

    /**
     * Finished downloads for the Downloads tab: titles and tags as the library has them now, else as they
     * were saved with the file. The cover stays the saved one: it is there without the server.
     */
    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    @get:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    val downloadedSongs: StateFlow<List<com.tonihk00.clearplay.data.api.Song>> by lazy {
        combine(downloads.songs, lastServerUrl, library.flatMapLatest { l -> (l as? AppLibrary)?.stamps("song")?.map { l } ?: flowOf(null) }) { saved, _, l -> saved to l }
            .mapLatest { (saved, l) ->
                val now = l?.songsWithIds(saved.map { it.id }).orEmpty().associateBy { it.id }
                saved.map { s -> withOfflineCover(now[s.id]?.copy(coverArt = s.coverArt, server = s.server) ?: s) }
            }.stateIn(appScope, SharingStarted.Eagerly, emptyList())
    }

    /** This app's downloads plus (if allowed) the phone's own music, laid out like a library. */
    @get:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    val onPhone: StateFlow<OfflineLibrary> by lazy {
        combine(downloads.songs, phone.songs, settings.state.map { it.phoneMusic }.distinctUntilChanged()) { dl, ph, on ->
            OfflineLibrary(dl.map(::withOfflineCover) + (if (on) ph else emptyList()), downloads::savedLyrics)
        }.stateIn(appScope, SharingStarted.Eagerly, OfflineLibrary(emptyList(), downloads::savedLyrics))
    }

    /**
     * What the screens read. Signed in to a server: one [AppLibrary] for as long as that account is in
     * use, whether the server answers or not. With "Use music on this phone": [onPhone].
     */
    @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
    val library: StateFlow<com.tonihk00.clearplay.data.api.MusicLibrary?> by lazy {
        session.flatMapLatest<Session, com.tonihk00.clearplay.data.api.MusicLibrary?> { s ->
            when (s) {
                is Session.Active -> flowOf(libraryOf(s.client))
                Session.Local -> { closeLibrary(); onPhone }
                Session.LoggedOut -> { closeLibrary(); flowOf(null) }
                Session.Loading -> flowOf(null)
            }
        }.stateIn(appScope, SharingStarted.Eagerly, null)
    }

    /** The signed-in account's library (main thread). */
    var appLibrary: AppLibrary? = null
        private set
    /** Accounts signed out of: their stored library is deleted once nothing reads it any more. */
    private val signedOut = HashSet<String>()

    private fun libraryOf(client: SubsonicClient): AppLibrary {
        appLibrary?.let { if (it.account == AppLibrary.accountOf(client)) return it.also { l -> l.use(client) } }
        closeLibrary()
        val file = LibraryStore.fileOf(this, client.server)
        appScope.launch(Dispatchers.IO) { LibraryStore.keepLast(this@ClearPlayApp, file) }
        return AppLibrary(
            client, LibraryStore(this, file), appScope, connection.online, onPhone,
            unmetered = { connection.unmetered.value }, edits = edits, plays = { playable.value }, lost = connection::recheck,
        ).also { appLibrary = it }
    }

    private fun closeLibrary() {
        val l = appLibrary ?: return
        appLibrary = null
        val delete = signedOut.remove(l.account)
        appScope.launch { l.close(delete) }
    }

    /** Signing out of [server], or removing it: its library leaves the phone, and so do lyrics imported for it. */
    fun forgetLibrary(server: com.tonihk00.clearplay.data.api.ServerConfig) {
        val account = "${server.baseUrl}|${server.user}"
        appScope.launch(Dispatchers.IO) { ownLyrics.forget(account) }
        if (appLibrary?.account == account) signedOut += account // closed first, by [library]
        else appScope.launch(Dispatchers.IO) { LibraryStore.delete(this@ClearPlayApp, server) }
    }

    // ---- likes, ratings, listens ----

    fun toggleLike(song: com.tonihk00.clearplay.data.api.Song) = keep(song.id, edits.toggleLike(song))

    fun rate(song: com.tonihk00.clearplay.data.api.Song, stars: Int) = keep(song.id, edits.rate(song, stars))

    private fun keep(id: String, shown: EditQueue.Shown?) {
        if (shown == null) return
        appScope.launch {
            edits.save()
            appLibrary?.edited(id, shown)
            sendWaiting()
        }
    }

    /** Sends what waits for the server, if it answers: listens first, then likes and ratings. */
    suspend fun sendWaiting() {
        val c = client ?: return
        if (!connection.online.value) return
        runCatching { scrobbles.flushTo(c) { p -> appLibrary?.listened(p.id, p.timeMs) } }
        val undone = edits.flush(c.server, object : EditQueue.Sender {
            override suspend fun like(id: String, on: Boolean) = if (on) c.star(id) else c.unstar(id)
            override suspend fun rate(id: String, rating: Int) = c.setRating(id, rating)
        })
        for (u in undone) {
            appLibrary?.edited(u.id, EditQueue.Shown(u.starred, u.rating, 0))
            playbackMessages.tryEmit(if (u.like) "Couldn't save the like" else "Couldn't save the rating")
        }
    }

    lateinit var settings: AppSettings
        private set

    /** Saved server addresses, kept in memory (the player service reads them synchronously). */
    val savedServers: StateFlow<List<com.tonihk00.clearplay.data.api.ServerConfig>> by lazy {
        servers.servers.stateIn(appScope, SharingStarted.Eagerly, emptyList())
    }

    /** Listens not yet sent to the server (offline plays wait here). */
    val scrobbles: com.tonihk00.clearplay.data.ScrobbleQueue by lazy {
        com.tonihk00.clearplay.data.ScrobbleQueue(filesDir.resolve("scrobbles.json"))
    }

    /** Plays of this phone's own music, and of downloads without a server: counted here, for Statistics. */
    val phonePlays by lazy { com.tonihk00.clearplay.data.stats.PhonePlays(filesDir.resolve("phone-plays.json")) }

    /** Statistics snapshots per server account: refreshed online, shown unchanged offline. */
    val stats: com.tonihk00.clearplay.data.stats.StatsRepository by lazy {
        com.tonihk00.clearplay.data.stats.StatsRepository(
            com.tonihk00.clearplay.data.stats.StatsStore(filesDir.resolve("stats")), appScope,
        )
    }

    /** Up to 1.7.3 the first pages of the library's lists were saved in the cache folder; the whole library is in filesDir now. */
    internal fun dropOldPages() { appScope.launch(Dispatchers.IO) { cacheDir.resolve("library").deleteRecursively() } }

    /** Reads every song's play count from the server again, for Statistics and for the library on the phone. */
    fun refreshStats(client: SubsonicClient): kotlinx.coroutines.Deferred<com.tonihk00.clearplay.data.stats.StatsSnapshot> =
        stats.refresh(client.server, library = { listed ->
            val l = appLibrary?.takeIf { it.isStored && it.account == AppLibrary.accountOf(client) }
            if (l == null) listed else l.counted(listed)
        }) { offset -> client.songs(com.tonihk00.clearplay.data.stats.STATS_PAGE, offset) }

    /** Sends queued listens now, if the server answers. */
    fun flushScrobbles() {
        appScope.launch { sendWaiting() }
    }

    @get:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    private val downloadParts by lazy { Downloads.Parts(this) }

    /** Offline downloads; created on first use (the cache folder is locked to one instance). */
    @get:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    val downloads: Downloads by lazy {
        Downloads(this, appScope, downloadParts).also { d ->
            appScope.launch { settings.state.collect { d.setWifiOnly(it.downloadWifiOnly) } }
            appScope.launch { covers.keepThoseOf(d) }
        }
    }

    /** The covers that stay on the phone: those of downloads, and the albums' covers loaded ahead. */
    internal val covers by lazy { AppCovers(this) }

    /** The app is on screen. */
    val onScreen = kotlinx.coroutines.flow.MutableStateFlow(false)

    /** Last server address (kept after sign-out), for covers of downloads made before 1.2. */
    val lastServerUrl: StateFlow<String?> by lazy { servers.lastUrl.stateIn(appScope, SharingStarted.Eagerly, null) }

    /** Downloaded covers are found in the image cache by their server address ("srv:<base>|<id>"). */
    fun withOfflineCover(song: com.tonihk00.clearplay.data.api.Song): com.tonihk00.clearplay.data.api.Song {
        val art = song.coverArt ?: return song
        if (song.isLocal || art.startsWith("srv:")) return song
        val base = song.server ?: lastServerUrl.value ?: client?.server?.baseUrl ?: return song
        return song.copy(coverArt = "srv:$base|$art")
    }

    /** Whether this song plays from its download now (Settings → Playback → Playback source). */
    @androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
    fun playsFromDownload(songId: String): Boolean =
        settings.state.value.playbackSource.useDownload(
            downloaded = downloads.states.value[songId]?.done == true,
            online = connection.online.value,
            hasServer = client != null,
        )

    /** Stream bitrate cap for the current network (Wi-Fi vs mobile data). */
    fun streamBitrate(): Int {
        val s = settings.state.value
        val cm = getSystemService(android.net.ConnectivityManager::class.java)
        val caps = cm?.getNetworkCapabilities(cm.activeNetwork)
        val unmetered = caps?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ?: true
        // Bit-perfect with a USB DAC attached: always the original file.
        if (s.bitPerfect && usbDacConnected()) return 0
        return if (unmetered) s.wifiBitrate else s.mobileBitrate
    }

    fun usbDacConnected(): Boolean =
        getSystemService(android.media.AudioManager::class.java)?.getDevices(android.media.AudioManager.GET_DEVICES_OUTPUTS)
            ?.any { it.type == android.media.AudioDeviceInfo.TYPE_USB_DEVICE || it.type == android.media.AudioDeviceInfo.TYPE_USB_HEADSET } == true

    override fun onCreate() {
        super.onCreate()
        instance = this
        appScope.launch(Dispatchers.IO) { downloadParts } // the first frame needs them, and they take some milliseconds
        com.tonihk00.clearplay.widget.WidgetTrace.init(filesDir) { com.tonihk00.clearplay.widget.WidgetRepo.placed(this) }
        com.tonihk00.clearplay.widget.WidgetTrace.log("process-start")
        servers = ServerStore(this)
        settings = AppSettings(this, appScope, blurDefault = blurDefault())
        session = sessions(servers.active, servers.localMode).stateIn(appScope, SharingStarted.Eagerly, Session.Loading)
        phone = PhoneMusic(this, appScope).also { it.refresh() }
        dropOldPages()
        appScope.launch {
            session.collect {
                if (it is Session.Active) {
                    servers.rememberUrl(it.client.server.baseUrl)
                    // New or switched server: find out right away whether it answers.
                    connection.recheck()
                }
            }
        }
        // Debug builds: say once whether the Baseline Profile was installed and compiled.
        if (applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0) {
            appScope.launch {
                runCatching {
                    // Suspends (never parks a thread): the status may never come (e.g. in tests).
                    val s = kotlinx.coroutines.withTimeoutOrNull(30_000) {
                        androidx.profileinstaller.ProfileVerifier.getCompilationStatusAsync().await()
                    } ?: return@runCatching
                    // ProfileVerifier.CompilationStatus.RESULT_CODE_*: 0 no profile installed, 1 compiled
                    // with the profile, 2 installed and waiting for ART to compile it, 3 compiled with an
                    // older profile, 65536 and up errors (327680: no profile in the APK).
                    android.util.Log.i(
                        "RimelightStartup",
                        "ProfileVerifier status=${s.profileInstallResultCode} compiledWithProfile=${s.isCompiledWithProfile} pendingCompilation=${s.hasProfileEnqueuedForCompilation()}",
                    )
                }
            }
        }
        player = PlayerConnection(this, appScope, { client }, queueFiller, queueStore)
        // The app icon: the enabled alias is the truth (off the main thread, never waited for here).
        appScope.launch(Dispatchers.Default) {
            runCatching { com.tonihk00.clearplay.icon.AppIcon(this@ClearPlayApp).current() }.getOrNull()?.let { p ->
                appIcon.value = p
                if (iconPrefs.getString("id", null) != p.id) iconPrefs.edit { putString("id", p.id) }
            }
        }
        // The home-screen widget: nothing plays yet in this process (1.6.6 §1.5 c).
        com.tonihk00.clearplay.widget.WidgetRepo.processStarted(this)
        // The home-screen widget: signing in or out, going offline (the heart) and likes made in the app.
        appScope.launch {
            kotlinx.coroutines.flow.merge(
                session.map { (it as? Session.Active)?.client?.server?.let { c -> com.tonihk00.clearplay.player.QueueStore.keyOf(c) } ?: it.toString() }.distinctUntilChanged().drop(1).map { },
                connection.online.drop(1).map { },
                edits.shown.drop(1).map { },
            ).collect { com.tonihk00.clearplay.widget.WidgetRepo.request(this@ClearPlayApp, network = true, why = "account-online-likes") }
        }
        handoff = com.tonihk00.clearplay.player.Handoff(
            appScope,
            client = { client },
            online = { connection.online.value },
            enabled = { settings.state.value.syncQueue },
            player = HandoffPlayer(),
            handled = object : com.tonihk00.clearplay.player.Handoff.HandledStore {
                override fun get(key: String) = settings.handledChanged.value[key]
                override fun set(key: String, value: String) { appScope.launch { settings.setHandledChanged(key, value) } }
            },
        )
        savedServers
        // Continue on other devices: look at the server's queue when the app starts, when the
        // account changes and when the server answers again after being unreachable.
        appScope.launch {
            var lastClient: SubsonicClient? = null
            combine(session, connection.online) { s, online -> (s as? Session.Active)?.client to online }
                .collect { (c, online) ->
                    if (c !== lastClient) { handoff.reset(); lastClient = c }
                    if (c != null && online) handoff.look()
                }
        }
        // Shortcuts: Resume names the saved song of the account in use (disabled when none).
        appScope.launch {
            session.collect { s ->
                if (s is Session.Loading) return@collect
                val key = com.tonihk00.clearplay.player.QueueStore.keyOf((s as? Session.Active)?.client)
                val saved = kotlinx.coroutines.withContext(Dispatchers.IO) { queueStore.load() }
                    ?.takeIf { s !is Session.LoggedOut && it.server == key }
                shortcuts.publish(saved?.songs?.getOrNull(saved.index))
            }
        }
        // Listens, likes and ratings made offline go out as soon as the server answers again.
        appScope.launch {
            combine(session, connection.online) { s, online -> (s as? Session.Active)?.client?.takeIf { online } }
                .collect { c -> if (c != null) sendWaiting() }
        }
        // The library on the phone: when to see whether the server has something new (SyncRules).
        appScope.launch {
            var before: Session = Session.Loading
            session.collectLatest { s ->
                // A login just made, or another account: not the one the app was started with. (Noted at once: the
                // next account may come while this one's file is read.)
                val login = before !is Session.Loading
                before = s
                kotlinx.coroutines.withContext(Dispatchers.IO) { edits } // its file is read here
                edits.use((s as? Session.Active)?.client?.server)
                if (login && s is Session.Active) libraryEvent(SyncRules.Event.signIn)
            }
        }
        appScope.launch { connection.online.drop(1).collect { if (it) appLibrary?.sync?.event(SyncRules.Event.serverBack) } }
        appScope.launch { connection.unmetered.collect { if (it) appLibrary?.sync?.networkIsFree() } }
        appScope.launch { covers.loadAhead() }
        // Signed in / server answering: find out once per server whether it takes reportPlayback.
        appScope.launch {
            combine(session, connection.online) { s, online -> (s as? Session.Active)?.client?.takeIf { online } }
                .collect { c -> c?.supportsPlaybackReport() }
        }
        // Back online after being offline: refetch Statistics (if they were ever loaded for this
        // account) so the saved snapshot is replaced without a pull to refresh.
        appScope.launch {
            var offlineFor: com.tonihk00.clearplay.data.api.SubsonicClient? = null
            combine(session, connection.online) { s, online -> (s as? Session.Active)?.client to online }
                .collect { (c, online) ->
                    if (c == null) { offlineFor = null; return@collect }
                    if (!online) { offlineFor = c; return@collect }
                    if (offlineFor !== c) return@collect
                    offlineFor = null
                    val server = c.server
                    val known = kotlinx.coroutines.withContext(Dispatchers.IO) { stats.saved(server) } != null
                    if (known && !stats.fetchedWithin(server, 60_000)) {
                        refreshStats(c)
                    }
                }
        }
    }

    /** Something happened after which the server may have something new ([SyncRules]): waits for the account when it is still being read. */
    fun libraryEvent(event: SyncRules.Event) {
        appScope.launch {
            val s = session.first { it !is Session.Loading }
            if (s is Session.Active) (library.first { it is AppLibrary || session.value !== s } as? AppLibrary)?.sync?.event(event)
        }
    }

    /** Live glass blur on a first run, by device (see liveBlurDefault); the inputs are logged once. */
    private fun blurDefault(): Boolean {
        val info = runCatching { packageManager.getPackageInfo(packageName, 0) }.getOrNull()
        val updated = info != null && info.lastUpdateTime > info.firstInstallTime
        val pc = if (android.os.Build.VERSION.SDK_INT >= 31) android.os.Build.VERSION.MEDIA_PERFORMANCE_CLASS else 0
        val lowRam = getSystemService(android.app.ActivityManager::class.java)?.isLowRamDevice == true
        return com.tonihk00.clearplay.data.liveBlurDefault(updated, pc, lowRam).also {
            android.util.Log.i("ClearPlay", "media performance class $pc, low RAM $lowRam, updated from an earlier version $updated → live blur default $it")
        }
    }

    /**
     * Loads the playing song's full-size cover ([com.tonihk00.clearplay.ui.components.fullCoverRequest]).
     * Its files have their own folder: a few large originals must not push the thumbnails out.
     */
    val fullCovers: ImageLoader by lazy {
        coil3.SingletonImageLoader.get(this).newBuilder()
            .memoryCache(null)
            .diskCache { DiskCache.Builder().directory(cacheDir.resolve("covers-full")).maxSizeBytes(48L * 1024 * 1024).build() }
            .build()
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader =
        ImageLoader.Builder(context)
            .components {
                add(com.tonihk00.clearplay.data.PhoneArtFetcher.Factory(this@ClearPlayApp))
                add(com.tonihk00.clearplay.data.CoverInstead(this@ClearPlayApp))
            }
            .crossfade(220)
            .memoryCache { MemoryCache.Builder().maxSizePercent(context, 0.15).build() }
            .diskCache {
                DiskCache.Builder().directory(cacheDir.resolve("covers")).maxSizeBytes(150L * 1024 * 1024).build()
            }
            .build()

    companion object {
        lateinit var instance: ClearPlayApp
            private set
    }
}

/**
 * What "Continue on other devices" reads from the player: the service's own player while it
 * runs (works without the UI), else the UI's mirror of it. Starting a queue goes through the
 * UI's controller (Continue is always a tap in the app).
 */
private class HandoffPlayer : com.tonihk00.clearplay.player.Handoff.Player {
    private val app get() = ClearPlayApp.instance
    private val service get() = app.servicePlayer

    override fun songs(): List<com.tonihk00.clearplay.data.api.Song> {
        service?.let { p -> return (0 until p.mediaItemCount).map { p.getMediaItemAt(it).toSong() } }
        return app.player.state.value.queue
    }

    override fun ids(): List<String> = app.serviceQueue?.ids ?: super.ids()

    override fun song(id: String): com.tonihk00.clearplay.data.api.Song? {
        val p = service ?: return super.song(id)
        val at = ids().indexOf(id)
        return if (at in 0 until p.mediaItemCount) p.getMediaItemAt(at).toSong() else null
    }

    override fun currentIndex(): Int = service?.currentMediaItemIndex ?: app.player.state.value.index

    override fun positionMs(): Long = service?.currentPosition ?: app.player.positionMs

    override fun isPlaying(): Boolean = service?.isPlaying ?: app.player.state.value.isPlaying

    override suspend fun startQueueAt(songs: List<com.tonihk00.clearplay.data.api.Song>, index: Int, positionMs: Long) =
        app.player.startQueueAt(songs, index, positionMs)

    override fun pause() {
        service?.pause() ?: app.player.pause()
    }
}

/**
 * The session for the saved account. Told apart by what they are: any other write to the same file (the address
 * remembered right after a sign-in) made a second client and session, and everything that follows the session ran twice.
 */
internal fun sessions(active: kotlinx.coroutines.flow.Flow<com.tonihk00.clearplay.data.api.ServerConfig?>, localMode: kotlinx.coroutines.flow.Flow<Boolean>): kotlinx.coroutines.flow.Flow<Session> =
    combine(active.distinctUntilChanged(), localMode.distinctUntilChanged()) { s, local ->
        when {
            local -> Session.Local
            s == null -> Session.LoggedOut
            else -> Session.Active(SubsonicClient(s))
        }
    }

sealed interface Session {
    data object Loading : Session
    data object LoggedOut : Session
    data class Active(val client: SubsonicClient) : Session

    /** Signed in with "Use music on this phone": phone music and downloads, no server. */
    data object Local : Session
}
