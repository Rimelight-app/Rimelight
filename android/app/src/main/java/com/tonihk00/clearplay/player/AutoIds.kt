package com.tonihk00.clearplay.player

/**
 * Media ids of Android Auto's browse tree (only there: queue items keep the song id as their
 * media id). Each part is percent-encoded and the parts are joined with `/`; ids from the server,
 * downloads (`song:<id>` albums) and phone music (`local:…`) contain `:` and `/`, so neither is
 * ever a separator inside a part. [AutoIds.parse] never throws: anything malformed is null.
 */
sealed interface AutoId {
    enum class TabKind(val key: String) { Home("home"), Library("library"), Playlists("playlists"), Downloads("downloads") }

    data object Root : AutoId
    /** isRecent root (the system's "recently played" card). */
    data object Recent : AutoId
    /** A message row (Can't reach the server…): neither browsable nor playable. */
    data object Message : AutoId
    data class Tab(val tab: TabKind) : AutoId
    data object LibAlbums : AutoId
    data object LibArtists : AutoId

    enum class LetterList(val key: String) { Albums("albums"), Artists("artists") }

    /**
     * A letter folder of Albums / Artists A–Z (only when the whole list doesn't fit what the car
     * takes, see [AutoLetters]): [top] is A…Z, А…Я, "#" or "other"; [from]/[to] the folded name
     * prefixes of a range inside a letter that was split, [part] > 0 a numbered part of it.
     */
    data class Letter(val list: LetterList, val top: String, val from: String? = null, val to: String? = null, val part: Int = 0) : AutoId
    data object Favourites : AutoId
    data object Resume : AutoId
    data object Shuffle : AutoId
    /** The home-screen widget's play with nothing saved: recently played albums' songs (widget/RecentQueue). */
    data object RecentQueue : AutoId
    /** Home rows: Recently added / Recently played / Most played (getAlbumList2 types). */
    data class AlbumList(val type: String) : AutoId
    data class Artist(val id: String) : AutoId
    data class Album(val id: String) : AutoId
    data class ShuffleAlbum(val id: String) : AutoId
    /** Start radio from an album / an artist (1.6.5): songs like it, then Keep playing similar music. */
    data class RadioAlbum(val id: String) : AutoId
    data class RadioArtist(val id: String) : AutoId
    data class Playlist(val id: String) : AutoId
    data class DownloadedAlbum(val id: String) : AutoId

    /**
     * A song shown in a list: tapping it plays [parent]'s whole list from it. [parent] is one of
     * album / playlist / fav / dl-album / search-album ([parentId] the album of a search result,
     * empty when it has none).
     */
    data class Song(val parent: String, val parentId: String, val songId: String) : AutoId

    companion object {
        const val PARENT_ALBUM = "album"
        const val PARENT_PLAYLIST = "playlist"
        const val PARENT_FAV = "fav"
        const val PARENT_DOWNLOAD = "dl-album"
        const val PARENT_SEARCH = "search-album"
        val SONG_PARENTS = setOf(PARENT_ALBUM, PARENT_PLAYLIST, PARENT_FAV, PARENT_DOWNLOAD, PARENT_SEARCH)
        val ALBUM_LISTS = setOf("newest", "recent", "frequent")
    }
}

object AutoIds {
    fun encode(id: AutoId): String = when (id) {
        AutoId.Root -> "root"
        AutoId.Recent -> "recent"
        AutoId.Message -> "msg"
        is AutoId.Tab -> join("tab", id.tab.key)
        AutoId.LibAlbums -> join("lib", "albums")
        AutoId.LibArtists -> join("lib", "artists")
        is AutoId.Letter -> when {
            id.from == null -> join("lib", id.list.key, "letter", id.top)
            id.part == 0 -> join("lib", id.list.key, "letter", id.top, id.from, id.to.orEmpty())
            else -> join("lib", id.list.key, "letter", id.top, id.from, id.to.orEmpty(), id.part.toString())
        }
        AutoId.Favourites -> "fav"
        AutoId.Resume -> "resume"
        AutoId.Shuffle -> "shuffle"
        AutoId.RecentQueue -> "recent-queue"
        is AutoId.AlbumList -> join("list", id.type)
        is AutoId.Artist -> join("artist", id.id)
        is AutoId.Album -> join("album", id.id)
        is AutoId.ShuffleAlbum -> join("shuffle-album", id.id)
        is AutoId.RadioAlbum -> join("radio-album", id.id)
        is AutoId.RadioArtist -> join("radio-artist", id.id)
        is AutoId.Playlist -> join("playlist", id.id)
        is AutoId.DownloadedAlbum -> join("dl-album", id.id)
        is AutoId.Song -> join("song", id.parent, id.parentId, id.songId)
    }

