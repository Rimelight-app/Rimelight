package com.tonihk00.clearplay

import com.sun.net.httpserver.HttpServer
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.ArtistRef
import com.tonihk00.clearplay.data.api.GenreRef
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpStatusCode
import io.ktor.http.Parameters
import io.ktor.http.headersOf
import io.ktor.http.parseQueryString
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.builtins.ListSerializer
import java.io.IOException
import java.net.InetSocketAddress
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors

/**
 * A server with a library that can change, scan, fail and go away, answering like Navidrome 0.64.2 (its
 * orders, counts and quirks, compared with a real one by scripts/rules_probe.py). Every request is in [log].
 */
class V180Server(songs: List<Song> = library()) {
    @Volatile var songs: List<Song> = songs
        set(value) { field = value; albumsNow = null }
    @Volatile var lastScan: String? = "2026-12-20T08:00:00Z"
    @Volatile var scanning = false
    @Volatile var version = "0.64.2 (10114574)"
    @Volatile var type = "navidrome"
    @Volatile var down = false
    @Volatile var playlists: List<Playlist> = emptyList()
    /** Songs whose file is gone: a playlist still counts them, but getPlaylist leaves them out. */
    @Volatile var missing: Set<String> = emptySet()
    /** Who asks: only its own playlists can be changed. */
    @Volatile var user = "tester"
    /** Its artist pages also list albums on which the artist only performs. */
    @Volatile var participations = false
    @Volatile var sendsTotal = true
    /** The order of a genre's songs: by id in a big library, as they lie in a small one. */
    @Volatile var genresById = true
    /** Sent as the list of all albums instead of the right one (JSON). */
    @Volatile var albumList: String? = null
    /** On a real port only: the picture of a cover in the asked size. Null (also as an answer): an error, as "200 OK". */
    @Volatile var pictures: ((id: String, size: Int?) -> ByteArray?)? = null
    val starredArtists = ArrayList<Artist>()
    val starredAlbums = HashMap<String, String>()
    /** Every request: "getAlbum id=…". */
    val log = CopyOnWriteArrayList<String>()
    /** Called before an answer: throw, or return a body to send instead of the right one. */
    @Volatile var before: suspend (endpoint: String, p: Parameters) -> String? = { _, _ -> null }

    fun asked(endpoint: String) = log.count { it.substringBefore(' ') == endpoint }

    private var albumsNow: List<Album>? = null
    val albums: List<Album>
        get() = albumsNow ?: songs.groupBy { it.albumId!! }.map { (id, s) ->
            val f = s.first()
            Album(
                id = id, name = f.album.orEmpty(), artist = f.displayAlbumArtist ?: f.artist, artistId = f.albumArtists.firstOrNull()?.id ?: f.artistId,
                coverArt = "al-$id", songCount = s.size, duration = s.sumOf { it.duration }, year = s.maxOf { it.year ?: 0 }.takeIf { it > 0 }, genre = f.genre,
                artists = f.albumArtists, genres = s.flatMap { it.genres }.distinct(), created = "2026-0${1 + (id.hashCode() and 7)}-01T00:00:00Z",
                playCount = s.sumOf { it.playCount },
            )
        }.sortedWith(compareBy({ it.name.lowercase() }, { it.id })).also { albumsNow = it }

    private fun albumArtists() = songs.flatMap { s -> s.albumArtists.map { it to s.albumId } }.distinct().groupBy({ it.first }, { it.second })
    private fun pageOf(a: String): List<Album> {
        val ids = songs.filter { s -> s.albumArtists.any { it.id == a } || (participations && s.artists.any { it.id == a }) }.mapTo(HashSet()) { it.albumId }
        return albums.filter { it.id in ids }.sortedWith(compareBy({ "${it.year ?: 0}" }, { it.name }))
    }

    val artists: List<Artist>
        get() = albumArtists().map { (a, own) -> Artist(a.id!!, a.name!!, if (participations) pageOf(a.id!!).size else own.size, "ar-${a.id}") }.sortedBy { it.name.lowercase() }

