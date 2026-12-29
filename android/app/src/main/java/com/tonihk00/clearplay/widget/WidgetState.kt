package com.tonihk00.clearplay.widget

import androidx.media3.common.C
import androidx.media3.common.Player
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.SavedPlayback
import com.tonihk00.clearplay.player.toSong
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File

/**
 * What the home-screen widget shows, as the player service last left it: written on a song change
 * and on play/pause only ([WidgetUpdater]), never on position ticks. With [song] null the queue was
 * emptied. Read by the widget, also after a restart with the app never opened.
 */
@Serializable
data class WidgetSnapshot(
    /** QueueStore.keyOf the account it belongs to. */
    val server: String,
    val song: Song? = null,
    val next: Song? = null,
    /** Play was asked for (playWhenReady): buffering doesn't count as a pause. */
    val playing: Boolean = false,
    val positionMs: Long = 0,
    val durationMs: Long = 0,
    /** This phone's clock when it was written. */
    val savedAt: Long = 0,
    /** The player's shuffle mode (1.6.6 §7: the widget's shuffle button). */
    val shuffle: Boolean = false,
)

/** filesDir/widget.json: written whole next to it and renamed over it (QueueStore's pattern). */
class WidgetStore(private val file: File) {
    private val lock = Any()

    fun save(s: WidgetSnapshot) = synchronized(lock) {
        val r = runCatching {
            file.parentFile?.mkdirs()
            val tmp = File(file.parentFile, file.name + ".tmp")
            tmp.writeText(json.encodeToString(WidgetSnapshot.serializer(), s))
            if (!tmp.renameTo(file)) {
                file.delete()
                tmp.renameTo(file)
            }
        }
        WidgetTrace.log("widget-json", "song" to WidgetTrace.id(s.song), "next" to WidgetTrace.id(s.next), "playing" to s.playing,
            "pos" to s.positionMs, "ok" to r.isSuccess)
        Unit
    }

    fun load(): WidgetSnapshot? = synchronized(lock) {
        runCatching { json.decodeFromString(WidgetSnapshot.serializer(), file.readText()) }.getOrNull()
    }

    fun clear() = synchronized(lock) { file.delete(); Unit }

    /**
     * The process starts (1.6.6 §1.5 c): nothing can be playing in it yet, so a snapshot that still
     * says playing (the process was killed while playing: no onDestroy wrote the pause) is saved
     * paused. Returns true when it was. The caller redraws once from what is saved.
     */
    fun pauseAfterProcessDeath(): Boolean = synchronized(lock) {
        val s = load() ?: return false
        if (!s.playing) return false
        save(s.copy(playing = false))
        true
    }

    private companion object {
        val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; encodeDefaults = true }
    }
}

/** Which of the widget's faces to show. */
sealed interface WidgetView {
    /** Nobody signed in: the logo, "Open Rimelight to sign in", an Open button, no controls. */
    data object SignedOut : WidgetView

    /** Nothing saved (fresh install, cleared queue): the logo, "Tap play for recently played". */
    data object NothingYet : WidgetView

    data class Song(
        val song: com.tonihk00.clearplay.data.api.Song,
        val next: com.tonihk00.clearplay.data.api.Song?,
        val playing: Boolean,
        val positionMs: Long,
        val durationMs: Long,
        /** Hidden offline, with music on this phone (Session.Local) and for phone songs. */
        val showHeart: Boolean,
        val liked: Boolean,
        /** Next / previous do something (a queue is loaded or saved). */
        val canSkip: Boolean = true,
        /** The player's shuffle mode (the shuffle button's state). */
        val shuffle: Boolean = false,
    ) : WidgetView
}

/** The widget's rules, apart from Glance (unit-tested). */
object WidgetRules {
    enum class Account { SignedOut, Server, PhoneOnly }

    /** [view] looks at the saved queue only without a snapshot of the account [key]. */
    fun needsQueue(key: String?, snapshot: WidgetSnapshot?): Boolean = key != null && snapshot?.server != key

