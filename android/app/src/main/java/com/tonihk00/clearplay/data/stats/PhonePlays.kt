package com.tonihk00.clearplay.data.stats

import android.util.AtomicFile
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlin.math.abs
import java.io.File

/**
 * How often one song was played on this phone. The id alone doesn't name a phone song for good: Android gives new
 * ones when its list of media is built again, or on a new phone. So the entry knows the song by its tags as well.
 */
@Serializable
data class PhonePlay(
    val id: String,
    val title: String,
    val artist: String? = null,
    val album: String? = null,
    val duration: Int = 0,
    val plays: Int = 0,
    /** What the song's own count was before these (a download brings its server's). */
    val before: Int = 0,
)

/**
 * The play counts nobody else keeps: this phone's own music, and downloads played without a server.
 * They stay in one file on this phone and are not sent anywhere. Statistics without a server is made from them.
 * [load] and [add] read and write the file: not on the main thread.
 */
class PhonePlays(file: File) {
    private val disk = AtomicFile(file)
    private val _all = MutableStateFlow<List<PhonePlay>?>(null)

    /** Null until [load]. */
    val all: StateFlow<List<PhonePlay>?> = _all

    @Synchronized
    fun load(): List<PhonePlay> = _all.value ?: read().also { _all.value = it }

    /** [song] was listened to once more. */
    @Synchronized
    fun add(song: Song) {
        val had = load()
        val at = had.indexOfFirst { it.isStill(song) }
        // The tags as they are now: they may have been corrected since.
        val now = (had.getOrNull(at) ?: PhonePlay(song.id, song.title, before = song.playCount))
            .let { it.copy(title = song.title, artist = song.artist, album = song.album, duration = song.duration, plays = it.plays + 1) }
        val all = if (at < 0) had + now else had.toMutableList().also { it[at] = now }
        _all.value = all
        write(all)
    }

    private fun read(): List<PhonePlay> = runCatching {
        SubsonicClient.json.decodeFromString(ListSerializer(PhonePlay.serializer()), disk.readFully().decodeToString())
    }.getOrDefault(emptyList())

    private fun write(all: List<PhonePlay>) {
        val out = runCatching { disk.startWrite() }.getOrNull() ?: return
        runCatching { out.write(SubsonicClient.json.encodeToString(ListSerializer(PhonePlay.serializer()), all).encodeToByteArray()) }
            .onSuccess { disk.finishWrite(out) }.onFailure { disk.failWrite(out) }
    }
}

/** The same id and the same song: with some of its tags corrected, maybe, but not another one that was given this id later. */
private fun PhonePlay.isStill(s: Song) = id == s.id &&
    (!s.isLocal || abs(duration - s.duration) <= 1 && (title == s.title || artist == s.artist || album == s.album))

private data class Tags(val title: String, val artist: String?, val album: String?, val duration: Int)

private val Song.tags get() = Tags(title, artist, album, duration)
private val PhonePlay.tags get() = Tags(title, artist, album, duration)

/** [songs] with their plays on this phone. Every entry counts for one song only, also when a song is there twice. */
fun withPhonePlays(songs: List<Song>, plays: List<PhonePlay>): List<Song> {
    if (plays.isEmpty()) return songs
    val byId = songs.associateBy { it.id }
    val byTags by lazy { songs.asReversed().filter { it.isLocal }.associateBy { it.tags } }
    val counts = HashMap<String, Int>()
    for (p in plays) {
        val same = byId[p.id]?.takeIf(p::isStill)
        val song = same?.takeIf { !it.isLocal || it.tags == p.tags }
            ?: byTags[p.tags]?.takeIf { p.id.startsWith(Song.LOCAL_PREFIX) }
            ?: same ?: continue
        counts[song.id] = (counts[song.id] ?: 0) + p.before + p.plays
    }
    // A download saved again later may bring a count from its server that has these plays in it already.
    return songs.map { s -> counts[s.id]?.let { s.copy(playCount = maxOf(s.playCount, it)) } ?: s }
}
