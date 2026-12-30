package com.tonihk00.clearplay.data.api

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

/** Lyrics text, plain or LRC, as a file or the legacy getLyrics has it. */
fun lyricsFromText(text: String): Lyrics {
    val lrc = parseLrc(text)
    return Lyrics(if (lrc.isNotEmpty()) lrc else text.lines().map { LyricLine(null, it.trim()) })
}

/**
 * The song's own lyrics in getLyricsBySongId's answer, or null for "lyricsList":{} / no lines. Asked for
 * words, a server also sends translations and pronunciations, as entries of another `kind`: never those.
 * Synced first; of several versions of the same text, the first that has the words' times.
 */
internal fun structuredLyrics(root: JsonObject): Lyrics? {
    val list = (root["lyricsList"] as? JsonObject)?.get("structuredLyrics") as? JsonArray
    val own = list?.map { it.jsonObject }.orEmpty()
        .filter { e -> e["kind"]?.jsonPrimitive?.contentOrNull.let { it.isNullOrBlank() || it == "main" } && (e["line"] as? JsonArray)?.isNotEmpty() == true }
    val best = own.firstOrNull { it.isSynced } ?: own.firstOrNull() ?: return null
    val lyrics = best.lyrics()
    if (!best.isSynced || lyrics.wordSynced) return lyrics
    val texts = lyrics.lines.map { it.text }
    return own.asSequence().filter { it !== best && it.isSynced && it.text("lang") == best.text("lang") }.map { it.lyrics() }
        .firstOrNull { l -> l.wordSynced && l.lines.map { it.text } == texts } ?: lyrics
}

private val JsonObject.isSynced get() = this["synced"]?.jsonPrimitive?.contentOrNull == "true"
private fun JsonObject.text(key: String) = (this[key] as? JsonPrimitive)?.contentOrNull
private fun JsonObject.ms(key: String) = (this[key] as? JsonPrimitive)?.longOrNull

private fun JsonObject.lyrics(): Lyrics {
    val lines = (this["line"] as JsonArray).map { it.jsonObject }
    if (!isSynced) return Lyrics(lines.map { LyricLine(null, it["value"]?.jsonPrimitive?.contentOrNull.orEmpty()) })
    // By the lines' places in the answer, before they are put in order. What isn't as described is only left out.
    val voices = HashMap<Int, ArrayList<JsonObject>>()
    for (c in (this["cueLine"] as? JsonArray).orEmpty()) (c as? JsonObject)?.let { o -> o.ms("index")?.let { voices.getOrPut(it.toInt()) { ArrayList() } += o } }
    val out = lines.mapIndexed { i, o ->
        val start = o["start"]?.jsonPrimitive?.longOrNull
        val value = o["value"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val at = start ?: return@mapIndexed LyricLine(null, value)
        // A server may leave the marks of enhanced LRC in the text; the text shown has none.
        val inline = readWords(value, at)
        val cues = voices[i]?.map { it.voice() }
        val words = if (cues == null || cues.any { it == null }) null else wordsOf(inline.text, at, cues.filterNotNull())
        val end = voices[i]?.mapNotNull { it.ms("end") }?.maxOrNull()
        val (own, other) = LyricLine(at, inline.text, end, words.orEmpty()) to LyricLine(at, inline.text, end, inline.spans)
        if (words == null || inline.spans.isNotEmpty() && settled(listOf(own)).single().spans.isEmpty()) other else own
    }
    return Lyrics(settled(out, ms("offset") ?: 0))
}

/** A cueLine, or null when something in it isn't what the API describes. */
private fun JsonObject.voice(): CueVoice? {
    val cues = (this["cue"] as? JsonArray).orEmpty().map { it.cue() ?: return null }
    return CueVoice(ms("start"), text("value") ?: return null, text("agentId"), cues)
}

private fun JsonElement.cue(): Cue? {
    val o = this as? JsonObject ?: return null
    val from = o.ms("byteStart") ?: return null
    val to = o.ms("byteEnd") ?: return null
    if (from !in 0..Int.MAX_VALUE.toLong() || to !in 0 until Int.MAX_VALUE.toLong()) return null
    return Cue(o.ms("start") ?: return null, o.ms("end"), from.toInt(), to.toInt(), o.text("value"))
}
