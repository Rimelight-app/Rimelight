package com.tonihk00.clearplay.data

import com.tonihk00.clearplay.data.api.Song

/**
 * What plays now: phone music always; anything while the server answers ([everything]); else what is
 * downloaded, unless Playback source is "Always server". Screens, buttons, Shuffle library and the car all
 * ask this, so none of them offers what then doesn't play.
 */
data class Playable(
    val everything: Boolean = true,
    /** Finished downloads that may play. */
    val songs: Set<String> = emptySet(),
    /** Albums with at least one of them. */
    val albums: Set<String> = emptySet(),
) {
    fun song(s: Song) = song(s.id)
    fun song(id: String) = everything || id in songs || id.startsWith(Song.LOCAL_PREFIX)
    fun album(id: String) = everything || id in albums || id.startsWith(PHONE_ALBUM)

    /** At least one of them plays. */
    fun any(ids: List<String>) = if (everything) ids.isNotEmpty() else ids.any(::song)

    /** Something in the library plays (Shuffle library). */
    val some get() = everything || songs.isNotEmpty()

    /** Those of [list] that play, and where in them the song at [index] is: if it doesn't play, the next one that does. */
    fun of(list: List<Song>, index: Int = 0): Pair<List<Song>, Int> {
        if (everything) return list to index
        val those = ArrayList<Song>()
        var at = -1
        for ((i, s) in list.withIndex()) if (song(s)) {
            if (at < 0 && i >= index) at = those.size
            those += s
        }
        return those to at.coerceAtLeast(0)
    }

    companion object {
        /** Albums of phone music (PhoneMusic). */
        private const val PHONE_ALBUM = "local-album:"

        /** [online]: the server answers. [downloads]: the finished ones. */
        fun of(hasServer: Boolean, online: Boolean, source: PlaybackSource, downloads: List<Song>): Playable = when {
            !hasServer || online -> Playable()
            source == PlaybackSource.Server -> Playable(false)
            else -> Playable(false, downloads.mapTo(HashSet()) { it.id }, downloads.mapNotNullTo(HashSet()) { it.albumId })
        }
    }
}
