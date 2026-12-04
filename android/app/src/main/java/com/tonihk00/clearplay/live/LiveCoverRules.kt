package com.tonihk00.clearplay.live

import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Song

/**
 * Live album covers: the rules, apart from players and screens (unit-tested). They copy the
 * desktop (v0.6.4: src/api/artworkArtists.ts, src/api/artworkClient.ts).
 */
object LiveCoverRules {
    /** The desktop's live-cover service. */
    const val DEFAULT_SERVICE = "https://artwork.m8tec.top"
    const val SEARCH_PATH = "/api/v1/artwork/search"

    /** At most this many artist names are tried per album. */
    const val MAX_ARTISTS = 3

    /** Which album a place shows and the artist names to look its live cover up with, in order. */
    data class Query(val album: String, val artists: List<String>) {
        /** Per album, not per place: the album page and the now playing bar ask the same. */
        val key: String get() = album.lowercase() + "\n" + artists.joinToString("\n") { it.lowercase() }
    }

    /**
     * The service matches one artist name, so "Kanye West • Ye" finds nothing where "Kanye West"
     * does. Names in order, trimmed, without empty ones or repeats (case-insensitive), at most 3.
     */
    fun candidates(names: List<String?>): List<String> {
        val out = ArrayList<String>()
        val seen = HashSet<String>()
        for (raw in names) {
            val name = raw?.trim().orEmpty()
            val key = name.lowercase()
            if (name.isEmpty() || !seen.add(key)) continue
            out += name
            if (out.size == MAX_ARTISTS) break
        }
        return out
    }

    /** Album places (album page, Albums grid): each album artist, then the album's artist string. */
    fun forAlbum(album: Album): Query? {
        val name = album.name.trim().takeIf { it.isNotEmpty() } ?: return null
        val artists = candidates(album.artists.map { it.name } + album.artist)
        return if (artists.isEmpty()) null else Query(name, artists)
    }

    /**
     * Song places (now playing bar, full player): the album artists of its album first, so every
     * song of an album asks what its album page asks; then the display album artist, then the
     * song's own artist (phone songs, servers without the OpenSubsonic fields).
     */
    fun forSong(song: Song): Query? {
        val name = song.album?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val artists = candidates(song.albumArtists.map { it.name } + song.displayAlbumArtist + song.artist)
        return if (artists.isEmpty()) null else Query(name, artists)
    }

    /** The search request for one artist and album: exactly the desktop's (URLSearchParams artist, album). */
    fun searchUrl(service: String, artist: String, album: String): String {
        val base = service.trimEnd('/')
        return base + SEARCH_PATH + "?artist=" + formEncode(artist) + "&album=" + formEncode(album)
    }

    /** application/x-www-form-urlencoded, as URLSearchParams.toString(): space is +, and * - . _ stay. */
    fun formEncode(s: String): String {
        val sb = StringBuilder()
        for (b in s.toByteArray(Charsets.UTF_8)) {
            val c = b.toInt() and 0xFF
            when {
                c in 'a'.code..'z'.code || c in 'A'.code..'Z'.code || c in '0'.code..'9'.code ||
                    c == '*'.code || c == '-'.code || c == '.'.code || c == '_'.code -> sb.append(c.toChar())
                c == ' '.code -> sb.append('+')
                else -> sb.append('%').append("0123456789ABCDEF"[c shr 4]).append("0123456789ABCDEF"[c and 15])
            }
        }
        return sb.toString()
    }

    /** The answer's stream: `url`, a string containing ".m3u8"; anything else is "none". */
    fun streamOf(body: String): String? = runCatching {
        val o = kotlinx.serialization.json.Json.parseToJsonElement(body) as? kotlinx.serialization.json.JsonObject ?: return null
        val url = (o["url"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content
        url?.takeIf { ".m3u8" in it }
    }.getOrNull()

    /** The desktop's disk key for a found stream: animated-artwork:<artist>:<album>, kebab-cased. */
    fun diskKey(artist: String, album: String) = "animated-artwork:${kebab(artist)}:${kebab(album)}"

    /** lodash kebabCase(deburr(s)), close enough for a cache key: accents dropped, words joined by '-'. */
    fun kebab(s: String): String {
        val plain = java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "")
        // Split camelCase like lodash does, then keep letters and digits.
        val spaced = plain.replace(Regex("([a-z0-9])([A-Z])"), "$1 $2")
        return Regex("[\\p{L}\\p{N}]+").findAll(spaced).joinToString("-") { it.value.lowercase() }
    }

    /** A grid tile: its album, its top and bottom in the grid's viewport, its centre across. */
    data class Tile(val id: String, val top: Int, val bottom: Int, val centreX: Int = 0)

    /**
     * Which tiles of the Albums grid may play: only tiles at least [minVisible] inside the part of
     * the grid nobody covers ([visibleTop]..[visibleBottom]: not under the now playing bar and the
     * tab bar), at most [count], nearest the centre of that part first. [hasStream] filters the
     * tiles whose album has a live cover (tiles without one don't count).
     */
    fun gridChoice(
        tiles: List<Tile>,
        visibleTop: Int,
        visibleBottom: Int,
        centreX: Int,
        count: Int,
        hasStream: (String) -> Boolean = { true },
        minVisible: Float = 0.6f,
    ): List<String> {
        if (visibleBottom <= visibleTop || count <= 0) return emptyList()
        val cy = (visibleTop + visibleBottom) / 2
        return visibleTiles(tiles, visibleTop, visibleBottom, minVisible)
            .filter { hasStream(it.id) }
            .sortedBy { t -> val dy = (t.top + t.bottom) / 2 - cy; val dx = t.centreX - centreX; dx.toLong() * dx + dy.toLong() * dy }
            .take(count)
            .map { it.id }
    }

    /** Tiles at least [minVisible] of their height inside [visibleTop]..[visibleBottom]. */
    fun visibleTiles(tiles: List<Tile>, visibleTop: Int, visibleBottom: Int, minVisible: Float = 0.6f): List<Tile> = tiles.filter { t ->
        val h = (t.bottom - t.top).coerceAtLeast(1)
        val inside = (minOf(t.bottom, visibleBottom) - maxOf(t.top, visibleTop)).coerceAtLeast(0)
        inside >= h * minVisible
    }
}
