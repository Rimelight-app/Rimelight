package com.tonihk00.clearplay.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonObject

/**
 * Settings backup file, format v1, shared with Rimelight on the computer (which will implement the
 * same rules and pass the same cases: src/test/resources/settings-backup-cases.json).
 *
 * One JSON object: "format": "rimelight-settings", "version": 1, "exportedAt", "from" {app, version,
 * platform}, "shared" (both apps) and "android" (this app only). This app never writes a "desktop"
 * section and ignores one when reading. Never in the file: passwords, tokens, salts, the queue,
 * play history, caches, downloads, library data, "Continue" bookkeeping (handledChanged).
 *
 * Reading: not a Rimelight file / a newer version → an error and nothing changes; a missing key
 * keeps its setting; an unknown key is ignored; a wrong type or a value outside the allowed list
 * or range is skipped (never clamped) and counted. Pure: no Android types, nothing fetched or
 * followed (data only).
 */
object SettingsBackup {
    const val FORMAT = "rimelight-settings"
    const val VERSION = 1
    const val MAX_BYTES = 256 * 1024
    const val APP = "Rimelight-Android"
    const val PLATFORM = "android"

    /** The bitrate caps both apps offer (kbit/s); 0 = original. */
    val BITRATES = listOf(0, 320, 256, 192, 128, 96)

    const val NOT_RIMELIGHT = "This isn't a Rimelight settings file."
    const val NEWER = "This file was made by a newer Rimelight. Update the app to restore it."

    /** The signed-in server, as the file carries it (never a password or token). */
    data class Server(val url: String, val username: String)

    /** One setting the restore changes, for the preview ("On Wi-Fi: Original → 192"). */
    data class Change(val key: String, val label: String, val from: String, val to: String)

    sealed interface Result {
        data class Ok(val restore: Restore) : Result
        data class Error(val kind: Kind, val message: String) : Result
        enum class Kind { NotRimelight, Newer }
    }

    data class Restore(
        /** The settings after Restore (written in one update). */
        val settings: Settings,
        /** Signed out (no server account): open sign-in with this address and user name. Null when signed in. */
        val prefill: Server?,
        val changes: List<Change>,
        /** Keys in the file that couldn't be used (wrong type, value not allowed). */
        val skipped: Int,
        /** "Rimelight for Android", "Rimelight", … (from "from.app"), or null. */
        val fromApp: String?,
        val fromVersion: String?,
        /** YYYY-MM-DD of "exportedAt", or null. */
        val date: String?,
    ) {
        /** "Restore settings from Rimelight for Android 1.6.5, 2026-12-07?" */
        val question: String
            get() {
                val from = listOfNotNull(fromApp, fromVersion).joinToString(" ").takeIf { it.isNotEmpty() }
                val parts = listOfNotNull(from, date).joinToString(", ")
                return if (parts.isEmpty()) "Restore settings from this file?" else "Restore settings from $parts?"
            }

        val summary: String
            get() = when (changes.size) {
                0 -> "No settings will change."
                1 -> "1 setting will change."
                else -> "${changes.size} settings will change."
            }

        val skippedLine: String?
            get() = when {
                skipped <= 0 -> null
                skipped == 1 -> "1 setting in the file couldn't be used."
                else -> "$skipped settings in the file couldn't be used."
            }
    }

    /** "Rimelight settings 2026-12-07.json". */
    fun fileName(isoDate: String) = "Rimelight settings $isoDate.json"

    // ------------------------------------------------------------------------------------- writing

