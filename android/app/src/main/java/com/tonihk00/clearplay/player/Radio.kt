package com.tonihk00.clearplay.player

import com.tonihk00.clearplay.data.api.Song

/**
 * Start radio (the desktop's, v0.6.3): a song, an album or an artist becomes a queue of similar
 * songs, which then keeps going with "Keep playing similar music".
 */
object Radio {
    sealed interface Seed {
        /** Shown in "No similar music found for …" and the queue's title ("Radio: …"). */
        val name: String

        data class OfSong(val song: Song) : Seed { override val name get() = song.title }
        data class OfAlbum(val id: String, override val name: String) : Seed
        data class OfArtist(val id: String, override val name: String) : Seed
    }

    /** As many songs as the desktop asks for. */
    const val COUNT = 50

    /** The queue's title in Android Auto. */
    fun title(seed: Seed) = "Radio: ${seed.name}"

    /** "No similar music found for …" (the desktop's message). */
    fun nothingFound(seed: Seed) = "No similar music found for ${seed.name}"

    /** Offered only for server music while the server can be reached (not for phone songs). */
    fun available(online: Boolean, remote: Boolean, song: Song? = null) = online && remote && song?.isLocal != true

    /**
     * Start radio, the same for the app (a song, album or artist menu) and Android Auto (an album's
     * or artist's "Start radio" row), like the desktop: the radio's songs ([queue]); then Keep
     * playing similar music is turned on ([similarOn], the app's setting) and [play] gets the songs
     * with the queue's title ([title]). Nothing found (or the request failed): false, and nothing
     * changed (the setting stays, the queue is untouched); the caller says [nothingFound].
     */
    suspend fun start(
        source: SimilarSource,
        seed: Seed,
        similarOn: suspend () -> Unit,
        play: suspend (songs: List<Song>, title: String) -> Unit,
    ): Boolean {
        val songs = queue(source, seed)
        if (songs.isEmpty()) return false
        similarOn()
        play(songs, title(seed))
        return true
    }

    /**
     * The radio's queue: for a song, the song first, then songs like it (getSimilarSongs); for an
     * album, songs like it (getSimilarSongs with the album's id); for an artist, getSimilarSongs2.
     * Each song once. Empty when nothing came back (or only the seed), or the request failed.
     */
    suspend fun queue(source: SimilarSource, seed: Seed): List<Song> {
        val similar = try {
            when (seed) {
                is Seed.OfSong -> source.similarSongs(seed.song.id, COUNT)
                is Seed.OfAlbum -> source.similarSongs(seed.id, COUNT)
                is Seed.OfArtist -> source.similarSongs2(seed.id, COUNT)
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            emptyList()
        }
        val first = (seed as? Seed.OfSong)?.song
        val all = (listOfNotNull(first) + similar).filter { it.id.isNotBlank() && !it.isLocal }.distinctBy { it.id }
        return if (first != null && all.size <= 1) emptyList() else all
    }
}