    private fun <T> list(s: kotlinx.serialization.KSerializer<T>, v: List<T>) = SubsonicClient.json.encodeToString(ListSerializer(s), v)
    private fun <T> one(s: kotlinx.serialization.KSerializer<T>, v: T) = SubsonicClient.json.encodeToString(s, v)

    private fun answer(endpoint: String, p: Parameters): Pair<String, Int?> {
        fun int(k: String, d: Int) = p[k]?.toInt() ?: d
        return when (endpoint) {
            "getScanStatus" -> """"scanStatus":{"scanning":$scanning,"count":${songs.size}${lastScan?.let { ""","lastScan":"$it"""" }.orEmpty()}}""" to null
            "getAlbumList2" -> {
                albumList?.takeIf { p["type"] == "alphabeticalByName" }?.let { return """"albumList2":{"album":$it}""" to albums.size }
                val all = when (p["type"]) {
                    "newest" -> albums.sortedWith(compareByDescending<Album> { it.created }.thenByDescending { it.id })
                    "byYear" -> albums.filter { a -> songs.filter { it.albumId == a.id }.map { it.year ?: 0 }.let { y -> y.min() in int("fromYear", 0)..int("toYear", 0) || y.max() in int("fromYear", 0)..int("toYear", 0) } }
                        .sortedWith(compareBy({ "${it.year ?: 0}" }, { it.name }))
                    else -> albums
                }
                """"albumList2":{"album":${list(Album.serializer(), all.drop(int("offset", 0)).take(minOf(500, int("size", 10))).map { a -> a.copy(starred = starredAlbums[a.id]) })}}""" to all.size
            }
            "getAlbum" -> albums.firstOrNull { it.id == p["id"] }?.let { a ->
                """"album":${one(Album.serializer(), a.copy(song = songs.filter { it.albumId == a.id }.sortedWith(compareBy({ it.discNumber ?: 0 }, { it.track ?: 0 }, { it.artist }, { it.title }))))}""" to null
            } ?: (ERROR_70 to null)
            "getArtists" -> if (songs.isEmpty()) ERROR_70 to null else """"artists":{"index":[{"name":"A","artist":${list(Artist.serializer(), artists)}}]}""" to null
            "getArtist" -> {
                val id = p["id"]!!
                val name = songs.flatMap { it.albumArtists + it.artists }.firstOrNull { it.id == id }?.name ?: return ERROR_70 to null
                val page = pageOf(id)
                """"artist":${one(Artist.serializer(), Artist(id, name, page.size, "ar-$id", album = page))}""" to null
            }
            "getGenres" -> {
                val by = songs.flatMap { s -> s.genres.map { it.name to s } }.groupBy({ it.first }, { it.second })
                val g = by.map { (n, s) -> com.tonihk00.clearplay.data.api.Genre(n, s.size, s.distinctBy { it.albumId }.size) }.sortedWith(compareBy({ -it.songCount }, { -it.albumCount }, { it.value }))
                """"genres":{"genre":${list(com.tonihk00.clearplay.data.api.Genre.serializer(), g)}}""" to null
            }
            "getSongsByGenre" -> {
                val s = songs.filter { s -> s.genres.any { it.name.equals(p["genre"], true) } }.let { l -> if (genresById) l.sortedBy { it.id } else l }.drop(int("offset", 0)).take(minOf(500, int("count", 10)))
                """"songsByGenre":{"song":${list(Song.serializer(), s)}}""" to null
            }
            "search3" -> {
                val q = p["query"].orEmpty().lowercase()
                val hit = if (q.isEmpty()) songs else songs.filter { q in it.title.lowercase() }
                val s = hit.drop(int("songOffset", 0)).take(int("songCount", 20))
                val a = if (q.isEmpty()) emptyList() else albums.filter { q in it.name.lowercase() }.take(int("albumCount", 20))
                """"searchResult3":{"song":${list(Song.serializer(), s)},"album":${list(Album.serializer(), a)}}""" to null
            }
            "getRandomSongs" -> """"randomSongs":{"song":${list(Song.serializer(), songs.shuffled().take(int("size", 10)))}}""" to null
            "getStarred2" -> {
                val s = songs.filter { it.starred != null }.sortedByDescending { it.starred }
                val a = albums.filter { it.id in starredAlbums }.map { it.copy(starred = starredAlbums[it.id]) }
                """"starred2":{"song":${list(Song.serializer(), s)},"album":${list(Album.serializer(), a)},"artist":${list(Artist.serializer(), starredArtists)}}""" to null
            }
            "getPlaylists" -> """"playlists":{"playlist":${list(Playlist.serializer(), playlists.map { it.copy(entry = emptyList()) })}}""" to null
            "getPlaylist" -> playlists.firstOrNull { it.id == p["id"] }?.let { l ->
                val there = l.entry.filter { it.id !in missing }
                """"playlist":${one(Playlist.serializer(), if (there.size == l.entry.size) l else l.copy(entry = there, songCount = there.size, duration = there.sumOf { it.duration }))}""" to null
            } ?: (ERROR_70 to null)
            "createPlaylist" -> {
                val wanted = p.getAll("songId").orEmpty().mapNotNull(::songOf)
                val id = p["playlistId"]
                if (id != null) {
                    val l = playlists.firstOrNull { it.id == id } ?: return ERROR_70 to null
                    if (!l.mine) return ERROR_50 to null
                    // An empty list is ignored, and so is the name; the time moves all the same.
                    change(if (wanted.isEmpty()) l else l.of(wanted))
                    "" to null
                } else {
                    val name = p["name"].orEmpty().ifEmpty { return ERROR_0 to null }
                    val l = Playlist("new${++made}", name, owner = user).of(wanted)
                    playlists = (playlists + l).sortedBy { it.name.lowercase() }
                    change(l)
                    """"playlist":${one(Playlist.serializer(), playlists.first { it.id == l.id })}""" to null
                }
            }
            "updatePlaylist" -> {
                val l = playlists.firstOrNull { it.id == p["playlistId"] } ?: return ERROR_70 to null
                val out = p.getAll("songIndexToRemove").orEmpty().mapTo(HashSet()) { it.toInt() }
                val more = p.getAll("songIdToAdd").orEmpty().mapNotNull(::songOf)
                // (A smart list can be renamed, but not filled.)
                if (!l.mine && (l.owner?.equals(user, true) == false || out.isNotEmpty() || more.isNotEmpty())) return ERROR_50 to null
                val name = p["name"].orEmpty()
                if (name.isEmpty() && out.isEmpty() && more.isEmpty()) return "" to null
                change(l.of(l.entry.filterIndexed { i, _ -> i !in out } + more).let { if (name.isEmpty()) it else it.copy(name = name) })
                "" to null
            }
            "deletePlaylist" -> {
                val l = playlists.firstOrNull { it.id == p["id"] } ?: return ERROR_70 to null
                if (!l.mine) return ERROR_50 to null
                playlists = playlists - l
                "" to null
            }
            "star", "unstar" -> {
                val id = p["id"]!!
                if (songs.none { it.id == id }) return ERROR_70 to null
                songs = songs.map { if (it.id == id) it.copy(starred = if (endpoint == "star") it.starred ?: "2026-12-23T12:00:00Z" else null) else it }
                "" to null
            }
            "setRating" -> {
                if (songs.none { it.id == p["id"] }) return ERROR_70 to null
                songs = songs.map { if (it.id == p["id"]) it.copy(userRating = p["rating"]!!.toInt()) else it }
                "" to null
            }
            "scrobble" -> {
                songs = songs.map { if (it.id == p["id"]) it.copy(playCount = it.playCount + 1, played = java.time.Instant.ofEpochMilli(p["time"]!!.toLong()).toString()) else it }
                "" to null
            }
            else -> "" to null
        }
    }

