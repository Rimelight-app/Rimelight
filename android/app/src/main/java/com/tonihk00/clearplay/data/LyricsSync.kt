package com.tonihk00.clearplay.data

import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.LyricsResult
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.Song

/**
 * Lyrics of downloaded songs follow the server (1.6.6 §1.6). Before, a download saved its lyrics once
 * (Downloads.download, only when no file existed) and the app showed that copy whenever the server's
 * answer was empty or failed, so lyrics added or fixed on the server later never reached it.
 */
object LyricsSync {
    /**
     * What to show for song [id] after the library answered [result]. For a downloaded song asked of
     * the server ([remote]): Found and different from the saved copy → saved; None → the saved copy
     * is deleted; Failed → the saved copy is kept and shown. Offline answers (from the saved copy
     * itself) never change it. Blocking file I/O: call off the main thread.
     */
    fun resolve(result: LyricsResult, remote: Boolean, downloaded: Boolean, saved: LyricsStore, id: String): Lyrics? = when (result) {
        is LyricsResult.Found -> {
            if (remote && downloaded) saved.save(id, result.lyrics)
            result.lyrics
        }
        LyricsResult.None -> {
            if (remote && downloaded) saved.delete(id)
            null
        }
        is LyricsResult.Failed -> saved.load(id)
    }

    /**
     * A download's lyrics (Downloads.download, after the download was asked for): Found → saved,
     * None → no saved copy, Failed → nothing written. Never throws but cancellation.
     */
    suspend fun fill(library: MusicLibrary, songs: List<Song>, saved: LyricsStore) {
        for (s in songs) {
            val r = try {
                library.lyrics(s)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                LyricsResult.Failed(e)
            }
            when (r) {
                is LyricsResult.Found -> saved.save(s.id, r.lyrics)
                LyricsResult.None -> saved.delete(s.id)
                is LyricsResult.Failed -> Unit
            }
        }
    }
}
