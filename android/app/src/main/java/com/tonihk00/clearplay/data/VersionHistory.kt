package com.tonihk00.clearplay.data

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** One version of the app in a few words, for Settings → Version history. */
@Serializable
data class VersionEntry(
    val version: String,
    /** YYYY-MM-DD; null while it isn't released. */
    val date: String? = null,
    val points: List<String>,
    /** GitHub name of whoever had the idea. */
    val credit: String? = null,
)

/** The short history that ships with the app. CHANGELOG.md has the whole story; V181HistoryTest compares the two. */
object VersionHistory {
    const val FILE = "version-history.json"

    private val json = Json { ignoreUnknownKeys = true }

    fun parse(text: String): List<VersionEntry> = json.decodeFromString(text)

    /** Newest first; empty when the file can't be read. Not on the main thread. */
    fun read(context: Context): List<VersionEntry> =
        runCatching { parse(context.assets.open(FILE).bufferedReader().use { it.readText() }) }.getOrDefault(emptyList())
}