    private var made = 0
    private var ticks = 0
    /** (Navidrome still knows a song whose file is gone: it can be put into a playlist, and is counted there.) */
    private fun songOf(id: String) = songs.firstOrNull { it.id == id } ?: id.takeIf { it in missing }?.let { Song(id = it, title = "gone", duration = 1) }
    private val Playlist.mine get() = !readonly && (owner == null || owner.equals(user, true))
    private fun Playlist.of(songs: List<Song>) = copy(entry = songs, songCount = songs.size, duration = songs.sumOf { it.duration })

    /** Changes don't move a playlist's time, like two of them within what a server's clock tells apart. */
    var sameTime = false

    /** [l] as it is from now on, changed at a new time. Tests use it for a change made on another device. */
    fun change(l: Playlist) {
        if (sameTime) { playlists = playlists.map { if (it.id == l.id) l else it }; return }
        val at = java.time.Instant.parse("2026-12-24T10:00:00Z").plusSeconds((++ticks).toLong()).plusNanos(120_000_000)
        playlists = playlists.map { if (it.id == l.id) l.copy(changed = "$at") else it }
    }

    private class Reply(val body: String, val total: Int?)

    private suspend fun reply(endpoint: String, p: Parameters): Reply {
        log += endpoint + p.entries().filter { it.key !in LOGIN }.sortedBy { it.key }.joinToString("") { " ${it.key}=${it.value.joinToString(",")}" }
        if (down) throw IOException("no route to the server")
        before(endpoint, p)?.let { return Reply(it, null) }
        if (down) throw IOException("the connection broke")
        val (body, total) = answer(endpoint, p)
        return Reply(whole(body), total.takeIf { sendsTotal })
    }

