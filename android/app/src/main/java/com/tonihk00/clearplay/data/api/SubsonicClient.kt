package com.tonihk00.clearplay.data.api

import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.timeout
import io.ktor.client.request.forms.submitForm
import io.ktor.client.request.get
import io.ktor.client.request.prepareGet
import io.ktor.client.statement.bodyAsBytes
import kotlinx.serialization.json.decodeFromStream
import io.ktor.client.request.parameter
import io.ktor.client.statement.bodyAsText
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * A saved server. Only the Subsonic token (md5(password + salt)) and its salt are
 * kept, never the password itself.
 */
@kotlinx.serialization.Serializable
data class ServerConfig(
    val url: String,
    val user: String,
    val token: String,
    val salt: String,
    val name: String = "",
) {
    val baseUrl get() = url.trimEnd('/')

    companion object {
        fun fromPassword(url: String, user: String, password: String, name: String = ""): ServerConfig {
            val salt = randomSalt()
            return ServerConfig(normalizeUrl(url), user.trim(), md5(password + salt), salt, name)
        }

        fun normalizeUrl(raw: String): String {
            val u = raw.trim().trimEnd('/')
            return if (u.startsWith("http://") || u.startsWith("https://")) u else "http://$u"
        }

        private fun randomSalt(): String {
            val bytes = ByteArray(8).also { SecureRandom().nextBytes(it) }
            return bytes.joinToString("") { "%02x".format(it) }
        }

        fun md5(s: String): String =
            MessageDigest.getInstance("MD5").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
    }
}

/** OpenSubsonic client. All calls are suspend and throw [SubsonicException] on API errors. */
class SubsonicClient(val server: ServerConfig, private val http: HttpClient = defaultHttp) : MusicLibrary, com.tonihk00.clearplay.data.library.LibrarySource, com.tonihk00.clearplay.player.SimilarSource {
    override val hasServer = true
    override val serverAnswers = true

    private fun authQuery(): String =
        "u=${enc(server.user)}&t=${server.token}&s=${server.salt}&v=$API_VERSION&c=$CLIENT"

    /** URL usable outside Ktor (ExoPlayer, Coil). */
    fun url(endpoint: String, vararg params: Pair<String, Any?>): String {
        val extra = params.filter { it.second != null }
            .joinToString("") { "&${it.first}=${enc(it.second.toString())}" }
        return "${server.baseUrl}/rest/$endpoint?${authQuery()}$extra"
    }

    /**
     * [format] only applies with a bitrate cap: Navidrome transcodes songs above the cap.
     * Without a cap it asks for `format=raw`, so the server always sends the original file
     * (a per-player transcoding rule in Navidrome can't sneak in a conversion).
     */
    fun streamUrl(songId: String, maxBitRate: Int = 0, format: String? = null): String =
        if (maxBitRate > 0) url("stream", "id" to songId, "maxBitRate" to maxBitRate, "format" to format)
        else url("stream", "id" to songId, "format" to "raw")

    fun coverUrl(coverArt: String?, size: Int = 300): String? =
        coverArt?.let { url("getCoverArt", "id" to it, "size" to size) }

    /** The cover as it is stored, not resized (and so not compressed again) by the server. */
    fun originalCoverUrl(coverArt: String): String = url("getCoverArt", "id" to coverArt)

    private suspend fun call(endpoint: String, vararg params: Pair<String, Any?>, timeoutMs: Long? = null): JsonObject {
        val text = http.get("${server.baseUrl}/rest/$endpoint") {
            if (timeoutMs != null) timeout { requestTimeoutMillis = timeoutMs }
            parameter("u", server.user)
            parameter("t", server.token)
            parameter("s", server.salt)
            parameter("v", API_VERSION)
            parameter("c", CLIENT)
            parameter("f", "json")
            for ((k, v) in params) if (v != null) parameter(k, v)
        }.bodyAsText()
        return checked(json.parseToJsonElement(text))
    }