    fun parse(raw: String?): AutoId? {
        if (raw.isNullOrEmpty()) return null
        val parts = raw.split('/').map { decode(it) ?: return null }
        val kind = parts[0]
        val args = parts.drop(1)
        fun one(): String? = args.singleOrNull()?.takeIf { it.isNotEmpty() }
        return when (kind) {
            "root" -> AutoId.Root.takeIf { args.isEmpty() }
            "recent" -> AutoId.Recent.takeIf { args.isEmpty() }
            "msg" -> AutoId.Message.takeIf { args.isEmpty() }
            "fav" -> AutoId.Favourites.takeIf { args.isEmpty() }
            "resume" -> AutoId.Resume.takeIf { args.isEmpty() }
            "shuffle" -> AutoId.Shuffle.takeIf { args.isEmpty() }
            "recent-queue" -> AutoId.RecentQueue.takeIf { args.isEmpty() }
            "tab" -> one()?.let { k -> AutoId.TabKind.entries.firstOrNull { it.key == k } }?.let { AutoId.Tab(it) }
            "lib" -> if (args.size == 1) {
                when (one()) { "albums" -> AutoId.LibAlbums; "artists" -> AutoId.LibArtists; else -> null }
            } else {
                letter(args)
            }
            "list" -> one()?.takeIf { it in AutoId.ALBUM_LISTS }?.let { AutoId.AlbumList(it) }
            "artist" -> one()?.let { AutoId.Artist(it) }
            "album" -> one()?.let { AutoId.Album(it) }
            "shuffle-album" -> one()?.let { AutoId.ShuffleAlbum(it) }
            "radio-album" -> one()?.let { AutoId.RadioAlbum(it) }
            "radio-artist" -> one()?.let { AutoId.RadioArtist(it) }
            "playlist" -> one()?.let { AutoId.Playlist(it) }
            "dl-album" -> one()?.let { AutoId.DownloadedAlbum(it) }
            "song" -> if (args.size == 3 && args[0] in AutoId.SONG_PARENTS && args[2].isNotEmpty()) AutoId.Song(args[0], args[1], args[2]) else null
            else -> null
        }
    }

    /** lib/<albums|artists>/letter/<top>[/<from>/<to>[/<part>]]; anything else is null. */
    private fun letter(args: List<String>): AutoId.Letter? {
        if (args.size !in setOf(3, 5, 6) || args[1] != "letter") return null
        val list = AutoId.LetterList.entries.firstOrNull { it.key == args[0] } ?: return null
        val top = args[2].takeIf { AutoLetters.isTop(it) } ?: return null
        if (args.size == 3) return AutoId.Letter(list, top)
        val (from, to) = args[3] to args[4]
        if (from.length > MAX_PREFIX || to.length > MAX_PREFIX) return null
        val part = if (args.size == 6) args[5].toIntOrNull()?.takeIf { it in 1..99_999 && it.toString() == args[5] } ?: return null else 0
        return AutoId.Letter(list, top, from, to, part)
    }

    private const val MAX_PREFIX = 200

    private fun join(vararg parts: String) = parts.joinToString("/") { encodePart(it) }

    private const val HEX = "0123456789ABCDEF"

    /** RFC 3986 unreserved characters stay; every other UTF-8 byte becomes %XX. */
    fun encodePart(s: String): String {
        val out = StringBuilder(s.length + 8)
        for (b in s.toByteArray(Charsets.UTF_8)) {
            val c = b.toInt() and 0xFF
            if (unreserved(c)) {
                out.append(c.toChar())
            } else {
                out.append('%').append(HEX[c shr 4]).append(HEX[c and 0xF])
            }
        }
        return out.toString()
    }

    private fun unreserved(c: Int) =
        c in 'A'.code..'Z'.code || c in 'a'.code..'z'.code || c in '0'.code..'9'.code || c == '-'.code || c == '.'.code || c == '_'.code || c == '~'.code

    /** Strict: a stray '%', bad hex, invalid UTF-8 or a character that should have been encoded → null. */
    fun decode(s: String): String? {
        val bytes = java.io.ByteArrayOutputStream(s.length)
        var i = 0
        while (i < s.length) {
            val ch = s[i]
            if (ch == '%') {
                if (i + 2 >= s.length) return null
                val hi = Character.digit(s[i + 1], 16)
                val lo = Character.digit(s[i + 2], 16)
                if (hi < 0 || lo < 0) return null
                bytes.write(hi * 16 + lo)
                i += 3
            } else {
                if (!unreserved(ch.code)) return null
                bytes.write(ch.code)
                i++
            }
        }
        val decoder = Charsets.UTF_8.newDecoder()
            .onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
            .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
        return runCatching { decoder.decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())).toString() }.getOrNull()
    }
}