    /**
     * [account] and its [key] (QueueStore.keyOf); [snapshot] the service's last word; [saved] the
     * saved queue (QueueStore), used when there is no snapshot yet (e.g. updated from 1.6.3);
     * [serviceRunning]: the player service is up (after a restart nothing plays, whatever was saved).
     */
    fun view(
        account: Account,
        key: String?,
        snapshot: WidgetSnapshot?,
        saved: SavedPlayback?,
        online: Boolean,
        serviceRunning: Boolean,
        edited: (Song) -> Song = { it },
        /** This phone's clock now (System.currentTimeMillis). */
        now: Long = 0,
    ): WidgetView {
        if (account == Account.SignedOut || key == null) return WidgetView.SignedOut
        val snap = snapshot?.takeIf { it.server == key }
        val song: Song
        val next: Song?
        val playing: Boolean
        val position: Long
        val duration: Long
        var shuffle = false
        when {
            snap != null && snap.song == null -> return WidgetView.NothingYet
            snap?.song != null -> {
                song = snap.song; next = snap.next
                playing = snap.playing && serviceRunning
                position = snap.positionMs
                duration = snap.durationMs.takeIf { it > 0 } ?: snap.song.duration * 1000L
                shuffle = snap.shuffle
            }
            saved != null && saved.server == key && saved.index in saved.songs.indices -> {
                song = saved.songs[saved.index]; next = saved.songs.getOrNull(saved.index + 1)
                playing = false
                position = saved.positionMs
                duration = song.duration * 1000L
            }
            else -> return WidgetView.NothingYet
        }
        val shown = edited(song)
        // Playing: the position now, not when the snapshot was written (the Large size's progress
        // line and its counting time, redrawn every 15 s while playing: 1.6.6 §1.5 a).
        val at = if (playing && snap != null && snap.savedAt > 0 && now >= snap.savedAt) position + (now - snap.savedAt) else position
        return WidgetView.Song(
            song = shown, next = next, playing = playing,
            positionMs = at.coerceIn(0, duration.coerceAtLeast(0)), durationMs = duration,
            showHeart = online && account == Account.Server && !song.isLocal,
            liked = shown.isStarred,
            shuffle = shuffle,
        )
    }

    /**
     * [a] and [b] draw the same widget when [showsTime] is off (1.6.6 §7: the Large size without the time
     * and the progress line): they differ only in the position or the request number (the 15 s tick), so
     * the widget isn't drawn again. With the time shown every new model is drawn.
     */
    fun sameDrawing(a: WidgetModel?, b: WidgetModel?, showsTime: Boolean): Boolean {
        if (a == null || b == null || showsTime) return a == b
        val va = a.view; val vb = b.view
        val views = if (va is WidgetView.Song && vb is WidgetView.Song) va.copy(positionMs = 0) == vb.copy(positionMs = 0) else va == vb
        // Each draw loads the cover into a new Bitmap: the same pixels are the same cover (≤ 256 px).
        return views && a.tint == b.tint && sameCover(a.cover, b.cover)
    }

    /**
     * A widget's session that last composed [shown] didn't draw [newest]: not the same model, nor one that
     * draws the same (without the time, a model that only moved the position isn't drawn again).
     */
    fun missedDraw(shown: WidgetModel?, newest: WidgetModel, showsTime: Boolean): Boolean =
        shown?.seq != newest.seq && !sameDrawing(shown, newest, showsTime)

    /** Two covers draw the same: the same Bitmap, or the same size and pixels. */
    fun sameCover(a: android.graphics.Bitmap?, b: android.graphics.Bitmap?): Boolean =
        a === b || (a != null && b != null && !a.isRecycled && !b.isRecycled && a.sameAs(b))

    /** Chronometer base (SystemClock.elapsedRealtime time) for a song at [positionMs] at [elapsedNow]. */
    fun chronometerBase(positionMs: Long, elapsedNow: Long): Long = elapsedNow - positionMs.coerceAtLeast(0)