    /** The file for [s]; [server] is the signed-in server (null: music on this phone / signed out). [now] ISO-8601 UTC. */
    fun export(s: Settings, server: Server?, appVersion: String, now: String): String {
        val root = buildJsonObject {
            put("format", FORMAT)
            put("version", VERSION)
            put("exportedAt", now)
            putJsonObject("from") {
                put("app", APP)
                put("version", appVersion)
                put("platform", PLATFORM)
            }
            putJsonObject("shared") {
                putJsonObject("streaming") {
                    put("wifiMaxBitRate", s.wifiBitrate)
                    put("mobileMaxBitRate", s.mobileBitrate)
                    put("format", s.format.param)
                }
                putJsonObject("appearance") { put("backdrop", backdropKey(s.backdrop)) }
                putJsonObject("playback") {
                    put("similarMusic", s.similarMusic)
                    put("continueOnOtherDevices", s.syncQueue)
                }
                putJsonObject("scrobbling") { put("enabled", s.scrobble) }
                putJsonObject("liveCovers") {
                    put("albumPage", s.liveCovers.albumPage)
                    put("nowPlayingBar", s.liveCovers.nowPlayingBar)
                    put("fullPlayer", s.liveCovers.fullPlayer)
                }
                val clean = server?.let { cleanUrl(it.url) }
                if (server != null && clean != null) {
                    putJsonObject("server") {
                        put("url", clean)
                        put("username", server.username)
                    }
                }
            }
            putJsonObject("android") {
                put("downloadMaxBitRate", s.downloadBitrate)
                put("downloadWifiOnly", s.downloadWifiOnly)
                putJsonObject("appearance") { put("theme", themeKey(s.theme)) }
                put("liveBlur", s.liveBlur)
                put("phoneMusic", s.phoneMusic)
                put("playbackSource", sourceKey(s.playbackSource))
                put("bitPerfect", s.bitPerfect)
                put("lyricsDisplay", lyricsKey(s.lyrics))
                putJsonObject("liveCovers") {
                    put("albumsGrid", s.liveCovers.albumsGrid)
                    put("gridCount", s.liveCovers.gridCount)
                    put("mobileData", s.liveCovers.mobileData)
                }
            }
        }
        return pretty.encodeToString(JsonElement.serializer(), root)
    }

    /**
     * Only scheme, host, port and path of an http(s) address: never a user name / password in the
     * address, a query (t= s= p= …) or a fragment. Null when it isn't http(s).
     */
    fun cleanUrl(raw: String): String? {
        val u = runCatching { java.net.URI(raw.trim()) }.getOrNull() ?: return null
        val scheme = u.scheme?.lowercase() ?: return null
        if (scheme != "http" && scheme != "https") return null
        val host = u.host ?: return null
        val port = if (u.port >= 0) ":${u.port}" else ""
        val path = (u.rawPath ?: "").trimEnd('/')
        return "$scheme://$host$port$path"
    }

    private fun themeKey(theme: AppTheme) = when (theme) {
        AppTheme.Glass -> "glass"
        AppTheme.LiquidGlass -> "liquid-glass"
    }

    private fun backdropKey(b: Backdrop) = when (b) {
        Backdrop.Vivid -> "vivid"
        Backdrop.Balanced -> "balanced"
        Backdrop.Dim -> "dim"
        Backdrop.Off -> "off"
    }

    private fun sourceKey(p: PlaybackSource) = when (p) {
        PlaybackSource.Auto -> "auto"
        PlaybackSource.Server -> "server"
        PlaybackSource.Downloads -> "downloads"
    }

    private fun lyricsKey(l: LyricsDisplay) = when (l) {
        LyricsDisplay.Auto -> "auto"
        LyricsDisplay.Lines -> "lines"
    }

    // ------------------------------------------------------------------------------------- reading