    private fun whole(body: String) =
        """{"subsonic-response":{"status":"${if (body.startsWith("\"error\"")) "failed" else "ok"}","version":"1.16.1","type":"$type","serverVersion":"$version"${if (body.isEmpty()) "" else ",$body"}}}"""

    /** Does what is asked now and gives the answer: for one that is lost or late ([before]). */
    fun make(endpoint: String, p: Parameters): String = whole(answer(endpoint, p).first)

    private fun io.ktor.client.request.HttpRequestData.asks(): Pair<String, Parameters> {
        val form = (body as? io.ktor.client.request.forms.FormDataContent)?.formData
        return url.encodedPath.substringAfterLast('/') to if (form == null) url.parameters else Parameters.build { appendAll(url.parameters); appendAll(form) }
    }

    private val engine = MockEngine { request ->
        val r = request.asks().let { (endpoint, p) -> reply(endpoint, p) }
        respond(r.body, HttpStatusCode.OK, if (r.total != null) headersOf("x-total-count", "${r.total}") else headersOf())
    }

    fun client(url: String = "http://nd.test", user: String = "tester") = SubsonicClient(ServerConfig(url, user, "t", "s"), HttpClient(engine))

    /** Another device of the same user: always answered at once ([before], [down]), and not in the [log]. */
    fun otherDevice(user: String = "tester") = SubsonicClient(ServerConfig("http://nd.test", user, "t", "s"), HttpClient(MockEngine { r -> respond(r.asks().let { (endpoint, p) -> make(endpoint, p) }) }))

    /** The same server on a real port of this machine, for the whole app; returns its address. While [down] it hangs up. */
    fun listen(): String {
        val s = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        s.executor = Executors.newCachedThreadPool { r -> Thread(r).apply { isDaemon = true } }
        s.createContext("/") { x ->
            try {
                val sent = listOfNotNull(x.requestURI.rawQuery, x.requestBody.readBytes().decodeToString().ifEmpty { null }).joinToString("&")
                val r = runBlocking { reply(x.requestURI.path.substringAfterLast('/'), parseQueryString(sent, limit = 20_000)) }
                r.total?.let { x.responseHeaders.add("x-total-count", "$it") }
                val picture = if (x.requestURI.path.endsWith("/getCoverArt")) parseQueryString(sent).let { p -> pictures?.invoke(p["id"]!!, p["size"]?.toInt()) } else null
                x.responseHeaders.add("Content-Type", if (picture != null) "image/png" else "application/json")
                val body = picture ?: r.body.encodeToByteArray()
                x.sendResponseHeaders(200, body.size.toLong())
                x.responseBody.write(body)
            } catch (_: IOException) {
                // hung up without an answer
            } finally {
                x.close()
            }
        }
        s.start()
        http = s
        return "http://127.0.0.1:${s.address.port}"
    }

