package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.Backdrop
import com.tonihk00.clearplay.data.LiveCoverSettings
import com.tonihk00.clearplay.data.LyricsDisplay
import com.tonihk00.clearplay.data.PlaybackSource
import com.tonihk00.clearplay.data.Settings
import com.tonihk00.clearplay.data.SettingsBackup
import com.tonihk00.clearplay.data.StreamFormat
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 1.6.5 §5: every case of settings-backup-cases.json (shared with the desktop app, which copies the
 * file unchanged), plus the "never in the file" scan of a signed-in export.
 */
class SettingsBackupCasesTest {
    private val doc = Json.parseToJsonElement(
        javaClass.classLoader!!.getResourceAsStream("settings-backup-cases.json")!!.readBytes().decodeToString(),
    ).jsonObject
    private val defaults = doc["defaults"]!!.jsonObject

    /** Android's settings from file keys (a test-side mapping, apart from SettingsBackup's own). */
    private fun settingsOf(keys: Map<String, JsonElement>): Settings {
        fun b(k: String) = keys.getValue(k).jsonPrimitive.boolean
        fun i(k: String) = keys.getValue(k).jsonPrimitive.int
        fun s(k: String) = keys.getValue(k).jsonPrimitive.content
        return Settings(
            wifiBitrate = i("shared.streaming.wifiMaxBitRate"),
            mobileBitrate = i("shared.streaming.mobileMaxBitRate"),
            format = StreamFormat.entries.single { it.param == s("shared.streaming.format") },
            backdrop = mapOf("vivid" to Backdrop.Vivid, "balanced" to Backdrop.Balanced, "dim" to Backdrop.Dim, "off" to Backdrop.Off).getValue(s("shared.appearance.backdrop")),
            similarMusic = b("shared.playback.similarMusic"),
            syncQueue = b("shared.playback.continueOnOtherDevices"),
            scrobble = b("shared.scrobbling.enabled"),
            downloadBitrate = i("android.downloadMaxBitRate"),
            downloadWifiOnly = b("android.downloadWifiOnly"),
            theme = when (keys["android.appearance.theme"]?.jsonPrimitive?.content) {
                null, "glass" -> AppTheme.Glass
                "liquid-glass" -> AppTheme.LiquidGlass
                else -> error("Unknown expected Android theme")
            },
            liveBlur = b("android.liveBlur"),
            phoneMusic = b("android.phoneMusic"),
            playbackSource = mapOf("auto" to PlaybackSource.Auto, "server" to PlaybackSource.Server, "downloads" to PlaybackSource.Downloads).getValue(s("android.playbackSource")),
            bitPerfect = b("android.bitPerfect"),
            lyrics = mapOf("auto" to LyricsDisplay.Auto, "lines" to LyricsDisplay.Lines).getValue(s("android.lyricsDisplay")),
            liveCovers = LiveCoverSettings(
                albumPage = b("shared.liveCovers.albumPage"),
                nowPlayingBar = b("shared.liveCovers.nowPlayingBar"),
                fullPlayer = b("shared.liveCovers.fullPlayer"),
                albumsGrid = b("android.liveCovers.albumsGrid"),
                gridCount = i("android.liveCovers.gridCount"),
                mobileData = b("android.liveCovers.mobileData"),
            ),
        )
    }

    private fun flatten(e: JsonElement, prefix: String = "", out: MutableMap<String, JsonElement> = LinkedHashMap()): Map<String, JsonElement> {
        if (e is JsonObject) e.forEach { (k, v) -> flatten(v, if (prefix.isEmpty()) k else "$prefix.$k", out) } else out[prefix] = e
        return out
    }

