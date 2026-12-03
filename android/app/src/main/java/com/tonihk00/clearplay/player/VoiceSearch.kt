package com.tonihk00.clearplay.player

import android.app.SearchManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.provider.MediaStore
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaController
import androidx.media3.session.SessionError
import androidx.media3.session.SessionToken
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.withTimeoutOrNull

/**
 * "Play … on Rimelight" from the assistant on the phone (MEDIA_PLAY_FROM_SEARCH, see
 * [com.tonihk00.clearplay.VoiceSearchActivity]): the request becomes the item a car's
 * playFromSearch becomes (an empty media id, the query in requestMetadata.searchQuery and the
 * assistant's MediaStore.EXTRA_MEDIA_* hints in its extras), so [AutoPlay.voice] resolves both
 * the same way. An empty query resumes the saved queue, else shuffles the library.
 */
// Media3's session error callback (and the service's own API) are marked unstable.
@OptIn(UnstableApi::class)
object VoiceSearch {
    /** The hints [AutoPlay.voice] reads (and the focus, kept for completeness). */
    val HINTS = listOf(
        MediaStore.EXTRA_MEDIA_FOCUS,
        MediaStore.EXTRA_MEDIA_ARTIST,
        MediaStore.EXTRA_MEDIA_ALBUM,
        MediaStore.EXTRA_MEDIA_TITLE,
        MediaStore.EXTRA_MEDIA_GENRE,
        AutoPlay.PLAYLIST_EXTRA,
    )

    /** The play request for [intent], or null when it isn't a MEDIA_PLAY_FROM_SEARCH intent. */
    fun request(intent: Intent?): MediaItem? {
        if (intent?.action != MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH) return null
        return request(intent.getStringExtra(SearchManager.QUERY), intent.extras)
    }

    /** [query] (null = nothing asked for) and the hints found in [extras]. */
    fun request(query: String?, extras: Bundle?): MediaItem {
        val hints = Bundle()
        for (key in HINTS) {
            val v = extras?.getString(key)?.trim()
            if (!v.isNullOrEmpty()) hints.putString(key, v)
        }
        return MediaItem.Builder()
            .setMediaId("")
            .setRequestMetadata(
                MediaItem.RequestMetadata.Builder()
                    .setSearchQuery(query?.trim().orEmpty())
                    .setExtras(hints)
                    .build(),
            )
            .build()
    }

    /**
     * Sends [request] to the player service and starts playback there. Returns when the new queue
     * plays, with the message when it couldn't be played ("Couldn't find …"), or after 15 s.
     */
    suspend fun play(context: Context, request: MediaItem): String? {
        val done = CompletableDeferred<String?>()
        val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))
        val c = runCatching {
            MediaController.Builder(context, token)
                .setListener(object : MediaController.Listener {
                    // AutoPlay.NothingToPlay reaches this controller as a session error.
                    override fun onError(controller: MediaController, sessionError: SessionError) {
                        done.complete(sessionError.message.ifEmpty { "Couldn't play this" })
                    }
                })
                .buildAsync().await()
        }.getOrNull() ?: return null
        c.addListener(object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) {
                // The request item has an empty id; the queue it became has song ids.
                val id = player.currentMediaItem?.mediaId
                if (!id.isNullOrEmpty() && player.isPlaying) done.complete(null)
            }
        })
        try {
            c.setMediaItem(request)
            c.prepare()
            c.play()
            return withTimeoutOrNull(PLAY_TIMEOUT_MS) { done.await() }
        } finally {
            c.release()
        }
    }

    const val PLAY_TIMEOUT_MS = 15_000L
}
