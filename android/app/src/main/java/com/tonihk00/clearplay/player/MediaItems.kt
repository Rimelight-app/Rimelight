package com.tonihk00.clearplay.player

import android.os.Bundle
import androidx.core.net.toUri
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import com.tonihk00.clearplay.data.Downloads
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient

private const val EXTRA_SERVER = "cp.server"

/**
 * Builds a queue item and notes its song in the [SongBook]. The cache key is the song id, so a downloaded song plays from
 * storage whatever bitrate the URL asks for. The stream URL travels in requestMetadata.mediaUri because Media3
 * strips localConfiguration when items cross from the controller to the session; the
 * service puts it back in onAddMediaItems.
 */
@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
fun Song.toMediaItem(client: SubsonicClient?, maxBitRate: Int = 0, format: String? = null): MediaItem {
    SongBook.put(this)
    val stream = when {
        isLocal -> com.tonihk00.clearplay.data.PhoneMusic.uriOf(id)
        client != null -> client.streamUrl(id, maxBitRate, format).toUri()
        // Downloaded song without a server: the URL only names it; the bytes come from storage.
        else -> "${server ?: "http://offline.invalid"}/rest/stream?id=$id".toUri()
    }
    return MediaItem.Builder()
        .setMediaId(id)
        .setUri(stream)
        .setCustomCacheKey(Downloads.cacheKey(id))
        .setRequestMetadata(MediaItem.RequestMetadata.Builder().setMediaUri(stream).build())
        .setMediaMetadata(toMetadata(client))
        .build()
}

fun Song.toMetadata(client: SubsonicClient?): MediaMetadata =
    MediaMetadata.Builder()
        .setTitle(title)
        .setArtist(artist)
        .setAlbumTitle(album)
        .setAlbumArtist(artist)
        .setGenre(genre)
        .setTrackNumber(track)
        .setDiscNumber(discNumber)
        .setRecordingYear(year)
        .setDurationMs(duration * 1000L)
        // content:// (CoverProvider) so Android Auto can show it too; in the app, CoverBitmapLoader
        // loads it through the cover cache (works offline). The app's own screens use coverArt.
        .setArtworkUri(coverArt?.let { CoverUris.uri(ownPackage(), it, client?.server?.baseUrl) })
        .setIsPlayable(true)
        .setIsBrowsable(false)
        .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
        .apply { if (server != null) setExtras(Bundle(2).apply { putString(EXTRA_SERVER, server) }) }
        .build()

/** This app's package (the cover provider's authority); the release id when the app isn't up (plain JVM tests). */
internal fun ownPackage(): String = runCatching { com.tonihk00.clearplay.ClearPlayApp.instance.packageName }.getOrDefault("com.tonihk00.clearplay")

/** The server this item's song came from ([Song.server]), or null. */
val MediaItem.songServer: String? get() = mediaMetadata.extras?.getString(EXTRA_SERVER)

/** The Song a queue item was built from, out of the [SongBook] (falls back to the item's plain metadata). */
fun MediaItem.toSong(): Song {
    val server = songServer
    SongBook.get(mediaId, server)?.let { return it }
    val m = mediaMetadata
    return Song(
        id = mediaId,
        title = m.title?.toString().orEmpty(),
        artist = m.artist?.toString(),
        album = m.albumTitle?.toString(),
        duration = ((m.durationMs ?: 0L) / 1000).toInt(),
        server = server,
    )
}

/**
 * Queue items as the app builds them (PlayerConnection, the car): today's stream bitrate (Wi-Fi or
 * mobile data) and format; downloads play from storage (cache key), phone music from MediaStore.
 */
fun queueItems(songs: List<Song>, client: SubsonicClient?, app: com.tonihk00.clearplay.ClearPlayApp?): List<MediaItem> {
    val bitrate = app?.streamBitrate() ?: 0
    val format = app?.settings?.state?.value?.format?.param
    return songs.map { it.toMediaItem(client, bitrate, format) }
}