    private var http: HttpServer? = null
    fun stop() { http?.stop(0) }

    companion object {
        private val LOGIN = setOf("u", "t", "s", "v", "c", "f")
        private const val ERROR_70 = """"error":{"code":70,"message":"not found"}"""
        private const val ERROR_50 = """"error":{"code":50,"message":"User is not authorized for the given operation"}"""
        private const val ERROR_0 = """"error":{"code":0,"message":"required parameter name is missing"}"""
        /** What search3 answers when the search failed inside the server. */
        const val EMPTY_SEARCH = """{"subsonic-response":{"status":"ok","version":"1.16.1","type":"navidrome","serverVersion":"0.64.2 (10114574)","searchResult3":{}}}"""

        fun song(
            id: String, title: String, album: String, artist: String, track: Int = 1, year: Int? = 2020, genres: List<String> = listOf("Pop"),
            albumArtist: String = artist, guests: List<String> = emptyList(), playCount: Int = 0, starred: String? = null, disc: Int? = null,
        ) = Song(
            id = id, title = title, artist = (listOf(artist) + guests).joinToString(" • "), artistId = "ar-${artist.lowercase()}", album = album, albumId = "al-${album.lowercase()}",
            coverArt = "mf-$id", duration = 100 + track, track = track, discNumber = disc, year = year, genre = genres.firstOrNull(), starred = starred, suffix = "flac",
            bitRate = 900, samplingRate = 44_100, bitDepth = 16, playCount = playCount, size = 1_000_000L + track, contentType = "audio/flac",
            albumArtists = listOf(ArtistRef("ar-${albumArtist.lowercase()}", albumArtist)), displayAlbumArtist = albumArtist, genres = genres.map(::GenreRef),
            artists = (listOf(artist) + guests).map { ArtistRef("ar-${it.lowercase()}", it) },
        )

        /** 3 albums, 7 songs; a guest, two genres on a song, an album over two decades. */
        fun library() = listOf(
            song("s1", "Opening", "Neon Tides", "Mira", 1, 2024, listOf("Synthpop", "Pop")),
            song("s2", "Afterglow", "Neon Tides", "Mira", 2, 2024, listOf("Synthpop"), guests = listOf("Kairo"), playCount = 9),
            song("s3", "Paper Moons", "Paper Moons", "Quiet Hours", 1, 2009, listOf("Indie"), playCount = 3),
            song("s4", "Weathervane", "Paper Moons", "Quiet Hours", 2, 2011, listOf("Indie")),
            song("s5", "Kites", "Paper Moons", "Quiet Hours", 3, 2011, listOf("Indie"), starred = "2026-11-01T00:00:00Z"),
            song("s6", "Morning Field", "Field Notes", "Oda", 1, 1998, listOf("Folk")),
            song("s7", "Ash & Oak", "Field Notes", "Oda", 2, 1998, listOf("Folk")),
        )

        /** [n] songs, 10 to an album, 5 albums to an artist. */
        fun big(n: Int) = List(n) { i ->
            val album = i / 10
            song(
                "id%06d".format((i * 7919L % 1_000_003).toInt()), "${WORDS[i % 17]} ${WORDS[(i / 17) % 17]} ${i % 100}", "Album %05d".format(album), "Artist %04d".format(album / 5),
                i % 10 + 1, 1960 + album % 65, listOf(WORDS[album % 9]), playCount = (i * 31) % 40,
            )
        }

        private val WORDS = listOf("Golden", "Silver", "Tide", "Echo", "Paper", "Winter", "Harbour", "Signal", "Velvet", "Hollow", "Quiet", "River", "Distant", "Ember", "Glass", "North", "Lantern")
    }
}
