package com.tonihk00.clearplay.ui.player

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.shownLine
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.components.Answers
import com.tonihk00.clearplay.ui.components.GlassSheet
import com.tonihk00.clearplay.ui.components.Question
import com.tonihk00.clearplay.ui.components.SheetAction
import com.tonihk00.clearplay.ui.components.SheetButton
import com.tonihk00.clearplay.ui.components.SheetButtons
import com.tonihk00.clearplay.ui.components.SheetRow
import com.tonihk00.clearplay.ui.components.SheetSide
import com.tonihk00.clearplay.ui.components.SheetTitle
import com.tonihk00.clearplay.ui.components.sheetEnd
import com.tonihk00.clearplay.ui.theme.Cp

/** What the listener can do with the lyrics of the current song. */
interface LyricsTools {
    /** Asks for them again; taps while that goes on are one. */
    fun retry() {}
    /** Shows them [delayMs] later from now on (earlier when negative). */
    fun correct(delayMs: Int) {}
    /** Lets the listener choose a file for [song]. */
    fun import(song: Song) {}
    fun removeImport() {}
}

enum class LyricsSheet { None, More, Timing }

object LyricsTiming {
    const val STEP_MS = 50
    const val MOST_MS = 5_000

    /** "150 ms earlier", never a bare sign. */
    fun words(delayMs: Int): String = if (delayMs == 0) "Not moved" else "${kotlin.math.abs(delayMs)} ms ${if (delayMs < 0) "earlier" else "later"}"
}

/** How well timed [lyrics] are, as they are shown now. */
fun syncLabel(lyrics: Lyrics, wordByWord: Boolean): String = when {
    !lyrics.synced -> "Plain text"
    lyrics.wordSynced && wordByWord -> "Word synced"
    else -> "Line synced"
}

/** The options sheet's line under its title, and what needs explaining. */
internal fun lyricsStatus(state: LyricsState, wordByWord: Boolean): Pair<String, List<String>> = when (state) {
    LyricsState.Loading -> "Loading…" to emptyList()
    LyricsState.None -> "No lyrics for this song" to emptyList()
    LyricsState.Failed -> "Couldn't load lyrics" to emptyList()
    is LyricsState.Ready -> "${syncLabel(state.lyrics, wordByWord)} · ${state.source.label}" to listOfNotNull(
        state.file,
        when {
            !state.lyrics.synced -> "These lyrics have no times."
            !state.lyrics.wordSynced -> "These lyrics have a time for each line, not for each word."
            !wordByWord -> "They have times for words, too. Lyrics in Settings, Playback is set to Lines."
            else -> null
        },
        if (state.delayMs != 0) "Shown ${LyricsTiming.words(state.delayMs)}." else null,
        if (state.stale) "Your server gave no answer. This is the copy saved with the download." else null,
    )
}

@Composable
internal fun LyricsSheets(
    which: LyricsSheet, show: (LyricsSheet) -> Unit, player: PlayerState, song: Song, state: LyricsState,
    wordByWord: Boolean, tools: LyricsTools, controls: PlayerControls,
) {
    when (which) {
        LyricsSheet.None -> Unit
        LyricsSheet.More -> GlassSheet("Lyrics options", { show(LyricsSheet.None) }) {
            val ready = state as? LyricsState.Ready
            Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(bottom = sheetEnd)) {
                val (line, notes) = lyricsStatus(state, wordByWord)
                SheetTitle("Lyrics", line)
                for (n in notes) Text(n, Modifier.padding(start = SheetSide, end = SheetSide, bottom = 6.dp), style = MaterialTheme.typography.bodySmall, color = Cp.TextSoft)
                SheetRow(R.drawable.ic_timer, "Adjust timing", enabled = ready?.lyrics?.synced == true) { show(LyricsSheet.Timing) }
                SheetRow(R.drawable.ic_plus, if (ready?.source == LyricsSource.File) "Import another file" else "Import lyrics") { show(LyricsSheet.None); tools.import(song) }
                if (ready?.source == LyricsSource.File) SheetRow(R.drawable.ic_trash_2, "Remove imported lyrics") { show(LyricsSheet.None); tools.removeImport() }
                else SheetRow(R.drawable.ic_refresh_cw, "Retry", enabled = state != LyricsState.Loading) { show(LyricsSheet.None); tools.retry() }
            }
        }
        LyricsSheet.Timing -> {
            val ready = state as? LyricsState.Ready
            // It is about this song and these lyrics: when either changes, what wasn't confirmed is dropped.
            val about = "${song.id}#${ready?.revision}#${ready?.lyrics?.lines?.map { it.timeMs }?.hashCode()}"
            val opened = rememberSaveable { about }
            if (ready == null || !ready.lyrics.synced || opened != about) LaunchedEffect(Unit) { show(LyricsSheet.None) }
            else TimingSheet(ready, player, song, wordByWord, controls, { show(LyricsSheet.None) }) { show(LyricsSheet.None); tools.correct(it) }
        }
    }
}