    /** The snapshot of [p] now (main thread). */
    fun snapshot(p: Player, server: String, now: Long): WidgetSnapshot {
        val item = p.currentMediaItem
        val nextIndex = p.nextMediaItemIndex
        return WidgetSnapshot(
            server = server,
            song = item?.toSong(),
            next = if (nextIndex != C.INDEX_UNSET) p.getMediaItemAt(nextIndex).toSong() else null,
            playing = item != null && p.playWhenReady,
            positionMs = p.currentPosition.coerceAtLeast(0),
            durationMs = p.duration.takeIf { it != C.TIME_UNSET && it > 0 } ?: 0,
            savedAt = now,
            shuffle = p.shuffleModeEnabled,
        )
    }
}

/**
 * Next to QueueWatcher in the player service: tells the widget about every change of the current
 * song, whatever caused it (the app, the widget, the notification, Bluetooth, the car, a song
 * ending, a refill, a queue edit, Continue, Resume), of the song after it (the Large size's "Up
 * next"), of play / pause, of the shuffle mode (1.6.6 §7) and of a seek (1.6.6 §1.5 b: the Large size's position and progress line
 * kept the position from before the seek); nothing else (no position ticks, no buffering).
 * [changed] writes the snapshot and redraws the widgets (WidgetRepo.post); it is called once per
 * such event.
 */
class WidgetUpdater(player: Player, private val changed: (Player) -> Unit) : Player.Listener {
    private var songId: String? = player.currentMediaItem?.mediaId
    private var index: Int = player.currentMediaItemIndex
    private var nextId: String? = nextIdOf(player)
    private var playing: Boolean = player.currentMediaItem != null && player.playWhenReady
    private var shuffle: Boolean = player.shuffleModeEnabled

    /** How many updates this listener asked for (tests). */
    var updates = 0
        private set

    /** A seek came in this batch of events (the Large size's position and progress line move). */
    private var seeked = false

    override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) {
        if (reason == Player.DISCONTINUITY_REASON_SEEK || reason == Player.DISCONTINUITY_REASON_SEEK_ADJUSTMENT) seeked = true
    }

    override fun onEvents(p: Player, events: Player.Events) {
        val id = p.currentMediaItem?.mediaId
        val at = p.currentMediaItemIndex
        val next = nextIdOf(p)
        val play = id != null && p.playWhenReady
        val seek = seeked
        val shuf = p.shuffleModeEnabled
        seeked = false
        // The same song further on in the queue (it's there twice) is a change too. A shuffle change: the
        // widget's shuffle button (1.6.6 §7).
        val post = !(id == songId && at == index && next == nextId && play == playing && !seek && shuf == shuffle)
        WidgetTrace.log("player", "song" to (id ?: "-"), "index" to at, "next" to (next ?: "-"), "pwr" to p.playWhenReady,
            "state" to p.playbackState, "shuffle" to p.shuffleModeEnabled, "seek" to seek, "posted" to post)
        if (!post) return
        songId = id
        index = at
        nextId = next
        playing = play
        shuffle = shuf
        updates++
        changed(p)
    }

    private fun nextIdOf(p: Player): String? = p.nextMediaItemIndex.takeIf { it != C.INDEX_UNSET }?.let { p.getMediaItemAt(it).mediaId }
}

/**
 * Nothing saved, play pressed: what was played most recently on the server. Subsonic has no
 * "recently played songs" call (Navidrome 0.64.2's OpenSubsonic extensions add none either), so the
 * recently played albums (getAlbumList2 type=recent, filled by plays from any app), newest first,
 * each album's songs in order, at most [MAX] songs, starting at the first. Empty when the server
 * has nothing played yet or doesn't answer: the caller then shuffles the library.
 */
object RecentQueue {
    const val MAX = 100
    /** Albums asked for (more than enough for [MAX] songs on most libraries). */
    const val ALBUMS = 25

    suspend fun songs(recentAlbums: suspend (Int) -> List<Album>, albumSongs: suspend (String) -> List<Song>): List<Song> {
        val albums = try {
            recentAlbums(ALBUMS)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            return emptyList()
        }
        val out = ArrayList<Song>()
        val seen = HashSet<String>()
        for (a in albums) {
            if (out.size >= MAX) break
            val list = try {
                albumSongs(a.id)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                continue
            }
            for (s in list) {
                if (out.size >= MAX) break
                if (seen.add(s.id)) out += s
            }
        }
        return out
    }
}
