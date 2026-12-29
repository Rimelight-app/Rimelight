package com.tonihk00.clearplay.player

import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import com.tonihk00.clearplay.data.api.Song
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** Where similar songs come from: the server, only while it answers (never offline or for phone music). */
interface SimilarSource {
    /** getSimilarSongs: songs like a song (or an album, by its id). */
    suspend fun similarSongs(id: String, count: Int): List<Song>
    /** getSimilarSongs2: songs like an artist. */
    suspend fun similarSongs2(artistId: String, count: Int): List<Song>
    suspend fun randomSongs(size: Int, genre: String?): List<Song>
}

/**
 * Keep playing similar music (Settings → Playback; the desktop's setting of the same name, v0.6.3):
 * when the last song in the queue starts, songs like it are added at the end. Runs on the player
 * service's own player, next to [QueueFiller], so it works with the app closed and in Android Auto.
 *
 * The desktop's rules: once per song, only with repeat off; the seed is the song that starts; the
 * first of getSimilarSongs2 (its artist, 40) → getSimilarSongs (the song, 40) → getRandomSongs
 * (its genre, 30) → getRandomSongs (30) that has at least 5 songs not in the queue wins, and at
 * most 25 of them are added. Shuffle library wins: while it is on, this does nothing (one refill
 * at a time). Nothing found or no answer: nothing is added, no message, no retry (the queue ends
 * as before).
 */
class SimilarFiller(
    private val scope: CoroutineScope,
    /** The setting. */
    private val enabled: () -> Boolean,
    /** The server while it can be reached; null offline, with music on this phone, or signed out. */
    private val source: () -> SimilarSource?,
    /** Shuffle library is on ([QueueFiller.endless]). */
    private val shuffleLibrary: () -> Boolean,
    /** Builds playable items (with their stream URLs) for the service's player. */
    private val items: (List<Song>) -> List<MediaItem>,
) : Player.Listener {
    private var player: Player? = null
    private var filling = false

    /** The song the last refill was asked for (once per song); kept in the saved queue. */
    var lastSeed: String? = null
        private set

    /** True while this class itself is adding songs (not a queue edit by the user). */
    var adding = false
        private set

    fun attach(p: Player) {
        player = p
        p.addListener(this)
    }

    fun detach(p: Player) {
        p.removeListener(this)
        if (player === p) player = null
    }

    /** The saved queue's [lastSeed] (a restored queue isn't refilled twice for the same song). */
    fun restore(seed: String?) { lastSeed = seed }

    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) = check()

    override fun onTimelineChanged(timeline: androidx.media3.common.Timeline, reason: Int) {
        if (timeline.isEmpty) lastSeed = null else check()
    }

    override fun onRepeatModeChanged(repeatMode: Int) = check()

    private fun isOn() = onForTests ?: enabled()

    /** Asks for songs when the rules say so (see the class). */
    fun check() {
        val p = player ?: return
        val seed = p.currentMediaItem?.toSong()
        if (filling) return
        if (!shouldFill(isOn(), shuffleLibrary(), p.repeatMode, p.mediaItemCount, p.hasNextMediaItem(), seed, lastSeed)) return
        val src = sourceForTests ?: source() ?: return
        seed!!
        lastSeed = seed.id
        filling = true
        scope.launch {
            try {
                val now = player ?: return@launch
                val have = (0 until now.mediaItemCount).map { now.getMediaItemAt(it).mediaId }.toSet()
                val more = pick(src, seed, have)
                // Still wanted? (the setting, shuffle library or the queue may have changed meanwhile)
                if (more.isEmpty() || player !== now || !isOn() || shuffleLibrary() || now.mediaItemCount == 0) return@launch
                val name = QueueTitle.sharedName((0 until now.mediaItemCount).map(now::getMediaItemAt))
                adding = true
                try { now.addMediaItems(items(more).named(name)) } finally { adding = false }
            } finally {
                filling = false
            }
        }
    }

    companion object {
        /** Tests: where similar songs come from (else the app's server while it answers). */
        @androidx.annotation.VisibleForTesting
        @Volatile var sourceForTests: SimilarSource? = null

        /** Tests: the setting on or off (DataStore is one per process, so tests can't switch it). */
        @androidx.annotation.VisibleForTesting
        @Volatile var onForTests: Boolean? = null

        const val SIMILAR_COUNT = 40
        const val RANDOM_COUNT = 30
        /** A list with fewer new songs than this isn't used (the next one is tried). */
        const val MIN_NEW = 5
        /** At most this many songs are added at a time. */
        const val MAX_ADD = 25

        /**
         * Whether the song that is playing ([seed]) gets similar songs added after it: the setting is
         * on, shuffle library is off, repeat is off, nothing comes after it, it is a server song,
         * and it hasn't been asked for yet ([lastSeed]).
         */
        fun shouldFill(enabled: Boolean, shuffleLibrary: Boolean, repeat: Int, count: Int, hasNext: Boolean, seed: Song?, lastSeed: String?): Boolean =
            enabled && !shuffleLibrary && repeat == Player.REPEAT_MODE_OFF && count > 0 && !hasNext &&
                seed != null && seed.id.isNotBlank() && !seed.isLocal && seed.id != lastSeed

        /** The songs to add for [seed], none of them in [have] (see the class for the order of requests). */
        suspend fun pick(source: SimilarSource, seed: Song, have: Set<String>): List<Song> {
            val tries = buildList<suspend () -> List<Song>> {
                seed.artistId?.takeIf { it.isNotBlank() }?.let { a -> add { source.similarSongs2(a, SIMILAR_COUNT) } }
                add { source.similarSongs(seed.id, SIMILAR_COUNT) }
                seed.genre?.takeIf { it.isNotBlank() }?.let { g -> add { source.randomSongs(RANDOM_COUNT, g) } }
                add { source.randomSongs(RANDOM_COUNT, null) }
            }
            for (t in tries) {
                val got = try { t() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { emptyList() }
                val fresh = got.filter { it.id.isNotBlank() && it.id !in have && !it.isLocal }.distinctBy { it.id }
                if (fresh.size >= MIN_NEW) return fresh.take(MAX_ADD)
            }
            return emptyList()
        }
    }
}