    private fun inputBytes(case: JsonObject): ByteArray {
        case["inputText"]?.let { return it.jsonPrimitive.content.encodeToByteArray() }
        val input = case["input"]!!
        val pad = case["padTo"]?.jsonPrimitive?.int ?: return input.toString().encodeToByteArray()
        // A top-level "padding" string of spaces, so the UTF-8 file is exactly [pad] bytes.
        val obj = input.jsonObject
        val empty = JsonObject(obj + ("padding" to JsonPrimitive(""))).toString().encodeToByteArray().size
        val padded = JsonObject(obj + ("padding" to JsonPrimitive(" ".repeat(pad - empty)))).toString().encodeToByteArray()
        assertEquals(pad, padded.size)
        return padded
    }

    private fun appliesToAndroid(case: JsonObject) =
        case["appliesTo"]?.jsonArray?.map { it.jsonPrimitive.content }?.contains("android") ?: true

    @Test fun everyCase() {
        val cases = doc["cases"]!!.jsonArray.map { it.jsonObject }
        assertTrue(cases.size >= 30)
        var ran = 0
        for (case in cases) {
            if (!appliesToAndroid(case)) continue
            val name = case["name"]!!.jsonPrimitive.content
            if (case["export"] != null) exportCase(name, case) else importCase(name, case)
            ran++
        }
        assertEquals(cases.count(::appliesToAndroid), ran)
    }

    /** 1.6.6 §1.4: the 26 "server address" cases (13 export, 13 import), counted one by one. */
    @Test fun everyServerAddressCase() {
        val cases = doc["cases"]!!.jsonArray.map { it.jsonObject }.filter { it["name"]!!.jsonPrimitive.content.contains("server address,") }
        val failed = ArrayList<String>()
        for (case in cases) {
            assertTrue(appliesToAndroid(case))
            val name = case["name"]!!.jsonPrimitive.content
            try {
                if (case["export"] != null) exportCase(name, case) else importCase(name, case)
            } catch (e: AssertionError) {
                failed += "$name: ${e.message}"
            }
        }
        assertEquals(26, cases.size)
        assertEquals(13, cases.count { it["export"] != null })
        assertEquals(emptyList<String>(), failed)
        println("server address cases: ${cases.size} passed")
    }

    private fun exportCase(name: String, case: JsonObject) {
        val e = case["export"]!!.jsonObject
        val state = settingsOf(e["state"]!!.jsonObject)
        val server = (e["server"] as? JsonObject)?.let { SettingsBackup.Server(it["url"]!!.jsonPrimitive.content, it["username"]!!.jsonPrimitive.content) }
        val file = Json.parseToJsonElement(SettingsBackup.export(state, server, e["appVersion"]!!.jsonPrimitive.content, e["now"]!!.jsonPrimitive.content)).jsonObject
        case["expectFile"]?.let { assertEquals(name, it, file) }
        val flat = flatten(file)
        case["expectKeys"]?.jsonObject?.forEach { (k, v) -> assertEquals("$name: $k", v, flat[k]) }
        case["expectAbsent"]?.jsonArray?.forEach { k ->
            val key = k.jsonPrimitive.content
            assertFalse("$name: $key present", flat.keys.any { it == key || it.startsWith("$key.") })
        }
        // An export never carries a "desktop" section.
        assertNull(name, file["desktop"])
    }

