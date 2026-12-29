package com.tonihk00.clearplay.player

import android.content.ComponentName
import android.content.Context
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.launch

data class PlayerState(
    val current: Song? = null,
    val isPlaying: Boolean = false,
    val isBuffering: Boolean = false,
    val durationMs: Long = 0,
    val queue: List<Song> = emptyList(),
    val index: Int = -1,
    val shuffle: Boolean = false,
    val repeat: Int = Player.REPEAT_MODE_OFF,
    /** Shuffle library mode: random songs are appended as the queue runs out. */
    val endless: Boolean = false,
    /**
     * Goes up each time a song starts (every onMediaItemTransition, whatever the reason: also the
     * same song played again or repeated), not on pause/resume or a seek. The lyrics are asked for
     * again on each start (1.6.7 §2).
     */
    val starts: Int = 0,
)

/**
 * What a screen that follows the playback position needs besides the position itself. A new value
 * comes with every seek, start, stop, stall, speed change and new song ([revision]), also when
 * [PlayerState] stays equal (a seek while paused), so nobody has to poll for those.
 */
data class PlaybackTiming(
    val revision: Int = 0,
    /** Seeks so far: the position went somewhere on purpose, it didn't play there. */
    val jumps: Int = 0,
    /** The position is moving now (playing, not paused, waiting for data or held back). */
    val progressing: Boolean = false,
    val speed: Float = 1f,
)

/**
 * App-side handle to the PlaybackService. Exposes the player as a StateFlow and holds the
 * queue operations (play next, add to end, clear keeping the playing song, shuffle library).
 */
