package com.tonihk00.clearplay.ui.shell

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.player.LyricsState

/**
 * Lyrics for the current song: what the server answers (a downloaded song's saved copy follows
 * it: LyricsSync), or the copy saved with a download when there is no answer.
 * Asked again each time a song starts ([starts]), also the same song played again or
 * repeated (1.6.7 §2), not on pause/resume or a seek. The same song keeps its lyrics on screen
 * while asking (no Loading in between); only the new answer replaces them.
 */
@Composable
internal fun rememberLyrics(app: ClearPlayApp, current: Song?, starts: Int, library: com.tonihk00.clearplay.data.api.MusicLibrary?, online: Boolean): LyricsState {
    var lyrics by remember { mutableStateOf<LyricsState>(LyricsState.None) }
    var lyricsFor by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(current?.id, starts, library, online) {
        if (current == null) { lyrics = LyricsState.None; lyricsFor = null; return@LaunchedEffect }
        if (lyricsFor != current.id) lyrics = LyricsState.Loading
        lyricsFor = current.id
        val lib = library
        val asked = lib?.serverAnswers == true
        val result = lib?.lyrics(current) ?: com.tonihk00.clearplay.data.api.LyricsResult.Failed(null)
        val l = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            com.tonihk00.clearplay.data.LyricsSync.resolve(
                result, remote = asked, downloaded = app.downloads.states.value[current.id]?.done == true,
                saved = app.downloads.lyrics, id = current.id,
            )
        }
        lyrics = l?.let { LyricsState.Ready(it) } ?: LyricsState.None
    }
    return lyrics
}