    private fun importCase(name: String, case: JsonObject) {
        val expect = case["expect"]!!.jsonObject
        val device = case["device"]?.jsonObject
        val currentKeys = LinkedHashMap<String, JsonElement>(defaults).apply { case["current"]?.jsonObject?.let { putAll(it) } }
        val current = settingsOf(currentKeys)
        val r = SettingsBackup.parse(
            inputBytes(case), current,
            signedIn = device?.get("signedIn")?.jsonPrimitive?.boolean ?: true,
            bitPerfectAvailable = device?.get("bitPerfectAvailable")?.jsonPrimitive?.boolean ?: true,
        )
        expect["error"]?.takeIf { it !is JsonNull }?.let { err ->
            assertTrue("$name: expected an error, got $r", r is SettingsBackup.Result.Error)
            r as SettingsBackup.Result.Error
            assertEquals(name, err.jsonPrimitive.content, if (r.kind == SettingsBackup.Result.Kind.Newer) "newer-version" else "not-rimelight")
            assertEquals(name, expect["message"]!!.jsonPrimitive.content, r.message)
            return
        }
        assertTrue("$name: $r", r is SettingsBackup.Result.Ok)
        val restore = (r as SettingsBackup.Result.Ok).restore
        val values = LinkedHashMap(currentKeys).apply { putAll(expect["values"]!!.jsonObject) }
        assertEquals(name, settingsOf(values), restore.settings)
        assertEquals(name, expect["changed"]!!.jsonArray.map { it.jsonPrimitive.content }.sorted(), restore.changes.map { it.key }.sorted())
        assertEquals(name, expect["skipped"]!!.jsonArray.size, restore.skipped)
        val prefill = expect["prefill"]
        if (prefill == null || prefill is JsonNull) assertNull(name, restore.prefill)
        else assertEquals(name, SettingsBackup.Server(prefill.jsonObject["url"]!!.jsonPrimitive.content, prefill.jsonObject["username"]!!.jsonPrimitive.content), restore.prefill)
        expect["preview"]?.let { assertEquals(name, it.jsonPrimitive.content, restore.question) }
    }

    @Test fun signedInExportHasNothingSecret() {
        val never = doc["neverInFile"]!!.jsonObject
        val keys = never["keysContaining"]!!.jsonArray.map { it.jsonPrimitive.content }
        val values = never["valuesContaining"]!!.jsonArray.map { it.jsonPrimitive.content }
        val s = Settings(syncQueue = true, scrobble = true, bitPerfect = true, wifiBitrate = 192)
        val text = SettingsBackup.export(s, SettingsBackup.Server("https://admin:test1234@nd.example.org/rest?u=admin&t=abc&s=def&p=enc:1234", "admin"), "1.6.5", "2026-12-07T10:00:00Z")
        val flat = flatten(Json.parseToJsonElement(text))
        for ((k, v) in flat) {
            val last = k.substringAfterLast('.').lowercase()
            assertFalse("key $k", keys.any { last.contains(it) })
            val str = (v as? JsonPrimitive)?.takeIf { it.isString }?.content ?: continue
            assertFalse("value of $k: $str", values.any { str.contains(it) })
        }
        assertFalse(text.contains("test1234"))
        assertFalse(text.contains("abc"))
        assertEquals("https://nd.example.org/rest", (flat["shared.server.url"] as JsonPrimitive).content)
        // No array anywhere (no queue, history or list data).
        assertFalse(flat.values.any { it is JsonArray })
    }

    @Test fun roundTripEveryValue() {
        // Every allowed value of every key survives export → parse.
        val variants = listOf(
            Settings(),
            Settings(theme = AppTheme.LiquidGlass, lyrics = LyricsDisplay.Lines, wifiBitrate = 320, mobileBitrate = 96, format = StreamFormat.Aac, backdrop = Backdrop.Off, playbackSource = PlaybackSource.Server,
                liveCovers = LiveCoverSettings(albumPage = false, nowPlayingBar = false, fullPlayer = false, albumsGrid = true, gridCount = 1, mobileData = true)),
            Settings(wifiBitrate = 128, mobileBitrate = 256, format = StreamFormat.Mp3, backdrop = Backdrop.Dim, downloadBitrate = 96,
                downloadWifiOnly = false, scrobble = false, liveBlur = false, phoneMusic = false, bitPerfect = true, syncQueue = true, similarMusic = true,
                liveCovers = LiveCoverSettings(gridCount = 8)),
        )
        for (v in variants) {
            val file = SettingsBackup.export(v, null, "1.6.5", "2026-12-07T10:00:00Z").encodeToByteArray()
            val r = SettingsBackup.parse(file, Settings(), signedIn = true, bitPerfectAvailable = true) as SettingsBackup.Result.Ok
            assertEquals(v, r.restore.settings)
            assertEquals(0, r.restore.skipped)
        }
        assertEquals("Rimelight settings 2026-12-07.json", SettingsBackup.fileName("2026-12-07"))
    }
}
