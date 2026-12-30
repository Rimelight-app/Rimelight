package com.tonihk00.clearplay.data

import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.api.lyricsFromText
import kotlinx.serialization.Serializable
import java.io.File

/** A song as the lyrics know it: of [account] (a server and a user, or this phone), with [server] for its download. */
data class LyricsTrack(val account: String, val id: String, val server: String? = null, val media: MediaMark? = null) {
    companion object {
        const val PHONE = "phone"

        /** [song] as [client]'s account plays it; without a server, or from another one, the account isn't known and is none's. */
        fun of(song: Song, client: SubsonicClient?): LyricsTrack {
            if (song.isLocal) return LyricsTrack(PHONE, song.id, media = MediaMark.of(song))
            val own = client?.server?.takeIf { song.server == null || song.server == it.baseUrl }
            return LyricsTrack(if (own != null) "${own.baseUrl}|${own.user}" else "$PHONE|${song.server.orEmpty()}", song.id, song.server ?: own?.baseUrl)
        }
    }
}

/** What tells a music file on this phone from another one that got its number in the media library. */
@Serializable
data class MediaMark(val size: Long, val duration: Int, val title: String, val artist: String?) {
    /** The same recording: a file whose tags were changed still is, one of another length isn't. */
    fun isStill(now: MediaMark) = kotlin.math.abs(duration - now.duration) <= 1 && (size == now.size || title == now.title && artist == now.artist)

    companion object { fun of(s: Song) = MediaMark(s.size, s.duration, s.title, s.artist) }
}

/** Lyrics from a file the listener chose. [revision]: tells it from an earlier import; its correction goes with it. */
@Serializable
data class ImportedLyrics(val lyrics: Lyrics, val name: String, val revision: String, val delayMs: Int = 0)

/**
 * What the listener set for one song on this phone: an imported file, which is shown instead of everything
 * else, and a correction of the server's lyrics, which holds only for the lyrics it was made for ([timing]).
 */
@Serializable
data class OwnLyrics(val imported: ImportedLyrics? = null, val delayMs: Int = 0, val timing: String? = null, val media: MediaMark? = null) {
    /** The correction for the server's (or its download's) [lyrics]. */
    fun delayFor(lyrics: Lyrics): Int = if (delayMs != 0 && timing == timingOf(lyrics)) delayMs else 0

    companion object {
        /** The lines' times: a corrected text keeps the correction, other times don't. */
        fun timingOf(lyrics: Lyrics) = hash(lyrics.lines.joinToString(",") { "${it.timeMs}" })
    }
}

/**
 * [OwnLyrics] in [dir], one file per song in a folder per account. Only on this phone: never sent to a server, not in the
 * settings backup, not in a transfer to another phone. Blocking file I/O.
 */
class OwnLyricsStore(private val dir: File) {
    private val lock = Any()

    private fun folder(account: String) = File(dir, hash(account))
    private fun file(t: LyricsTrack) = File(folder(t.account), hash(t.id) + ".json")

    fun load(t: LyricsTrack): OwnLyrics? = synchronized(lock) {
        runCatching { SubsonicClient.json.decodeFromString(OwnLyrics.serializer(), file(t).readText()) }.getOrNull()
            // Another file has the place of the one this was for.
            ?.takeIf { it.media == null || t.media == null || it.media.isStill(t.media) }
    }

    private fun change(t: LyricsTrack, change: (OwnLyrics) -> OwnLyrics): Boolean = synchronized(lock) {
        val now = change(load(t) ?: OwnLyrics()).copy(media = t.media)
        if (now.imported == null && now.delayMs == 0) return !file(t).exists() || file(t).delete()
        writeWhole(file(t), SubsonicClient.json.encodeToString(OwnLyrics.serializer(), now))
    }

    /** Shows [lyrics] for this song from now on; an earlier import and its correction are gone. False: not saved, all as before. */
    fun import(t: LyricsTrack, lyrics: Lyrics, name: String): Boolean =
        change(t) { it.copy(imported = ImportedLyrics(lyrics, name, java.util.UUID.randomUUID().toString())) }

    fun removeImport(t: LyricsTrack): Boolean = change(t) { it.copy(imported = null) }

    /** Lyrics come [delayMs] later (earlier when negative). [revision]: of the import it is for, null for the server's [lyrics]. */
    fun correct(t: LyricsTrack, lyrics: Lyrics, revision: String?, delayMs: Int): Boolean = change(t) {
        when {
            revision == null -> it.copy(delayMs = delayMs, timing = if (delayMs == 0) null else OwnLyrics.timingOf(lyrics))
            it.imported?.revision == revision -> it.copy(imported = it.imported.copy(delayMs = delayMs))
            else -> it // for a file that is gone
        }
    }

    /** Whether [account] has imported files (asked before signing out: they go with it). */
    fun hasImports(account: String): Boolean = synchronized(lock) {
        folder(account).listFiles()?.any { f -> f.name.endsWith(".json") && runCatching { SubsonicClient.json.decodeFromString(OwnLyrics.serializer(), f.readText()).imported != null }.getOrDefault(false) } == true
    }

    /** Signed out of [account], or its server removed. */
    fun forget(account: String) = synchronized(lock) { folder(account).deleteRecursively(); Unit }
}

/** An .lrc file the listener chose, before anything is changed. */
sealed interface LyricsFile {
    data class Ok(val lyrics: Lyrics) : LyricsFile
    data class Bad(val message: String) : LyricsFile

    companion object {
        const val MAX_BYTES = 1024 * 1024
        private const val MAX_LINES = 10_000
        private val TAG = Regex("""^\s*\[[A-Za-z#][^]:]*:[^]]*]\s*$""")

        /** By what is in it, whatever its name or type says. [bytes]: at most one more than [MAX_BYTES] are looked at. */
        fun read(bytes: ByteArray): LyricsFile {
            if (bytes.size > MAX_BYTES) return Bad("This file is too big. Lyrics can have up to 1 MB.")
            val text = runCatching {
                Charsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT)
                    .onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT).decode(java.nio.ByteBuffer.wrap(bytes)).toString()
            }.getOrNull()?.removePrefix("\uFEFF")
            // A picture or a song can be valid text by chance, but not without control characters.
            if (text == null || text.any { it < ' ' && it != '\n' && it != '\r' && it != '\t' }) return Bad("This isn't a text file in UTF-8.")
            val start = text.trimStart().take(1)
            if (start == "{" || start == "<" && !text.contains("[")) return Bad("This isn't an LRC file.")
            val lyrics = lyricsFromText(text).let { if (it.synced) it else Lyrics(it.lines.filter { l -> !TAG.matches(l.text) }.dropWhile { l -> l.text.isBlank() }.dropLastWhile { l -> l.text.isBlank() }) }
            if (lyrics.lines.none { it.text.isNotBlank() }) return Bad("There are no lyrics in this file.")
            if (lyrics.lines.size > MAX_LINES) return Bad("This file has too many lines for lyrics.")
            return Ok(lyrics)
        }
    }
}
