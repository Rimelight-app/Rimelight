package com.tonihk00.clearplay.player

import androidx.media3.common.C
import androidx.media3.common.Player
import com.tonihk00.clearplay.data.api.Song
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Listens to the player service's own player (so it works without the UI):
 * - keeps the queue in [QueueStore] on song change, pause, queue edits (2 s after the last), every
 *   30 s while playing, and when the service stops ([saveBlocking]): the songs only when they
 *   changed, else just the position;
 * - knows the queue's song [ids] (read once per edit), and tells the [SongBook] which songs are in it;
 * - tells [Handoff] about song changes, pauses, plays and queue edits ("Continue on other
 *   devices");
 * - tells [onSongChange] (the Resume shortcut's label) and [onEnded] (the queue played out).
 * Songs that fail to play (also one the server no longer has) are [PlaybackErrors]' job.
 */
class QueueWatcher(
    private val player: Player,
    private val scope: CoroutineScope,
    private val store: QueueStore,
    private val serverKey: () -> String,
    private val endless: () -> Boolean,
    private val autoEdit: () -> Boolean,
    /** Keep playing similar music: the song its last refill was for ([SimilarFiller.lastSeed]). */
    private val similarFor: () -> String? = { null },
    private val handoff: () -> Handoff?,
    private val onSongChange: (Song) -> Unit = {},
    private val onEnded: () -> Unit = {},
    private val now: () -> Long = System::currentTimeMillis,
    private val io: kotlinx.coroutines.CoroutineDispatcher = Dispatchers.IO,
) : Player.Listener {
    /** The song ids of the queue, in order. */
    var ids: List<String> = emptyList()
        private set
    /** The player's list was edited: [ids] are to be read again. */
    private var edited = false
    /** queue.json doesn't hold this queue's songs (yet). */
    private var songsChanged = true
    /** The part of the queue that queue.json holds, and the stamp it was written under. */
    private var saved = IntRange.EMPTY
    private var stamp = ""
    private var index = C.INDEX_UNSET
    private var currentId: String? = null
    private var playWhenReady = false
    private var lastReason = -1
    private var editSave: Job? = null
    private var ticker: Job? = null
    private var write: Job? = null

    init {
        readQueue()
        index = player.currentMediaItemIndex
        currentId = player.currentMediaItem?.mediaId
        playWhenReady = player.playWhenReady
    }

    private fun readQueue() {
        val items = (0 until player.mediaItemCount).map(player::getMediaItemAt)
        ids = items.map { it.mediaId }
        SongBook.queueIs(items.map { it.mediaId to it.songServer })
    }

    /** The other reason a timeline changes, a song's length became known, leaves the queue as it is. */
    override fun onTimelineChanged(timeline: androidx.media3.common.Timeline, reason: Int) {
        if (reason == Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) edited = true
    }

    override fun onMediaItemTransition(mediaItem: androidx.media3.common.MediaItem?, reason: Int) {
        lastReason = reason
    }

    override fun onEvents(p: Player, events: Player.Events) {
        val oldIds = ids
        if (edited) {
            edited = false
            songsChanged = true // also the same songs under another queue name
            readQueue()
        }
        val newIds = ids
        val newIndex = p.currentMediaItemIndex
        val newCurrent = p.currentMediaItem?.mediaId
        val listChanged = newIds !== oldIds && newIds != oldIds
        // Also a skip to the same song further on (it's in the queue twice).
        val songChanged = newCurrent != null && (newCurrent != currentId || (!listChanged && newIndex != index))
        val paused = playWhenReady && !p.playWhenReady
        val played = !playWhenReady && p.playWhenReady
        // "Clear queue" keeps only the playing song.
        val cleared = listChanged && QueueHandoff.isQueueCleared(oldIds, newIds, currentId)
        // The previous song played to its end (not a skip): Media3 says so with the reason.
        val natural = lastReason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO || lastReason == Player.MEDIA_ITEM_TRANSITION_REASON_REPEAT
        val auto = autoEdit()

        index = newIndex
        currentId = newCurrent
        playWhenReady = p.playWhenReady
        if (events.contains(Player.EVENT_MEDIA_ITEM_TRANSITION)) lastReason = -1

        val h = handoff()
        if (newIds.isNotEmpty()) {
            if (songChanged) {
                h?.songChanged(natural)
                p.currentMediaItem?.toSong()?.let(onSongChange)
                saveSoon(0)
            } else if (listChanged && !cleared) {
                h?.queueEdited(auto)
                saveSoon(2_000)
            } else if (listChanged) {
                saveSoon(2_000)
            }
            if (paused) {
                h?.paused(songChanged)
                saveSoon(0)
            }
        } else if (listChanged) {
            saveSoon(0)
        }
        if (played) h?.played()
        if (events.contains(Player.EVENT_IS_PLAYING_CHANGED)) {
            h?.playingChanged(p.isPlaying)
            tick(p.isPlaying)
        }
        if (events.contains(Player.EVENT_PLAYBACK_STATE_CHANGED) && p.playbackState == Player.STATE_ENDED) {
            saveSoon(0)
            onEnded()
        }
    }

    /** Every 30 s while playing, so a kill mid-song loses at most 30 s. */
    private fun tick(playing: Boolean) {
        ticker?.cancel()
        ticker = null
        if (!playing) return
        ticker = scope.launch {
            while (isActive) {
                delay(30_000)
                saveSoon(0)
            }
        }
    }

    private fun saveSoon(delayMs: Long) {
        editSave?.cancel()
        if (delayMs == 0L) { save(); return }
        editSave = scope.launch { delay(delayMs); save() }
    }

    /** The whole queue as it is saved: read from the player on the main thread. */
    fun snapshot(): SavedPlayback? {
        val count = player.mediaItemCount
        if (count == 0) return null
        val current = player.currentMediaItemIndex.coerceIn(0, count - 1)
        // Only the songs that are kept are read: a queue can be ten times as long.
        val keep = QueueStore.windowOf(count, current)
        val at = position(current - keep.first)
        return SavedPlayback(
            server = serverKey(),
            songs = keep.map { player.getMediaItemAt(it).toSong() },
            index = at.index,
            positionMs = at.positionMs,
            shuffle = at.shuffle,
            repeat = at.repeat,
            endless = at.endless,
            similarFor = at.similarFor,
            queueName = QueueTitle.sharedName((0 until count).map(player::getMediaItemAt)),
            savedAt = at.savedAt,
        )
    }

    private fun position(index: Int) = SavedPosition(
        index = index,
        positionMs = player.currentPosition.coerceAtLeast(0),
        shuffle = player.shuffleModeEnabled,
        repeat = player.repeatMode,
        endless = endless(),
        similarFor = similarFor(),
        savedAt = now(),
    )

    /**
     * What there is to write now, read from the player here: only the position while queue.json has
     * the queue's songs and the current one is among them (a long queue is saved in part), else all
     * of it. The write itself answers false when it has to be done again with the songs.
     */
    private fun nextWrite(): (() -> Boolean)? {
        val count = player.mediaItemCount
        if (count == 0) return null
        val current = player.currentMediaItemIndex.coerceIn(0, count - 1)
        val name = stamp
        if (!songsChanged && !edited && current in saved) {
            val at = position(current - saved.first)
            return { store.savePosition(at, name) }
        }
        val all = snapshot() ?: return null
        songsChanged = false
        saved = QueueStore.windowOf(count, current)
        val fresh = QueueStore.newStamp().also { stamp = it }
        return { store.save(all, fresh) }
    }

    /** The list the queue came from has another name now ([QueueTitle.renamed]): saved with it. */
    fun renamed() {
        if (player.mediaItemCount == 0) return
        songsChanged = true
        saveSoon(0)
    }

    /** Saves now, off the main thread. An empty queue keeps the last saved one (Resume still works). */
    fun save(): Job? {
        val next = nextWrite() ?: return null
        val previous = write
        return scope.launch {
            previous?.join()
            if (!withContext(io) { next() }) songsChanged = true
        }.also { write = it }
    }

    /** The service is being destroyed: write synchronously (the scope is about to go). */
    fun saveBlocking() {
        editSave?.cancel()
        ticker?.cancel()
        val next = nextWrite() ?: return
        // The songs may still wait for their turn in the scope that ends now.
        if (!next()) snapshot()?.let { store.save(it) }
    }
}
