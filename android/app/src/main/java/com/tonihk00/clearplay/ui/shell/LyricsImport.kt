package com.tonihk00.clearplay.ui.shell

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.data.LyricsFile
import com.tonihk00.clearplay.data.LyricsTrack
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.ui.player.LyricsNotImportedSheet
import com.tonihk00.clearplay.ui.player.LyricsPreview
import com.tonihk00.clearplay.ui.player.LyricsPreviewSheet
import com.tonihk00.clearplay.ui.player.LyricsTools
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** What came of the file: something to confirm for [track], or why it can't be used ([again]: another one can be chosen for that song). */
internal sealed interface Chosen {
    class Read(val track: LyricsTrack, val preview: LyricsPreview) : Chosen
    class Not(val why: String, val again: Song?) : Chosen
}

/**
 * What the options on the lyrics page do, and choosing a file: one, through Android's own picker, read once and left
 * as it is. The answer belongs to the song and the account for which the picker was opened, whatever plays when it comes.
 */
@Composable
internal fun rememberLyricsTools(app: ClearPlayApp, lyrics: CurrentLyrics, client: SubsonicClient?): ImportTools {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val account by rememberUpdatedState(client)
    // The song as JSON, and the account: the picker is another app, and this one may have been started anew behind it.
    var askedFor by rememberSaveable { mutableStateOf<String?>(null) }
    var askedAs by rememberSaveable { mutableStateOf<String?>(null) }
    val kept = com.tonihk00.clearplay.ui.screenCache()
    @Suppress("UNCHECKED_CAST")
    val state = remember { kept.map.getOrPut("lyrics-import") { mutableStateOf<Chosen?>(null) } as MutableState<Chosen?> }
    var chosen by state

    val open = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val song = askedFor?.let { runCatching { SubsonicClient.json.decodeFromString(Song.serializer(), it) }.getOrNull() }
        val asked = askedAs
        askedFor = null
        askedAs = null
        if (uri == null || song == null) return@rememberLauncherForActivityResult
        scope.launch {
            val (name, file) = withContext(Dispatchers.IO) {
                // At most one byte more than the limit: a bigger file is refused without reading it all, whatever its length is said to be.
                val bytes = runCatching { context.contentResolver.openInputStream(uri)!!.use { com.tonihk00.clearplay.ui.settings.readAtMost(it, LyricsFile.MAX_BYTES + 1) } }.getOrNull()
                val name = runCatching {
                    context.contentResolver.query(uri, arrayOf(android.provider.OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
                }.getOrNull() ?: "Lyrics file"
                name to if (bytes == null) LyricsFile.Bad("The file couldn't be read.") else LyricsFile.read(bytes)
            }
            val track = trackOf(app, song, account)
            chosen = when {
                // Signed in elsewhere meanwhile: that account never gets this one's file.
                track.account != asked -> Chosen.Not("The account changed while you chose the file.", null)
                file is LyricsFile.Ok -> Chosen.Read(track, LyricsPreview(song, name, file.lyrics, withContext(Dispatchers.IO) { app.ownLyrics.load(track)?.imported != null }))
                else -> Chosen.Not((file as LyricsFile.Bad).message, song)
            }
        }
    }
    return remember(app, lyrics) {
        object : ImportTools(state) {
            override fun retry() = lyrics.retry()
            override fun correct(delayMs: Int) = lyrics.correct(delayMs)
            override fun import(song: Song) {
                askedFor = SubsonicClient.json.encodeToString(Song.serializer(), song)
                askedAs = trackOf(app, song, account).account
                // By its content: many file apps know no type for .lrc and call it a stream of bytes.
                runCatching { open.launch(arrayOf("*/*")) }.onFailure { chosen = Chosen.Not("This phone has no app to choose a file.", null) }
            }
            override fun removeImport() {
                val of = lyrics.track ?: return // the next song may be there before this is done
                app.appScope.launch { lyrics.removeImport(of) }
            }
        }
    }
}

/** [Sheets] goes where the app's sheets do, above the player. */
internal abstract class ImportTools(private val state: MutableState<Chosen?>) : LyricsTools {
    /** What came of the file, also what went wrong: the app's short messages are behind the full player. */
    @Composable
    fun Sheets(app: ClearPlayApp, lyrics: CurrentLyrics, client: SubsonicClient?) {
        var chosen by state
        when (val c = chosen) {
            is Chosen.Read ->
                if (c.track.account != trackOf(app, c.preview.song, client).account) androidx.compose.runtime.SideEffect { chosen = null }
                else LyricsPreviewSheet(c.preview, { chosen = null }) {
                    chosen = null // before anything is written: a second tap has nothing to confirm
                    app.appScope.launch { if (!lyrics.import(c.track, c.preview.lyrics, c.preview.file)) chosen = Chosen.Not("There may be no space left on this phone.", null) }
                }
            is Chosen.Not -> LyricsNotImportedSheet(c.why, { chosen = null }, c.again?.let { song -> { chosen = null; import(song) } })
            null -> Unit
        }
    }
}

internal fun trackOf(app: ClearPlayApp, song: Song, client: SubsonicClient?): LyricsTrack =
    LyricsTrack.of(if (song.isLocal) app.phone.songs.value.firstOrNull { it.id == song.id } ?: song else song, client)
