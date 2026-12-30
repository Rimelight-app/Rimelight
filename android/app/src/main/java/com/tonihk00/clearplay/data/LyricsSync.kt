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
     * What to show for song [id] of [server] after the library answered [result]. For a downloaded song
     * asked of the server ([remote]): Found and different from the saved copy → saved; None → the saved copy
     * is deleted; Failed → the saved copy is kept and shown. Offline answers (from the saved copy
     * itself) never change it, and neither does an answer to a request that is over ([asked]:
     * [LyricsStore.ask]). Blocking file I/O: call off the main thread.
     */
    fun resolve(
        result: LyricsResult, remote: Boolean, downloaded: Boolean, saved: LyricsStore, id: String,
        server: String? = null, asked: Long? = null,
    ): Lyrics? = when (result) {
        is LyricsResult.Found -> {
            if (remote && downloaded) saved.save(id, result.lyrics, server, asked)
            result.lyrics
        }
        LyricsResult.None -> {
            if (remote && downloaded) saved.delete(id, server, asked)
            null
        }
        is LyricsResult.Failed -> if (downloaded || server == null) saved.load(id, server) else null
    }

    /**
     * A download's lyrics (Downloads.download, after the download was asked for): Found → saved,
     * None → no saved copy, Failed → nothing written. Never throws but cancellation. [wanted]: the
     * download is still there or on its way; asked again before the answer is kept.
     */
    suspend fun fill(library: MusicLibrary, songs: List<Song>, saved: LyricsStore, server: String? = null, wanted: (String) -> Boolean = { true }) {
        for (s in songs) {
            if (!wanted(s.id)) continue
            val asked = saved.ask()
            val r = try {
                library.lyrics(s)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                LyricsResult.Failed(e)
            }
            if (!wanted(s.id)) continue
            when (r) {
                is LyricsResult.Found -> saved.save(s.id, r.lyrics, server, asked)
                LyricsResult.None -> saved.delete(s.id, server, asked)
                is LyricsResult.Failed -> Unit
            }
        }
    }
}