class PlayerConnection(
    private val context: Context,
    private val scope: CoroutineScope,
    private val client: () -> SubsonicClient?,
    /** Shuffle library's refill, on the service side; this class only reads and switches [QueueFiller.endless]. */
    private val filler: QueueFiller? = null,
    /** The queue saved by the service, for Resume when the player is empty. */
    private val store: QueueStore? = null,
    /** The account the saved queue must belong to ([QueueStore.keyOf]). */
    private val serverKey: () -> String = { QueueStore.keyOf(client()) },
    /** Builds the session token (tests swap in a controller that connects later). */
    private val buildController: suspend () -> MediaController? = { connectController(context) },
    /** Where the items of a long queue are built. */
    private val builder: kotlinx.coroutines.CoroutineDispatcher = kotlinx.coroutines.Dispatchers.Default,
) {
    private var controller: MediaController? = null
    private val _state = MutableStateFlow(PlayerState())
    val state: StateFlow<PlayerState> = _state
    private val endless: Boolean get() = filler?.endless?.value ?: false
    private var starts = 0
    private val _timing = MutableStateFlow(PlaybackTiming())
    val timing: StateFlow<PlaybackTiming> = _timing
    private var jumps = 0
    /** The queue in [state] is still to be read: at the first connect, and after an edit of the player's list. */
    private var queueChanged = true
    private var connecting = false

    /** Work waiting for the controller (a shortcut used at cold start comes before it connects). */
    private val waiting = ArrayList<(MediaController) -> Unit>()

    /** Runs [block] once the player service is connected: now if it is, else as soon as it connects. */
    fun whenConnected(block: (MediaController) -> Unit) {
        val c = controller
        if (c != null) return block(c)
        waiting += block
        connect()
    }

    val isConnected: Boolean get() = controller != null

    /** Sleep timer: pause at [endsAtMs], or when the current song ends. Null when off. */
    data class Sleep(val endsAtMs: Long? = null, val endOfSong: Boolean = false)

    private val _sleep = MutableStateFlow<Sleep?>(null)
    val sleep: StateFlow<Sleep?> = _sleep
    private var sleepJob: kotlinx.coroutines.Job? = null

    fun setSleepTimer(minutes: Int?, endOfSong: Boolean = false) {
        sleepJob?.cancel()
        _sleep.value = when {
            endOfSong -> Sleep(endOfSong = true)
            minutes != null && minutes > 0 -> Sleep(endsAtMs = System.currentTimeMillis() + minutes * 60_000L)
            else -> null
        }
        val at = _sleep.value?.endsAtMs ?: return
        sleepJob = scope.launch {
            kotlinx.coroutines.delay(at - System.currentTimeMillis())
            controller?.pause()
            _sleep.value = null
        }
    }

    /** Current playback position; read on demand so only the progress UI ticks. */
    val positionMs: Long get() = controller?.currentPosition ?: 0L

    fun connect() {
        if (controller != null || connecting) return
        connecting = true
        scope.launch {
            val c = try { buildController() } finally { connecting = false }
                ?: return@launch
            controller = c
            c.addListener(object : Player.Listener {
                override fun onEvents(player: Player, events: Player.Events) {
                    publish()
                    if (events.containsAny(*MOVES_POSITION)) publishTiming()
                }
                override fun onPositionDiscontinuity(old: Player.PositionInfo, new: Player.PositionInfo, reason: Int) {
                    if (reason == Player.DISCONTINUITY_REASON_SEEK || reason == Player.DISCONTINUITY_REASON_SEEK_ADJUSTMENT) jumps++
                }
                override fun onTimelineChanged(timeline: androidx.media3.common.Timeline, reason: Int) {
                    // The service sums up what happens within a moment under the last reason, so the queue may
                    // have changed whatever this one says. (Looks at a few songs only.)
                    if (_removed.value?.fits(c, serverKey()) == false) dismissUndo()
                    // The other reason: the player learned a song's length. The list is the same then, or
                    // [isStill] sees that it isn't.
                    if (reason == Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) queueChanged = true
                }
                override fun onShuffleModeEnabledChanged(shuffleModeEnabled: Boolean) = dismissUndo()
                override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                    // Counted for the UI (published with this event's onEvents, which follows).
                    starts++
                    if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO && _sleep.value?.endOfSong == true) {
                        c.pause()
                        _sleep.value = null
                    }
                }
            })
            filler?.let { f -> scope.launch { f.endless.collect { publish() } } }
            publish()
            publishTiming()
            val run = waiting.toList()
            waiting.clear()
            run.forEach { it(c) }
        }
    }

    private fun publishTiming() {
        val c = controller ?: return
        _timing.value = PlaybackTiming(_timing.value.revision + 1, jumps, c.isPlaying, c.playbackParameters.speed)
    }

    /**
     * The queue is read again only after an edit of the list ([queueChanged]), or when a look at its
     * ends and around the current song says that it isn't the one in [state] (two changes can reach
     * the controller as one). A song change, a pause or a learned length never reads all of it.
     */
    private fun publish() {
        val c = controller ?: return
        val before = _state.value.queue
        val queue = if (!queueChanged && isStill(c, before)) before else (0 until c.mediaItemCount).map { c.getMediaItemAt(it).toSong() }
        queueChanged = false
        _state.value = PlayerState(
            current = c.currentMediaItem?.toSong(),
            isPlaying = c.isPlaying,
            isBuffering = c.playbackState == Player.STATE_BUFFERING,
            durationMs = c.duration.takeIf { it > 0 } ?: ((c.currentMediaItem?.mediaMetadata?.durationMs) ?: 0L),
            queue = queue,
            index = c.currentMediaItemIndex,
            shuffle = c.shuffleModeEnabled,
            repeat = c.repeatMode,
            endless = endless,
            starts = starts,
        )
    }

    private fun isStill(c: Player, queue: List<Song>): Boolean {
        val last = queue.size - 1
        if (queue.size != c.mediaItemCount) return false
        val at = c.currentMediaItemIndex
        return intArrayOf(0, at, at + 1, last).all { it !in 0..last || c.getMediaItemAt(it).mediaId == queue[it].id }
    }

    private fun items(songs: List<Song>): List<MediaItem> =
        queueItems(songs, client(), context.applicationContext as? com.tonihk00.clearplay.ClearPlayApp)

    /** Queues and additions still being built, in the order they were asked for. */
    private val building = ArrayList<kotlinx.coroutines.Job>()

    /** Goes up with every new queue: one that took longer to get than the next is dropped. */
    private var generation = 0

    /** Whatever is still being built is no longer wanted. */
    private fun dropBuilding() {
        generation++
        building.toList().forEach { it.cancel() }
        building.clear()
    }

    /**
     * Builds the items of [songs] off the main thread, then hands them to [use] on it. A few songs are
     * built at once. [replace]: a whole new queue; it wins over everything still being built (the last
     * of two quick taps). An addition waits for what was asked for before it.
     */
    private fun build(songs: List<Song>, queue: String? = null, replace: Boolean = false, use: (MediaController, List<MediaItem>) -> Unit) {
        val c = controller ?: return
        if (replace) dropBuilding()
        if (building.isEmpty() && songs.size <= BUILT_AT_ONCE) return use(c, items(songs).named(queue))
        val before = building.lastOrNull()
        lateinit var job: kotlinx.coroutines.Job
        job = scope.launch(start = kotlinx.coroutines.CoroutineStart.LAZY) {
            try {
                before?.join()
                val list = kotlinx.coroutines.withContext(builder) { items(songs).named(queue) }
                if (controller === c) use(c, list)
            } finally {
                building -= job
            }
        }
        building += job
        job.start()
    }

    private fun start(c: MediaController, list: List<MediaItem>, startIndex: Int, shuffle: Boolean) {
        filler?.setEndless(false)
        c.shuffleModeEnabled = shuffle
        c.setMediaItems(list, startIndex.coerceIn(0, (list.size - 1).coerceAtLeast(0)), 0L)
        c.prepare()
        c.play()
    }

    /** [queue]: the list's name for the car's queue title (a playlist, Favourite songs; see [QueueTitle]). */
    fun play(songs: List<Song>, startIndex: Int = 0, shuffle: Boolean = false, queue: String? = null) {
        val start = if (shuffle && startIndex == 0 && songs.isNotEmpty()) songs.indices.random() else startIndex
        build(songs, queue, replace = true) { c, list -> start(c, list, start, shuffle) }
    }

    fun playNext(songs: List<Song>) = build(songs) { c, list ->
        if (c.mediaItemCount == 0) start(c, list, 0, false)
        else c.addMediaItems(c.nextMediaItemIndex.takeIf { it >= 0 } ?: c.mediaItemCount, list)
    }

    fun addToQueue(songs: List<Song>) = build(songs) { c, list ->
        if (c.mediaItemCount == 0) start(c, list, 0, false) else c.addMediaItems(list)
    }

    /** Removes everything except the playing song; with only that song left, stops. */
    fun clearQueue() {
        val c = controller ?: return
        dropBuilding()
        filler?.setEndless(false)
        val idx = c.currentMediaItemIndex
        if (c.mediaItemCount <= 1 || idx < 0) {
            c.stop()
            c.clearMediaItems()
        } else {
            if (idx + 1 < c.mediaItemCount) c.removeMediaItems(idx + 1, c.mediaItemCount)
            if (idx > 0) c.removeMediaItems(0, idx)
        }
        queueChanged = true
        publish()
    }

    /** Plays the whole library in random order and keeps adding random songs at the end. */
    /** Library to draw random songs from (server, or downloads/phone music offline). */
    var library: () -> com.tonihk00.clearplay.data.api.MusicLibrary? = { client() }

    fun shuffleLibrary() {
        val lib = library() ?: return
        val asked = generation
        scope.launch {
            val songs = QueueFiller.startingSongs(lib)
            if (songs.isEmpty()) return@launch
            whenConnected {
                // Something else was started while the songs were on their way: that stays.
                if (generation != asked) return@whenConnected
                build(songs, replace = true) { c, list ->
                    start(c, list, 0, shuffle = false)
                    filler?.setEndless(true)
                    queueChanged = true
                    publish()
                }
            }
        }
    }

    /**
     * Resume: plays what is loaded, or, with an empty player (after Android killed the app), the
     * queue the service saved, at its song and position, with its shuffle/repeat/shuffle-library
     * modes. Returns false when there is nothing to resume. [play] false: only loads it, paused
     * (the home-screen widget opening the full player after the app was killed).
     */
    fun resume(play: Boolean = true): Boolean {
        val c = controller ?: return false
        if (c.mediaItemCount > 0) {
            if (play && !c.isPlaying) togglePlay()
            return true
        }
        // Asked again while the queue is being built (the widget's tap asks until a song is there).
        if (building.isNotEmpty()) return true
        return restore(store?.load(), play)
    }

    /**
     * [resume], with the saved queue read off the main thread (up to 1,000 songs). What was started while it was
     * being read wins: then nothing is restored over it.
     */
    suspend fun resumeSoon(play: Boolean = true): Boolean {
        val c = controller ?: return false
        if (c.mediaItemCount > 0 || building.isNotEmpty()) return resume(play)
        val mine = generation
        val saved = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { store?.load() }
        if (controller !== c) return false
        if (generation != mine || c.mediaItemCount > 0 || building.isNotEmpty()) return true
        return restore(saved, play)
    }

    private fun restore(from: SavedPlayback?, play: Boolean): Boolean {
        val saved = from?.takeIf { it.server == serverKey() } ?: return false
        build(saved.songs, QueueTitle.nowCalled(saved.queueName), replace = true) { ctl, list ->
            ctl.shuffleModeEnabled = saved.shuffle
            ctl.repeatMode = saved.repeat
            filler?.setEndless(saved.endless)
            (context.applicationContext as? com.tonihk00.clearplay.ClearPlayApp)?.similarFiller?.restore(saved.similarFor)
            ctl.setMediaItems(list, saved.index.coerceIn(0, list.size - 1), saved.positionMs)
            ctl.prepare()
            if (play) ctl.play()
        }
        return true
    }

    /**
     * Continue: replaces the queue, starts at [index] / [positionMs] and plays. Resolves true
     * once that song is loaded and playing there (false if it doesn't within 20 s).
     */
    suspend fun startQueueAt(songs: List<Song>, index: Int, positionMs: Long): Boolean {
        if (songs.isEmpty() || index !in songs.indices) return false
        val c = kotlinx.coroutines.suspendCancellableCoroutine<MediaController> { cont -> whenConnected { cont.resumeWith(Result.success(it)) } }
        dropBuilding()
        val mine = generation
        val list = kotlinx.coroutines.withContext(builder) { items(songs) }
        if (generation != mine) return false
        filler?.setEndless(false)
        c.shuffleModeEnabled = false
        c.setMediaItems(list, index, positionMs.coerceAtLeast(0))
        c.prepare()
        c.play()
        val id = songs[index].id
        return kotlinx.coroutines.withTimeoutOrNull(20_000) {
            while (!(c.currentMediaItem?.mediaId == id && c.playbackState == Player.STATE_READY)) kotlinx.coroutines.delay(100)
            true
        } ?: false
    }

    fun pause() { controller?.pause() }

    fun skipTo(index: Int) {
        controller?.run { seekToDefaultPosition(index); play() }
    }

    /**
     * A song just taken out of the queue, for Undo: the item itself, its place and the songs around
     * it. No copy of the queue is kept. It holds only while its place can still be told ([fits]).
     */
    class Removed internal constructor(
        val title: String,
        internal val item: MediaItem,
        internal val index: Int,
        internal val before: String?,
        internal val after: String?,
        /** The queue without it: how many songs, and the last one. */
        internal val size: Int,
        internal val last: String?,
        internal val server: String,
        /** Kept here: the [SongBook] lets it go once it isn't in the queue. */
        internal val song: Song = item.toSong(),
    ) {
        /** Is [c]'s queue still the one it was taken from (songs added at the end don't matter)? */
        internal fun fits(c: Player, server: String): Boolean {
            fun id(i: Int) = if (i in 0 until c.mediaItemCount) c.getMediaItemAt(i).mediaId else null
            if (server != this.server || c.mediaItemCount < size) return false
            if (size == 0) return c.mediaItemCount == 0
            // Itself in its old place: the list was started again.
            if (id(index) == item.mediaId && after != item.mediaId) return false
            return id(index - 1) == before && (after == null || id(index) == after) && id(size - 1) == last
        }
    }

    private val _removed = MutableStateFlow<Removed?>(null)
    /** What Undo would put back; null once it can't, or was dismissed. */
    val removed: StateFlow<Removed?> = _removed

    /** Takes out the song at [index]; with [id], the nearest copy of that song if the queue moved on meanwhile. */
    fun removeAt(index: Int, id: String? = null) {
        val c = controller ?: return
        val all = 0 until c.mediaItemCount
        val at = if (id == null || index in all && c.getMediaItemAt(index).mediaId == id) index
        else all.filter { c.getMediaItemAt(it).mediaId == id }.minByOrNull { kotlin.math.abs(it - index) } ?: return
        if (at !in all) return
        val item = c.getMediaItemAt(at)
        val song = item.toSong()
        val size = all.last
        c.removeMediaItem(at)
        fun idAt(i: Int) = if (i in 0 until c.mediaItemCount) c.getMediaItemAt(i).mediaId else null
        _removed.value = if (c.mediaItemCount != size) null
        else Removed(song.title, item, at, idAt(at - 1), idAt(at), size, idAt(size - 1), serverKey(), song)
    }

    /** Puts the removed song back in its place, once. What plays goes on; an emptied queue comes back paused. */
    fun undoRemove(which: Removed) {
        val c = controller ?: return
        if (_removed.value !== which) return
        _removed.value = null
        if (!which.fits(c, serverKey())) return
        SongBook.put(which.song)
        if (which.size == 0) {
            c.pause()
            c.setMediaItem(which.item)
            c.prepare()
        } else c.addMediaItem(which.index, which.item)
    }

    fun dismissUndo() { _removed.value = null }

    /** Moves a queue entry (dragged in the queue); the playing song keeps playing. */
    fun move(from: Int, to: Int) {
        val c = controller ?: return
        if (from == to || from !in 0 until c.mediaItemCount || to !in 0 until c.mediaItemCount) return
        c.moveMediaItem(from, to)
    }

    fun togglePlay() {
        val c = controller ?: return
        if (c.isPlaying) c.pause() else {
            if (c.playbackState == Player.STATE_IDLE) c.prepare()
            if (c.playbackState == Player.STATE_ENDED) c.seekToDefaultPosition()
            c.play()
        }
    }

    fun next() { controller?.seekToNext() }

    /**
     * Within the first 3 s of a song: the previous song. Later: back to the start of this one.
     * Decided here, from the real position (the controller's own seekToPrevious misjudged it
     * right after a track change and always restarted).
     */
    fun previous() {
        val c = controller ?: return
        if (c.currentPosition <= 3_000 && c.hasPreviousMediaItem()) c.seekToPreviousMediaItem() else c.seekTo(0)
    }
    fun seekTo(ms: Long) { controller?.seekTo(ms) }

    fun toggleShuffle() {
        controller?.let { it.shuffleModeEnabled = !it.shuffleModeEnabled }
    }

    fun cycleRepeat() {
        controller?.let {
            it.repeatMode = when (it.repeatMode) {
                Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
                Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
                else -> Player.REPEAT_MODE_OFF
            }
        }
    }

    /** Called on logout: stop and forget the queue. */
    fun reset() {
        dropBuilding()
        dismissUndo()
        controller?.run { stop(); clearMediaItems() }
        filler?.setEndless(false)
    }
}

/** Up to this many songs are turned into queue items on the spot; more go to a background thread first. */
private const val BUILT_AT_ONCE = 20

/** Events after which the position isn't where the last [PlaybackTiming] had it going. */
private val MOVES_POSITION = intArrayOf(
    Player.EVENT_POSITION_DISCONTINUITY, Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_IS_PLAYING_CHANGED,
    Player.EVENT_PLAY_WHEN_READY_CHANGED, Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_PLAYBACK_SUPPRESSION_REASON_CHANGED,
    Player.EVENT_PLAYBACK_PARAMETERS_CHANGED, Player.EVENT_REPEAT_MODE_CHANGED, Player.EVENT_TIMELINE_CHANGED,
)

/** A controller of PlaybackService's session, or null (SessionToken(Context, ComponentName) is Media3 unstable API). */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
private suspend fun connectController(context: Context): MediaController? {
    val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))
    return runCatching { MediaController.Builder(context, token).buildAsync().await() }.getOrNull()
}