/** Moves the lyrics against the music, 50 ms at a time, with the line being sung above the buttons. The music stays where it is. */
@Composable
private fun TimingSheet(ready: LyricsState.Ready, player: PlayerState, song: Song, wordByWord: Boolean, controls: PlayerControls, onDismiss: () -> Unit, onDone: (Int) -> Unit) {
    var delay by rememberSaveable { mutableIntStateOf(ready.delayMs) }
    val now by rememberUpdatedState(player)
    GlassSheet("Adjust timing", onDismiss) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(bottom = 14.dp)) {
            SheetTitle("Adjust timing", "Tap until the words come with the voice")
            Box(Modifier.fillMaxWidth().height(172.dp).padding(horizontal = SheetSide).clearAndSetSemantics {}) {
                SyncedLyrics(
                    ready.lyrics.lines, controls::position, now.isPlaying, onSeek = {}, songKey = song.id,
                    timing = controls.timing, words = wordByWord, delayMs = delay, browse = false,
                )
            }
            Text(
                LyricsTiming.words(delay), Modifier.fillMaxWidth().padding(vertical = 10.dp).semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.titleMedium, color = Cp.TextStrong, textAlign = TextAlign.Center,
            )
            SheetButtons(
                listOf(
                    SheetAction("Earlier", says = "50 milliseconds earlier", enabled = delay > -LyricsTiming.MOST_MS) { delay = (delay - LyricsTiming.STEP_MS).coerceAtLeast(-LyricsTiming.MOST_MS) },
                    SheetAction("Reset", enabled = delay != 0) { delay = 0 },
                    SheetAction("Later", says = "50 milliseconds later", enabled = delay < LyricsTiming.MOST_MS) { delay = (delay + LyricsTiming.STEP_MS).coerceAtMost(LyricsTiming.MOST_MS) },
                ),
                perRow = 3,
            )
            Box(Modifier.padding(horizontal = SheetSide)) { Answers("Done", onDismiss) { onDone(delay) } }
        }
    }
}

/** A file read for [song], before it is used: which song it is for, how it is timed and how it begins. */
class LyricsPreview(val song: Song, val file: String, val lyrics: Lyrics, val replaces: Boolean)

@Composable
fun LyricsPreviewSheet(p: LyricsPreview, onDismiss: () -> Unit, onUse: () -> Unit) {
    GlassSheet("Import lyrics", onDismiss) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(bottom = 14.dp)) {
            SheetTitle("Import lyrics?", listOfNotNull(p.song.title, p.song.artist).joinToString(" · "))
            Column(Modifier.padding(horizontal = SheetSide)) {
                Text("${syncLabel(p.lyrics, true)} · ${p.lyrics.lines.count { it.text.isNotBlank() }} lines", style = MaterialTheme.typography.titleMedium, color = Cp.TextStrong)
                Text(p.file, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val first = remember(p) { p.lyrics.lines.map { shownLine(it).text }.filter { it.isNotBlank() }.take(4) }
                Column(Modifier.padding(top = 12.dp)) {
                    for (l in first) Text(l, style = MaterialTheme.typography.bodyLarge, color = Cp.TextStrong, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Text(
                    if (p.replaces) "Replaces the file you imported for this song before. Only on this phone."
                    else "Shown instead of the usual lyrics for this song, until you remove it. Only on this phone.",
                    Modifier.padding(top = 12.dp), style = MaterialTheme.typography.bodySmall, color = Cp.TextSoft,
                )
                Answers(if (p.replaces) "Replace" else "Use", onDismiss, onYes = onUse)
            }
        }
    }
}

/** Nothing was imported, and [why]. [onAgain]: another file can be chosen. */
@Composable
fun LyricsNotImportedSheet(why: String, onDismiss: () -> Unit, onAgain: (() -> Unit)?) {
    GlassSheet("Import lyrics", onDismiss) {
        Question("The lyrics weren't imported", why) {
            if (onAgain != null) Answers("Choose another", onDismiss, onYes = onAgain)
            else SheetButton("Close", onDismiss, Modifier.fillMaxWidth().padding(top = 14.dp))
        }
    }
}
