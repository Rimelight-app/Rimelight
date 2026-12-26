package com.tonihk00.clearplay.player

import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * The queue's title, as Android Auto shows it over the queue (the session's playlist metadata,
 * which Media3 hands legacy controllers as the queue title). The phone's notification and the
 * app's own screens don't show it.
 *
 * - Shuffle library: "Shuffle library";
 * - every item carries the same queue name (a playlist's name, "Favourite songs"; see [named]):
 *   that name;
 * - every song is from one album: the album's name;
 * - otherwise "Queue". An empty queue has no title.
 * Songs added by hand to a named queue make it a plain "Queue"; refills keep the name.
 */
object QueueTitle {
    const val SHUFFLE_LIBRARY = "Shuffle library"
    const val FAVOURITES = "Favourite songs"
    const val QUEUE = "Queue"

    /** Lists renamed while their songs may be in the queue: the old name, and what it is called now. */
    internal val renames = kotlinx.coroutines.flow.MutableStateFlow<Map<String, String>>(emptyMap())

    /** The playlist [from] is called [to] now: so is a queue that came from it. */
    fun renamed(from: String, to: String) {
        if (from == to) return
        renames.update { r -> (r.mapValues { (_, now) -> if (now == from) to else now } + (from to to)).filter { (was, now) -> was != now } }
    }

    /** What the list that a song was queued from is called now. */
    fun nowCalled(name: String?): String? = name?.let { renames.value[it] ?: it }

    /** What the rule reads of one queue item. */
    interface Entry {
        val queueName: String?
        val albumName: String?
        /** Read only when every album name matched. */
        fun albumKey(): String?
    }

    fun of(endless: Boolean, entries: List<Entry>): String? {
        if (entries.isEmpty()) return null
        if (endless) return SHUFFLE_LIBRARY
        val name = entries[0].queueName
        if (name != null && entries.all { it.queueName == name }) return name
        val album = entries[0].albumName?.takeIf { it.isNotBlank() } ?: return QUEUE
        if (entries.any { it.albumName != album }) return QUEUE
        val key = entries[0].albumKey()
        return if (entries.all { it.albumKey() == key }) album else QUEUE
    }

    /** The queue name every item of [items] carries, or null. */
    fun sharedName(items: List<MediaItem>): String? {
        val name = nowCalled(items.firstOrNull()?.queueName) ?: return null
        return name.takeIf { items.all { nowCalled(it.queueName) == name } }
    }

    fun entry(item: MediaItem): Entry = object : Entry {
        override val queueName get() = nowCalled(item.queueName)
        override val albumName get() = item.mediaMetadata.albumTitle?.toString()
        override fun albumKey() = item.toSong().let { it.albumId ?: "${it.album}\u0000${it.artist}" }
    }
}

private const val EXTRA_QUEUE = "cp.queue"

/** The name of the list this item was queued from (see [QueueTitle]), or null. */
val MediaItem.queueName: String? get() = mediaMetadata.extras?.getString(EXTRA_QUEUE)

/** [this] with the queue name [name] on each item (null: unchanged). */
fun List<MediaItem>.named(name: String?): List<MediaItem> {
    if (name == null) return this
    // A list that has this name now, whatever was called so before.
    QueueTitle.renames.update { it - name }
    return map { it.named(name) }
}

fun MediaItem.named(name: String): MediaItem {
    val extras = Bundle(mediaMetadata.extras ?: Bundle()).apply { putString(EXTRA_QUEUE, name) }
    return buildUpon().setMediaMetadata(mediaMetadata.buildUpon().setExtras(extras).build()).build()
}

/** Keeps the service player's playlist metadata title on [QueueTitle]'s rule. */
class QueueTitleKeeper(
    private val player: Player,
    scope: CoroutineScope,
    private val endless: StateFlow<Boolean>,
) : Player.Listener {
    init {
        player.addListener(this)
        scope.launch { endless.collect { update() } }
        scope.launch { QueueTitle.renames.collect { update() } }
    }

    /** Only when the queue itself changed: the player also reports a change when it learns a song's length. */
    override fun onTimelineChanged(timeline: androidx.media3.common.Timeline, reason: Int) {
        if (reason == Player.TIMELINE_CHANGE_REASON_PLAYLIST_CHANGED) update()
    }

    fun update() {
        val items = (0 until player.mediaItemCount).map(player::getMediaItemAt)
        val title = QueueTitle.of(endless.value, items.map(QueueTitle::entry))
        if (player.playlistMetadata.title?.toString() == title) return
        player.playlistMetadata = MediaMetadata.Builder().setTitle(title).build()
    }
}
