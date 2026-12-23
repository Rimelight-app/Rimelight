package com.tonihk00.clearplay.data.api

import com.tonihk00.clearplay.data.library.SearchText

/**
 * Artists in search results, best first: the server returned them by name, so "don" gave
 * Don C / Don Cannon / Don Grolnick / Don Jazzy (0 albums) above Don Toliver (7 albums).
 * Order: how the name matches (exact, then starts with the query, then contains it), then album
 * count (most first); artists with no albums and no songs in the results go last. Otherwise the
 * server's order is kept.
 */
object SearchRanking {
    private fun key(s: String) = SearchText.fold(s.trim())

    /** 0 exact, 1 prefix (of the name or one of its words), 2 contains, 3 no match. */
    fun matchClass(query: String, name: String): Int {
        val q = key(query)
        val n = key(name)
        return when {
            q.isEmpty() -> 3
            n == q -> 0
            n.startsWith(q) -> 1
            n.split(' ', '-', '_', '.', '&', ',').any { it.startsWith(q) } -> 2
            n.contains(q) -> 2
            else -> 3
        }
    }

    fun artists(query: String, artists: List<Artist>, songs: List<Song> = emptyList()): List<Artist> {
        val withSongs = songs.mapNotNullTo(HashSet()) { it.artistId } + songs.mapNotNull { it.artist?.let(::key) }
        fun empty(a: Artist) = a.albumCount == 0 && a.id !in withSongs && key(a.name) !in withSongs
        return artists.withIndex().sortedWith(
            compareBy<IndexedValue<Artist>>({ empty(it.value) }, { matchClass(query, it.value.name) }, { -it.value.albumCount }, { it.index }),
        ).map { it.value }
    }

    /** [r] with its artists ranked for [query] and cut to [keep]. */
    fun ranked(query: String, r: SearchResult, keep: Int): SearchResult = r.copy(artists = artists(query, r.artists, r.songs).take(keep))
}