    /**
     * Reads [bytes] (the whole file, or its first [MAX_BYTES] + 1 bytes) against [current].
     * [signedIn]: signed in to a server (the file's server is then ignored, never switched to).
     * [bitPerfectAvailable]: this phone offers the bit-perfect switch (Android 14+); where it
     * doesn't, "bitPerfect": true is skipped, as the switch can't be turned on by hand there.
     */
    fun parse(bytes: ByteArray, current: Settings, signedIn: Boolean, bitPerfectAvailable: Boolean): Result {
        if (bytes.size > MAX_BYTES) return notRimelight()
        val text = runCatching { Charsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes)).toString() }.getOrNull()
            ?: return notRimelight()
        val root = runCatching { Json.parseToJsonElement(text.removePrefix("\uFEFF")) }.getOrNull() as? JsonObject
            ?: return notRimelight()
        if (str(root["format"]) != FORMAT) return notRimelight()
        val version = wholeNumber(root["version"]) ?: return notRimelight()
        if (version < 1) return notRimelight()
        if (version > VERSION) return Result.Error(Result.Kind.Newer, NEWER)

        val r = Reader(current, bitPerfectAvailable)
        val shared = r.section(root, "shared")
        val streaming = r.section(shared, "streaming")
        r.int(streaming, "wifiMaxBitRate", BITRATES) { s, v -> s.copy(wifiBitrate = v) }
        r.int(streaming, "mobileMaxBitRate", BITRATES) { s, v -> s.copy(mobileBitrate = v) }
        r.choice(streaming, "format", StreamFormat.entries.associateBy { it.param }) { s, v -> s.copy(format = v) }
        val appearance = r.section(shared, "appearance")
        r.choice(appearance, "backdrop", Backdrop.entries.associateBy(::backdropKey)) { s, v -> s.copy(backdrop = v) }
        val playback = r.section(shared, "playback")
        r.bool(playback, "similarMusic") { s, v -> s.copy(similarMusic = v) }
        r.bool(playback, "continueOnOtherDevices") { s, v -> s.copy(syncQueue = v) }
        val scrobbling = r.section(shared, "scrobbling")
        r.bool(scrobbling, "enabled") { s, v -> s.copy(scrobble = v) }
        val live = r.section(shared, "liveCovers")
        r.bool(live, "albumPage") { s, v -> s.copy(liveCovers = s.liveCovers.copy(albumPage = v)) }
        r.bool(live, "nowPlayingBar") { s, v -> s.copy(liveCovers = s.liveCovers.copy(nowPlayingBar = v)) }
        r.bool(live, "fullPlayer") { s, v -> s.copy(liveCovers = s.liveCovers.copy(fullPlayer = v)) }
        val server = r.server(r.section(shared, "server"), signedIn)

        val android = r.section(root, "android")
        r.int(android, "downloadMaxBitRate", BITRATES) { s, v -> s.copy(downloadBitrate = v) }
        r.bool(android, "downloadWifiOnly") { s, v -> s.copy(downloadWifiOnly = v) }
        r.choice(r.section(android, "appearance"), "theme", AppTheme.entries.associateBy(::themeKey)) { s, v -> s.copy(theme = v) }
        r.bool(android, "liveBlur") { s, v -> s.copy(liveBlur = v) }
        r.bool(android, "phoneMusic") { s, v -> s.copy(phoneMusic = v) }
        r.choice(android, "playbackSource", PlaybackSource.entries.associateBy(::sourceKey)) { s, v -> s.copy(playbackSource = v) }
        r.bitPerfect(android)
        r.choice(android, "lyricsDisplay", LyricsDisplay.entries.associateBy(::lyricsKey)) { s, v -> s.copy(lyrics = v) }
        val androidLive = r.section(android, "liveCovers")
        r.bool(androidLive, "albumsGrid") { s, v -> s.copy(liveCovers = s.liveCovers.copy(albumsGrid = v)) }
        r.int(androidLive, "gridCount", (LiveCoverSettings.MIN_GRID..LiveCoverSettings.MAX_GRID).toList()) { s, v -> s.copy(liveCovers = s.liveCovers.copy(gridCount = v)) }
        r.bool(androidLive, "mobileData") { s, v -> s.copy(liveCovers = s.liveCovers.copy(mobileData = v)) }

        val from = root["from"] as? JsonObject
        return Result.Ok(
            Restore(
                settings = r.out,
                prefill = server,
                changes = changes(current, r.out),
                skipped = r.skipped,
                fromApp = appName(str(from?.get("app"))),
                fromVersion = str(from?.get("version"))?.takeIf { it.length <= 40 && it.all { c -> c.isLetterOrDigit() || c in ".-+_ " } },
                date = str(root["exportedAt"])?.let { Regex("^(\\d{4}-\\d{2}-\\d{2})T").find(it)?.groupValues?.get(1) },
            ),
        )
    }

    private fun notRimelight() = Result.Error(Result.Kind.NotRimelight, NOT_RIMELIGHT)

    /**
     * A JSON number whose value is whole (1 or 1.0; never the string "1"), as JSON.parse reads it
     * and as [Reader.int] reads the other numbers. "version": 1.0 is version 1 (1.6.6 §1.4: the
     * desktop 0.6.7 can write it so).
     */
    private fun wholeNumber(e: JsonElement?): Int? {
        val p = (e as? JsonPrimitive)?.takeIf { !it.isString && it !is JsonNull } ?: return null
        val d = p.content.toDoubleOrNull()?.takeIf { it.isFinite() && it == kotlin.math.floor(it) && kotlin.math.abs(it) < 1e9 } ?: return null
        return d.toInt()
    }

    private fun appName(app: String?): String? = when (app) {
        null -> null
        APP -> "Rimelight for Android"
        "Rimelight" -> "Rimelight"
        else -> app.takeIf { it.length <= 40 && it.all { c -> c.isLetterOrDigit() || c in ".-_ " } }
    }

    private fun str(e: JsonElement?): String? = (e as? JsonPrimitive)?.takeIf { it.isString }?.contentOrNull

    /** Collects the new settings and counts skipped keys. */
    private class Reader(start: Settings, private val bitPerfectAvailable: Boolean) {
        var out = start
        var skipped = 0

        /** [key] of [parent] as an object; absent → null; not an object → null and skipped. */
        fun section(parent: JsonObject?, key: String): JsonObject? {
            val e = parent?.get(key) ?: return null
            if (e is JsonObject) return e
            skipped++
            return null
        }

        fun bool(o: JsonObject?, key: String, set: (Settings, Boolean) -> Settings) {
            val e = o?.get(key) ?: return
            val v = (e as? JsonPrimitive)?.takeIf { !it.isString && it !is JsonNull }?.booleanOrNull
            if (v == null) skipped++ else out = set(out, v)
        }

        fun int(o: JsonObject?, key: String, allowed: List<Int>, set: (Settings, Int) -> Settings) {
            val e = o?.get(key) ?: return
            val p = (e as? JsonPrimitive)?.takeIf { !it.isString && it !is JsonNull }
            // A number whose value is whole (192 or 192.0; never the string "192"), as JSON.parse reads it.
            val d = p?.content?.toDoubleOrNull()?.takeIf { it.isFinite() && it == kotlin.math.floor(it) && kotlin.math.abs(it) < 1e9 }
            val v = d?.toInt()
            if (v == null || v !in allowed) skipped++ else out = set(out, v)
        }

        fun <T> choice(o: JsonObject?, key: String, values: Map<String, T>, set: (Settings, T) -> Settings) {
            val e = o?.get(key) ?: return
            val v = (e as? JsonPrimitive)?.takeIf { it.isString }?.content?.let(values::get)
            if (v == null) skipped++ else out = set(out, v)
        }

        fun bitPerfect(o: JsonObject?) {
            val e = o?.get("bitPerfect") ?: return
            val v = (e as? JsonPrimitive)?.takeIf { !it.isString && it !is JsonNull }?.booleanOrNull
            when {
                v == null -> skipped++
                v && !bitPerfectAvailable -> skipped++
                else -> out = out.copy(bitPerfect = v)
            }
        }

        /** shared.server: used only while signed out; an address that isn't http(s) is skipped. */
        fun server(o: JsonObject?, signedIn: Boolean): Server? {
            if (o == null) return null
            val urlEl = o["url"]
            val userEl = o["username"]
            var url: String? = null
            if (urlEl != null) {
                val raw = (urlEl as? JsonPrimitive)?.takeIf { it.isString }?.content
                url = raw?.let(::cleanUrl)
                if (url == null) skipped++
            }
            var user: String? = null
            if (userEl != null) {
                user = (userEl as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.length <= 200 }
                if (user == null) skipped++
            }
            if (signedIn || url == null) return null
            return Server(url, user.orEmpty())
        }
    }

    // ------------------------------------------------------------------------------------- preview

    private fun bitrate(b: Int) = if (b == 0) "Original" else "$b kbps"
    private fun onOff(b: Boolean) = if (b) "On" else "Off"

    /** What changes, in the Settings page's words and order. */
    fun changes(a: Settings, b: Settings): List<Change> {
        val out = ArrayList<Change>()
        fun add(key: String, label: String, x: String, y: String) { if (x != y) out += Change(key, label, x, y) }
        add("shared.streaming.wifiMaxBitRate", "Streaming on Wi-Fi", bitrate(a.wifiBitrate), bitrate(b.wifiBitrate))
        add("shared.streaming.mobileMaxBitRate", "Streaming on mobile data", bitrate(a.mobileBitrate), bitrate(b.mobileBitrate))
        add("shared.streaming.format", "Convert to", a.format.label, b.format.label)
        add("android.downloadMaxBitRate", "Download quality", bitrate(a.downloadBitrate), bitrate(b.downloadBitrate))
        add("android.downloadWifiOnly", "Download on Wi-Fi only", onOff(a.downloadWifiOnly), onOff(b.downloadWifiOnly))
        add("android.phoneMusic", "Music on this phone", onOff(a.phoneMusic), onOff(b.phoneMusic))
        add("android.playbackSource", "Playback source", a.playbackSource.label, b.playbackSource.label)
        add("android.bitPerfect", "Bit-perfect USB output", onOff(a.bitPerfect), onOff(b.bitPerfect))
        add("android.lyricsDisplay", "Lyrics", a.lyrics.label, b.lyrics.label)
        add("shared.scrobbling.enabled", "Scrobble plays", onOff(a.scrobble), onOff(b.scrobble))
        add("shared.playback.continueOnOtherDevices", "Continue on other devices", onOff(a.syncQueue), onOff(b.syncQueue))
        add("shared.playback.similarMusic", "Keep playing similar music", onOff(a.similarMusic), onOff(b.similarMusic))
        add("android.appearance.theme", "Theme", a.theme.label, b.theme.label)
        add("shared.appearance.backdrop", "Background", a.backdrop.label, b.backdrop.label)
        add("android.liveBlur", "Live glass blur", onOff(a.liveBlur), onOff(b.liveBlur))
        add("shared.liveCovers.albumPage", "Live covers: album page", onOff(a.liveCovers.albumPage), onOff(b.liveCovers.albumPage))
        add("shared.liveCovers.nowPlayingBar", "Live covers: now playing bar", onOff(a.liveCovers.nowPlayingBar), onOff(b.liveCovers.nowPlayingBar))
        add("shared.liveCovers.fullPlayer", "Live covers: full player", onOff(a.liveCovers.fullPlayer), onOff(b.liveCovers.fullPlayer))
        add("android.liveCovers.albumsGrid", "Live covers: albums grid", onOff(a.liveCovers.albumsGrid), onOff(b.liveCovers.albumsGrid))
        add("android.liveCovers.gridCount", "Live covers: playing at once", a.liveCovers.gridCount.toString(), b.liveCovers.gridCount.toString())
        add("android.liveCovers.mobileData", "Live covers: use mobile data", onOff(a.liveCovers.mobileData), onOff(b.liveCovers.mobileData))
        return out
    }

    private val pretty = Json { prettyPrint = true }

    /** Keys a backup must never contain (tests scan every key and value against these). */
    val NEVER_KEYS = listOf("password", "token", "salt", "handledChanged", "queue", "position", "history", "cache", "downloads")
}