    /**
     * One-pass decoding for the heavy calls: the response bytes go straight into the typed
     * envelope (no String, no JsonElement tree), with the same status="failed" → SubsonicException
     * handling as [call]. A server that sends a single object where a list belongs (old Subsonic
     * JSON) fails to decode; that call is then made again on the generic path.
     */
    @OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
    private suspend fun <T> typed(endpoint: String, vararg params: Pair<String, Any?>, generic: suspend () -> T, total: (Int?) -> Unit = {}, pick: (TypedResponse) -> T): T {
        if (!typedDecoding) return generic()
        val root = try {
            http.prepareGet("${server.baseUrl}/rest/$endpoint") {
                parameter("u", server.user)
                parameter("t", server.token)
                parameter("s", server.salt)
                parameter("v", API_VERSION)
                parameter("c", CLIENT)
                parameter("f", "json")
                for ((k, v) in params) if (v != null) parameter(k, v)
            }.execute { response ->
                // The body as bytes (cancellable, unlike a blocking stream over the channel), then
                // decoded in one pass off the main thread.
                val bytes = response.bodyAsBytes()
                total(response.headers[TOTAL_COUNT]?.toIntOrNull())
                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) {
                    java.io.ByteArrayInputStream(bytes).use { json.decodeFromStream(TypedRoot.serializer(), it) }
                }
            }
        } catch (e: kotlinx.serialization.SerializationException) {
            return generic()
        }
        val r = root.response ?: throw SubsonicException(-1, "Not a Subsonic server")
        r.serverVersion?.let { serverVersion = it }
        r.type?.let { serverType = it }
        if (r.status != "ok") throw SubsonicException(r.error?.code ?: -1, r.error?.message ?: "Server error")
        return pick(r)
    }

    /** One-pass typed decoding for the heavy calls (tests compare it with the generic path). */
    @Volatile internal var typedDecoding = true

    /** The subsonic-response object of an answer; throws [SubsonicException] unless status is ok. */
    private fun checked(answer: JsonElement): JsonObject {
        val root = (answer as? JsonObject)?.get("subsonic-response") as? JsonObject
            ?: throw SubsonicException(-1, "Not a Subsonic server")
        root["serverVersion"]?.jsonPrimitive?.contentOrNull?.let { serverVersion = it }
        root["type"]?.jsonPrimitive?.contentOrNull?.let { serverType = it }
        if (root["status"]?.jsonPrimitive?.contentOrNull != "ok") {
            val err = root["error"]?.jsonObject
            throw SubsonicException(
                err?.get("code")?.jsonPrimitive?.intOrNull ?: -1,
                err?.get("message")?.jsonPrimitive?.contentOrNull ?: "Server error",
            )
        }
        return root
    }

    private inline fun <reified T> JsonObject.list(vararg path: String): List<T> {
        var el: JsonElement? = this
        for (p in path) el = (el as? JsonObject)?.get(p)
        return when (el) {
            is JsonArray -> el.map { json.decodeFromJsonElement<T>(it) }
            is JsonObject -> listOf(json.decodeFromJsonElement<T>(el))
            else -> emptyList()
        }
    }

    private inline fun <reified T> JsonObject.obj(key: String): T =
        json.decodeFromJsonElement(this[key] ?: throw SubsonicException(70, "Not found"))

    /** Navidrome's version from the last answer (`serverVersion`, e.g. "0.64.2 (10114574)"), or null before any. */
    @Volatile override var serverVersion: String? = null
        private set

    /** OpenSubsonic `type` from the last answer, e.g. "navidrome". */
    @Volatile override var serverType: String? = null
        private set

    suspend fun ping() { call("ping") }

    @Volatile private var extensionNames: Set<String>? = null

    /**
     * The server's OpenSubsonic extensions (getOpenSubsonicExtensions), e.g. playbackReport,
     * indexBasedQueue. Asked once per server (this client is per server) and cached; a failed
     * check (offline) is asked again next time and answers an empty set meanwhile.
     */
    suspend fun extensions(): Set<String> {
        extensionNames?.let { return it }
        val r = runCatching { call("getOpenSubsonicExtensions") }.getOrNull() ?: return emptySet()
        val names = (r["openSubsonicExtensions"] as? JsonArray)
            ?.mapNotNull { (it as? JsonObject)?.get("name")?.jsonPrimitive?.contentOrNull }.orEmpty().toSet()
        return names.also { extensionNames = it }
    }

    /** Whether the server takes [reportPlayback] (OpenSubsonic `playbackReport`, Navidrome 0.62+). */
    suspend fun supportsPlaybackReport(): Boolean = "playbackReport" in extensions()

    /** Cached answer of [supportsPlaybackReport], or null if not asked yet. */
    val playbackReportKnown: Boolean? get() = extensionNames?.let { "playbackReport" in it }

    override suspend fun albumList(type: String, size: Int, offset: Int, genre: String?): List<Album> =
        typed(
            "getAlbumList2", "type" to type, "size" to size, "offset" to offset, "genre" to genre,
            generic = {
                call("getAlbumList2", "type" to type, "size" to size, "offset" to offset, "genre" to genre)
                    .list<Album>("albumList2", "album")
            },
        ) { it.albumList2?.album.orEmpty() }

    /**
     * One page of all albums by name (at most 500) with the server's exact number of them. A server that
     * doesn't send that number can't prove a list complete ([com.tonihk00.clearplay.data.library.SyncRules]).
     */
    override suspend fun albumPage(size: Int, offset: Int): AlbumPage {
        var total: Int? = null
        val albums = typed(
            "getAlbumList2", "type" to "alphabeticalByName", "size" to size, "offset" to offset,
            generic = { albumList("alphabeticalByName", size, offset, null) },
            total = { total = it },
        ) { it.albumList2?.album.orEmpty() }
        return AlbumPage(albums, total)
    }

    override suspend fun album(id: String): Album =
        typed("getAlbum", "id" to id, generic = { call("getAlbum", "id" to id).obj<Album>("album") }) {
            it.album ?: throw SubsonicException(70, "Not found")
        }

    override suspend fun artists(): List<Artist> {
        val idx = call("getArtists")["artists"]?.jsonObject?.get("index")?.jsonArray ?: return emptyList()
        return idx.flatMap { i ->
            (i.jsonObject["artist"] as? JsonArray)?.map { json.decodeFromJsonElement<Artist>(it) } ?: emptyList()
        }
    }

    override suspend fun artist(id: String): Artist = call("getArtist", "id" to id).obj("artist")

    override suspend fun search(query: String, songs: Int, albums: Int, artists: Int): SearchResult =
        typed(
            "search3", "query" to query, "songCount" to songs, "albumCount" to albums, "artistCount" to artists,
            generic = {
                val r = call("search3", "query" to query, "songCount" to songs, "albumCount" to albums, "artistCount" to artists)
                SearchResult(
                    artists = r.list("searchResult3", "artist"),
                    albums = r.list("searchResult3", "album"),
                    songs = r.list("searchResult3", "song"),
                )
            },
        ) { SearchResult(it.searchResult3?.artist.orEmpty(), it.searchResult3?.album.orEmpty(), it.searchResult3?.song.orEmpty()) }

    /** Songs list for the library: an empty search3 query returns every song on Navidrome. */
    override suspend fun songs(size: Int, offset: Int): List<Song> =
        typed(
            "search3", "query" to "", "songCount" to size, "songOffset" to offset, "albumCount" to 0, "artistCount" to 0,
            generic = {
                call("search3", "query" to "", "songCount" to size, "songOffset" to offset, "albumCount" to 0, "artistCount" to 0)
                    .list<Song>("searchResult3", "song")
            },
        ) { it.searchResult3?.song.orEmpty() }

    override suspend fun playlists(): List<Playlist> = call("getPlaylists").list("playlists", "playlist")

    override suspend fun playlist(id: String): Playlist =
        typed("getPlaylist", "id" to id, generic = { call("getPlaylist", "id" to id).obj<Playlist>("playlist") }) {
            it.playlist ?: throw SubsonicException(70, "Not found")
        }

    override suspend fun starred(): Starred =
        typed(
            "getStarred2",
            generic = {
                val r = call("getStarred2")
                Starred(r.list("starred2", "artist"), r.list("starred2", "album"), r.list("starred2", "song"))
            },
        ) { Starred(it.starred2?.artist.orEmpty(), it.starred2?.album.orEmpty(), it.starred2?.song.orEmpty()) }

    override suspend fun genres(): List<Genre> =
        call("getGenres").list<Genre>("genres", "genre").sortedByDescending { it.songCount }

    override suspend fun songsByGenre(genre: String, count: Int, offset: Int): List<Song> =
        call("getSongsByGenre", "genre" to genre, "count" to count, "offset" to offset).list("songsByGenre", "song")

    override suspend fun randomSongs(size: Int, genre: String?): List<Song> =
        call("getRandomSongs", "size" to size, "genre" to genre).list("randomSongs", "song")

    /**
     * Songs like a song (or an album, by its id): Navidrome's agents, else its own fallback.
     * The first answer for a seed can take Navidrome longer than [REQUEST_TIMEOUT_MS] (it asks Deezer /
     * Last.fm / ListenBrainz for similar artists and their top songs; later answers come from its cache),
     * so these two wait up to [SIMILAR_TIMEOUT_MS], like the desktop, which sets no limit of its own.
     */
    override suspend fun similarSongs(id: String, count: Int): List<Song> =
        call("getSimilarSongs", "id" to id, "count" to count, timeoutMs = SIMILAR_TIMEOUT_MS).list("similarSongs", "song")

    /** Songs like an artist (the same longer wait as [similarSongs]). */
    override suspend fun similarSongs2(artistId: String, count: Int): List<Song> =
        call("getSimilarSongs2", "id" to artistId, "count" to count, timeoutMs = SIMILAR_TIMEOUT_MS).list("similarSongs2", "song")

    override suspend fun albumsByYear(from: Int, to: Int): List<Album> =
        call("getAlbumList2", "type" to "byYear", "fromYear" to from, "toYear" to to, "size" to 500).list("albumList2", "album")

    /** All songs in pages of 500, four requests at a time (the desktop's getAllSongs, shared with Statistics). */
    override suspend fun allSongs(onProgress: (Int) -> Unit): List<Song> =
        com.tonihk00.clearplay.data.stats.fetchAllSongs({ offset -> songs(com.tonihk00.clearplay.data.stats.STATS_PAGE, offset) }, onProgress)

    /** Starts a library scan (Navidrome: admin accounts only). */
    suspend fun startScan(full: Boolean = false): ScanStatus = scanStatusOf(call("startScan", "fullScan" to full.takeIf { it }))

    override suspend fun scanStatus(): ScanStatus = scanStatusOf(call("getScanStatus"))

    private fun scanStatusOf(r: JsonObject): ScanStatus {
        val o = r["scanStatus"]?.jsonObject
        return ScanStatus(
            scanning = o?.get("scanning")?.jsonPrimitive?.contentOrNull == "true",
            count = o?.get("count")?.jsonPrimitive?.intOrNull ?: 0,
            lastScan = o?.get("lastScan")?.jsonPrimitive?.contentOrNull,
        )
    }

    suspend fun star(id: String) { call("star", "id" to id) }
    suspend fun unstar(id: String) { call("unstar", "id" to id) }

    /** 0 clears the rating. */
    suspend fun setRating(id: String, rating: Int) { call("setRating", "id" to id, "rating" to rating.coerceIn(0, 5)) }

    suspend fun scrobble(id: String, submission: Boolean, timeMs: Long = System.currentTimeMillis()) {
        call("scrobble", "id" to id, "submission" to submission, "time" to timeMs)
    }

    /**
     * OpenSubsonic reportPlayback: the live player state for the server's Now Playing.
     * Always sent with ignoreScrobble=true: plays are counted only by [scrobble] with
     * submission=true (Navidrome would otherwise also count a play on "stopped" past half the song).
     */
    suspend fun reportPlayback(id: String, state: String, positionMs: Long, playbackRate: Float = 1f) {
        call(
            "reportPlayback",
            "mediaId" to id, "mediaType" to "song", "positionMs" to positionMs.coerceAtLeast(0),
            "state" to state, "playbackRate" to playbackRate, "ignoreScrobble" to true,
        )
    }

    /**
     * Form POST (application/x-www-form-urlencoded): every parameter, login included, goes in the
     * body, so long lists (1 000 song ids of 128 bits ≈ 30 KB) never hit URL length limits and
     * nothing is in the URL. Navidrome lists this as the `formPost` extension.
     */
    private suspend fun post(endpoint: String, params: List<Pair<String, String>>): JsonObject {
        val form = io.ktor.http.Parameters.build {
            append("u", server.user)
            append("t", server.token)
            append("s", server.salt)
            append("v", API_VERSION)
            append("c", CLIENT)
            append("f", "json")
            for ((k, v) in params) append(k, v)
        }
        val text = http.submitForm("${server.baseUrl}/rest/$endpoint", form).bodyAsText()
        return checked(json.parseToJsonElement(text))
    }

    /**
     * Saves the play queue on the server: savePlayQueueByIndex (the right copy of a song that is
     * in the queue twice) when the server lists `indexBasedQueue`, else savePlayQueue with the
     * current song's id. [currentIndex] is 0-based into [ids].
     */
    suspend fun savePlayQueue(ids: List<String>, currentIndex: Int, positionMs: Long) {
        require(currentIndex in ids.indices)
        val pairs = ids.map { "id" to it }
        if (INDEX_QUEUE in extensions()) {
            post("savePlayQueueByIndex", pairs + listOf("currentIndex" to "$currentIndex", "position" to "${positionMs.coerceAtLeast(0)}"))
        } else {
            post("savePlayQueue", pairs + listOf("current" to ids[currentIndex], "position" to "${positionMs.coerceAtLeast(0)}"))
        }
    }

    // ---- playlists: form POSTs, so a long list never makes a URL too long ----

    /** Makes a playlist of [songs]; the answer is the new list (null from a server that doesn't send it). */
    suspend fun createPlaylist(name: String, songs: List<String>): Playlist? {
        val r = post("createPlaylist", listOf("name" to name) + songs.map { "songId" to it })
        return if (r["playlist"] is JsonObject) r.obj<Playlist>("playlist") else null
    }

    /** [songs] become the whole list. Never an empty one: Navidrome ignores that and answers "ok" ([updatePlaylist] takes the last songs out). */
    suspend fun replacePlaylist(id: String, songs: List<String>) {
        require(songs.isNotEmpty())
        post("createPlaylist", listOf("playlistId" to id) + songs.map { "songId" to it })
    }

    /** [remove]: places in the server's own list, which also counts songs whose file is missing ([playlist] leaves those out). */
    suspend fun updatePlaylist(id: String, name: String? = null, add: List<String> = emptyList(), remove: Iterable<Int> = emptyList()) {
        post(
            "updatePlaylist",
            listOf("playlistId" to id) + listOfNotNull(name?.let { "name" to it }) + add.map { "songIdToAdd" to it } + remove.map { "songIndexToRemove" to "$it" },
        )
    }

    suspend fun deletePlaylist(id: String) { post("deletePlaylist", listOf("id" to id)) }

    /**
     * The queue saved on the server (by any client), with the current song as an index. An empty
     * queue has no entries. Entries come back as songs of this server.
     */
    suspend fun playQueue(): SavedPlayQueue {
        val byIndex = INDEX_QUEUE in extensions()
        val r = call(if (byIndex) "getPlayQueueByIndex" else "getPlayQueue")
        val q = r[if (byIndex) "playQueueByIndex" else "playQueue"] as? JsonObject ?: return SavedPlayQueue()
        val entries = q.list<Song>("entry").map { it.copy(server = server.baseUrl) }
        val currentIndex = if (byIndex) {
            q["currentIndex"]?.jsonPrimitive?.intOrNull ?: 0
        } else {
            val current = q["current"]?.jsonPrimitive?.contentOrNull
            entries.indexOfFirst { it.id == current }.coerceAtLeast(0)
        }
        return SavedPlayQueue(
            entries = entries,
            currentIndex = currentIndex,
            positionMs = q["position"]?.jsonPrimitive?.longOrNull ?: 0L,
            changed = q["changed"]?.jsonPrimitive?.contentOrNull.orEmpty(),
            changedBy = q["changedBy"]?.jsonPrimitive?.contentOrNull.orEmpty(),
        )
    }

    /** getNowPlaying: who plays what where (playerName, state and positionMs need `playbackReport`). */
    suspend fun nowPlaying(): List<NowPlayingEntry> {
        val r = call("getNowPlaying")
        return (r["nowPlaying"] as? JsonObject)?.list<JsonObject>("entry").orEmpty().map { e ->
            NowPlayingEntry(
                username = e["username"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                playerName = e["playerName"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                state = e["state"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                positionMs = e["positionMs"]?.jsonPrimitive?.longOrNull ?: 0L,
                song = json.decodeFromJsonElement<Song>(e).copy(server = server.baseUrl),
            )
        }
    }

    /** One song (getSong); throws SubsonicException code 70 when the server doesn't have it. */
    suspend fun song(id: String): Song = call("getSong", "id" to id).obj<Song>("song").copy(server = server.baseUrl)

    /**
     * Synced lyrics first (OpenSubsonic getLyricsBySongId, which Navidrome fills from embedded tags and
     * sidecar files), with the words' times where the server has them (enhanced, 1.8.2: servers that don't
     * know it leave it out of their answer), then the legacy getLyrics text, parsed as LRC when it
     * carries timestamps. [LyricsResult.None] only when the server answered that it has none;
     * [LyricsResult.Failed] for no answer (network, timeout, HTTP error, a body that isn't the
     * server's JSON, a refused login, an error status of getLyrics). A server without getLyricsBySongId
     * (another error status) is asked the legacy way.
     */
    override suspend fun lyrics(song: Song): LyricsResult {
        val structured = try {
            try {
                call("getLyricsBySongId", "id" to song.id, "enhanced" to true)
            } catch (e: SubsonicException) {
                // It says that it doesn't take the new parameter: once more without.
                if (e.code in LOGIN_ERRORS || !NOT_KNOWN.containsMatchIn(e.message)) throw e
                call("getLyricsBySongId", "id" to song.id)
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: SubsonicException) {
            if (e.code in LOGIN_ERRORS) return LyricsResult.Failed(e)
            null // answered, but without OpenSubsonic lyrics: the legacy call decides
        } catch (e: Exception) {
            return LyricsResult.Failed(e)
        }
        if (structured != null) {
            val found = try {
                off { structuredLyrics(structured) }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                return LyricsResult.Failed(e) // an answer that isn't what the API describes
            }
            if (found != null) return LyricsResult.Found(found)
        }
        // No artist: nothing to ask the legacy way. The server's "none" stands only if it answered above.
        val artist = song.artist ?: return if (structured != null) LyricsResult.None else LyricsResult.Failed(null)
        val legacy = try {
            call("getLyrics", "artist" to artist, "title" to song.title)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            return LyricsResult.Failed(e)
        }
        val text = try {
            (legacy["lyrics"] as? JsonObject)?.get("value")?.jsonPrimitive?.contentOrNull
        } catch (e: Exception) {
            return LyricsResult.Failed(e)
        }
        if (text.isNullOrBlank()) return LyricsResult.None
        return LyricsResult.Found(off { lyricsFromText(text) })
    }

    /** Reading a long song's words isn't work for the thread that draws. */
    private suspend fun <T> off(block: () -> T): T = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) { block() }

    companion object {
        /** Error codes about who asks (and 50, not allowed): no answer about the lyrics. */
        private val LOGIN_ERRORS = setOf(40, 41, 42, 43, 44, 50)
        private val NOT_KNOWN = Regex("enhanced|(unknown|unsupported|unexpected|invalid) (query )?(parameter|argument)", RegexOption.IGNORE_CASE)

        const val API_VERSION = "1.16.1"
        const val CLIENT = "Rimelight-Android"
        private const val INDEX_QUEUE = "indexBasedQueue"
        private const val TOTAL_COUNT = "x-total-count"

        val json = Json {
            ignoreUnknownKeys = true
            coerceInputValues = true
            isLenient = true
        }

        /** Every request's limit, except the similar songs ([SIMILAR_TIMEOUT_MS]). */
        const val REQUEST_TIMEOUT_MS = 20_000L

        /** getSimilarSongs / getSimilarSongs2: Navidrome's first answer for a seed can take longer than 20 s. */
        const val SIMILAR_TIMEOUT_MS = 60_000L

        val defaultHttp: HttpClient by lazy {
            HttpClient(OkHttp) {
                install(HttpTimeout) {
                    connectTimeoutMillis = 8_000
                    requestTimeoutMillis = REQUEST_TIMEOUT_MS
                }
                expectSuccess = false
            }
        }

        private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
    }
}
