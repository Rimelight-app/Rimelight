package com.tonihk00.clearplay.ui.shell

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.data.LyricsSync
import com.tonihk00.clearplay.data.LyricsTrack
import com.tonihk00.clearplay.data.OwnLyrics
import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.LyricsResult
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.player.LyricsSource
import com.tonihk00.clearplay.ui.player.LyricsState
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Lyrics for the current song: a file the listener imported for it; else the copy saved with its download,
 * at once, while the server is asked (1.8.2); then what the server answers (a downloaded song's saved copy
 * follows it: LyricsSync). An answer that says the same changes nothing on screen.
 *
 * Asked again each time a song starts (also the same song played again or repeated: 1.6.7 §2), not on
 * pause/resume or a seek. The same song keeps its lyrics on screen while asking (no Loading in between).
 * Work for a song or an account that is no longer the current one is cancelled, and what it still writes is
 * refused by the store ([com.tonihk00.clearplay.data.LyricsStore.ask]).
 */
@Stable
internal class CurrentLyrics(private val app: ClearPlayApp) {
    var state by mutableStateOf<LyricsState>(LyricsState.None)
        private set
    /** The song [state] is about. */
    var track: LyricsTrack? = null
        private set
    /** Goes up when the listener wants it looked at again (Retry, an import, its removal). */
    var asks by mutableIntStateOf(0)
        private set
    private var asking = false

    /** Asks for the current song once more; taps while it is being asked for are one. */
    fun retry() {
        if (asking) return
        asking = true
        if (state == LyricsState.Failed) state = LyricsState.Loading
        asks++
    }

    private suspend fun <T> io(block: () -> T): T = withContext(Dispatchers.IO) { block() }

    suspend fun follow(song: Song?, library: MusicLibrary?) {
        if (song == null) { state = LyricsState.None; track = null; asking = false; return }
        val t = trackOf(app, song, app.client)
        if (track != t) state = LyricsState.Loading
        track = t
        try {
            asking = true
            val own = io { app.ownLyrics.load(t) }
            own?.imported?.let { i ->
                state = LyricsState.Ready(i.lyrics, LyricsSource.File, i.delayMs, i.revision, i.name)
                return
            }
            // An import that was just removed doesn't stand for what comes next.
            if ((state as? LyricsState.Ready)?.source == LyricsSource.File) state = LyricsState.Loading
            val saved = app.downloads
            // Whose copy it is must be known before it is shown without the server's word.
            if (state !is LyricsState.Ready && t.server != null && saved.holds(t.id, t.server) && saved.serverOf(t.id) == t.server) {
                io { saved.lyrics.load(t.id, t.server) }?.let { state = ready(it, LyricsSource.Download, own) }
            }
            if (library == null) return // the account is still being read: asked again when it is there
            val remote = library.serverAnswers && !song.isLocal
            val asked = saved.lyrics.ask()
            val result = library.lyrics(song)
            val held = !song.isLocal && saved.holds(t.id, t.server)
            val lyrics = io { LyricsSync.resolve(result, remote, held, saved.lyrics, t.id, t.server, asked) }
            state = when {
                lyrics != null -> ready(lyrics, if (remote && result is LyricsResult.Found) LyricsSource.Server else LyricsSource.Download, own, stale = result is LyricsResult.Failed)
                // Without the server nobody knows whether there are any, except for what was downloaded.
                result is LyricsResult.Failed || !remote && !held && !song.isLocal -> LyricsState.Failed
                else -> LyricsState.None
            }
        } finally {
            asking = false
        }
    }

    private fun ready(l: Lyrics, source: LyricsSource, own: OwnLyrics?, stale: Boolean = false) =
        LyricsState.Ready(l, source, own?.delayFor(l) ?: 0, stale = stale)

    /** The listener's correction for what is on screen: shown now, kept for [track] and these lyrics. */
    fun correct(delayMs: Int) {
        val now = state as? LyricsState.Ready ?: return
        val t = track ?: return
        state = now.copy(delayMs = delayMs)
        app.appScope.launch(Dispatchers.IO) { app.ownLyrics.correct(t, now.lyrics, now.revision, delayMs) }
    }

    /** Lyrics from a file for [t], which needn't play any more. False: nothing was saved. */
    suspend fun import(t: LyricsTrack, lyrics: Lyrics, name: String): Boolean {
        val ok = io { app.ownLyrics.import(t, lyrics, name) }
        if (ok && t == track) asks++
        return ok
    }

    suspend fun removeImport(t: LyricsTrack) {
        io { app.ownLyrics.removeImport(t) }
        if (t == track) asks++
    }
}

@Composable
internal fun rememberLyrics(app: ClearPlayApp, current: Song?, starts: Int, library: MusicLibrary?, online: Boolean): CurrentLyrics {
    val lyrics = remember(app) { CurrentLyrics(app) }
    LaunchedEffect(current?.id, starts, library, online, lyrics.asks) { lyrics.follow(current, library) }
    return lyrics
}
