package com.tonihk00.clearplay.ui.library

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.data.library.PlaylistEdits
import com.tonihk00.clearplay.data.library.editableBy
import com.tonihk00.clearplay.data.library.timeKey
import com.tonihk00.clearplay.ui.attempt
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.GlassField
import com.tonihk00.clearplay.ui.components.GlassSheet
import com.tonihk00.clearplay.ui.components.LocalSheetFaint
import com.tonihk00.clearplay.ui.components.SheetGlass
import com.tonihk00.clearplay.ui.components.countOf
import com.tonihk00.clearplay.ui.components.glassPanel
import com.tonihk00.clearplay.ui.components.greyUnless
import com.tonihk00.clearplay.ui.liquid.LiquidGeometry
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.theme.Cp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** What was asked for somewhere in the app and opens a sheet: songs to add ([lists]: where to), or a name for a new list. */
sealed interface PlaylistAsk {
    data class Add(val songs: List<Song>, val lists: List<Playlist>) : PlaylistAsk
    /** [songs]: what goes into it, or nothing. */
    data class New(val songs: List<Song>) : PlaylistAsk
}

/** The playlists of [library] that can be filled here, the one changed last first. */
suspend fun AppLibrary.playlistsToFill(): List<Playlist> =
    playlists().filter { it.editableBy(client.server.user) }.sortedByDescending { timeKey(it.changed) ?: 0L }

/** The sheet for [ask], and what becomes of it. */
@Composable
fun PlaylistAskSheet(ask: PlaylistAsk, library: AppLibrary, say: (String) -> Unit, onAsk: (PlaylistAsk?) -> Unit) {
    when (ask) {
        is PlaylistAsk.Add -> AddToPlaylistSheet(ask, onNew = { onAsk(PlaylistAsk.New(ask.songs)) }, onDismiss = { onAsk(null) }) { list ->
            onAsk(null)
            library.keepOn {
                // On a slow connection it takes a moment: something was tapped, and it is under way.
                val slow = launch { delay(SLOW_MS); say("Adding to ${short(list.name)}…") }
                attempt { library.lists.add(list.id, ask.songs.map { it.id }) }.also { slow.cancel() }
                    .fold({ say(addedText(list.name, ask.songs.size, it)) }, { say(PlaylistEditor.FAILED) })
            }
        }
        is PlaylistAsk.New -> NameSheet("New playlist", "", library, say, { name ->
            attempt { library.lists.create(name, ask.songs.map { it.id }) }
                .onSuccess { say(if (ask.songs.isEmpty()) "Created ${short(name)}" else addedText(name, ask.songs.size, PlaylistEdits.Added(it.arrived, 0))) }.isSuccess
        }) { onAsk(null) }
    }
}

private const val SLOW_MS = 700L

/** A name in a short message: the rest of the sentence has to fit as well. */
internal fun short(name: String, max: Int = 32): String = if (name.length <= max) name else name.take(max - 1).trimEnd() + "…"

/** What is said after [asked] songs were added: how many were in the list already, and if the server didn't have some of them. */
internal fun addedText(name: String, asked: Int, a: PlaylistEdits.Added): String {
    val there = when {
        a.arrived <= 0 -> return if (asked == 1) "This song isn't on your server" else "These songs aren't on your server"
        a.arrived < asked -> return "Added ${a.arrived} of $asked songs to ${short(name)}"
        a.already == 0 -> return "Added to ${short(name)}"
        asked == 1 -> "It was there already."
        a.already == asked -> "All $asked were there already."
        else -> "${a.already} of $asked ${if (a.already == 1) "was" else "were"} there already."
    }
    // (A name that was cut ends with its own dots.)
    return "Added to ${short(name, 24)}${if (name.length > 24) "" else "."} $there"
}

@Composable
fun AddToPlaylistSheet(ask: PlaylistAsk.Add, onNew: () -> Unit, onDismiss: () -> Unit, onPick: (Playlist) -> Unit) {
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    GlassSheet("Add to playlist", onDismiss, glass = SheetGlass.Menu) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(top = 18.dp, bottom = if (liquid) LiquidGeometry.sheetRowInset else 10.dp)) {
            Column(Modifier.padding(horizontal = 22.dp)) {
                Text("Add to playlist", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge)
                Text(
                    ask.songs.singleOrNull()?.title ?: countOf(ask.songs.size, "song"), Modifier.padding(top = 2.dp, bottom = 8.dp),
                    style = MaterialTheme.typography.bodyMedium, color = LocalSheetFaint.current, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            // A long list scrolls; the sheet leaves a part of the page in sight.
            val high = with(LocalDensity.current) { (LocalWindowInfo.current.containerSize.height * .6f).toDp() }
            LazyColumn(Modifier.fillMaxWidth().heightIn(max = high)) {
                item(key = "new playlist") {
                    PickRow("New playlist", null, onNew) {
                        Box(Modifier.size(48.dp).glassPanel(RoundedCornerShape(10.dp)), contentAlignment = Alignment.Center) { CpIcon(R.drawable.ic_plus, size = 20.dp, tint = Cp.TextSoft) }
                    }
                }
                items(ask.lists, key = { it.id }) { p ->
                    PickRow(p.name, countOf(p.songCount, "song"), { onPick(p) }) { Cover(p.coverArt, Modifier.size(48.dp), RoundedCornerShape(10.dp), 120) }
                }
            }
        }
    }
}

@Composable
private fun PickRow(title: String, below: String?, onClick: () -> Unit, picture: @Composable () -> Unit) {
    val row = if (LocalLiquidMode.current != LiquidMode.Off) {
        Modifier.padding(horizontal = LiquidGeometry.sheetRowInset).clip(RoundedCornerShape(LiquidGeometry.sheetRowRadius)).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 14.dp, vertical = 6.dp)
    } else Modifier.clickable(role = Role.Button, onClick = onClick).padding(horizontal = 22.dp, vertical = 6.dp)
    Row(Modifier.fillMaxWidth().then(row), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
        picture()
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (below != null) Text(below, style = MaterialTheme.typography.bodyMedium, color = LocalSheetFaint.current, maxLines = 1)
        }
    }
}

/**
 * Asks for a playlist's name. [onSave] false: it didn't work, and the name stays here to try again. It goes on
 * when the sheet is closed meanwhile; then only [say] can tell that it failed.
 */
@Composable
fun NameSheet(title: String, start: String, library: AppLibrary?, say: (String) -> Unit, onSave: suspend (String) -> Boolean, onDismiss: () -> Unit) {
    val here = remember { booleanArrayOf(true) }
    DisposableEffect(Unit) { onDispose { here[0] = false } }
    GlassSheet(title, onDismiss, keyboard = true) {
        val scope = rememberCoroutineScope()
        val focus = remember { FocusRequester() }
        val keyboard = LocalSoftwareKeyboardController.current
        var name by remember { mutableStateOf(TextFieldValue(start, TextRange(start.length))) }
        var saving by remember { mutableStateOf(false) }
        var failed by remember { mutableStateOf(false) }
        val given = name.text.trim()
        val can = given.isNotEmpty() && !saving
        fun save() {
            if (!can) return
            if (given == start) return onDismiss()
            saving = true
            failed = false
            val done = library?.keepOn { onSave(given).also { if (!it && !here[0]) say(PlaylistEditor.FAILED) } }
            scope.launch {
                if (done?.await() == true) { keyboard?.hide(); onDismiss() } else { failed = true; saving = false }
            }
        }
        LaunchedEffect(Unit) {
            withFrameNanos {} // the sheet takes the focus first
            runCatching { focus.requestFocus() }
            keyboard?.show()
        }
        val field: @Composable (Modifier) -> Unit = { m ->
            GlassField(
                name, { name = it; failed = false }, "Name", m.focusRequester(focus).semantics { contentDescription = "Playlist name" },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { save() }),
            )
        }
        val problem: @Composable (Modifier) -> Unit = { m ->
            if (failed) Text(PlaylistEditor.FAILED, m.semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodyMedium, color = Danger)
        }
        val window = LocalWindowInfo.current.containerSize
        if (window.width > window.height && with(LocalDensity.current) { window.height.toDp() } < 480.dp) {
            // A phone on its side: above the keyboard there is room for the title and one row.
            Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(start = 22.dp, end = 22.dp, top = 10.dp, bottom = 10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge, maxLines = 1)
                    problem(Modifier.padding(start = 14.dp))
                }
                Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    field(Modifier.weight(1f).padding(end = 12.dp))
                    BothAnswers("Save", onDismiss, enabled = can, onYes = ::save)
                }
            }
        } else Question(title, null) {
            field(Modifier.fillMaxWidth().padding(top = 12.dp))
            problem(Modifier.padding(top = 8.dp))
            Answers("Save", onDismiss, enabled = can, onYes = ::save)
        }
    }
}

@Composable
fun DeletePlaylistSheet(name: String, onDelete: () -> Unit, onDismiss: () -> Unit) {
    GlassSheet("Delete playlist", onDismiss) {
        Question("Delete $name?", "The playlist goes from your server too. Its songs stay.") { Answers("Delete", onDismiss, danger = true, onYes = onDelete) }
    }
}

@Composable
fun MissingSongsSheet(count: Int, onSave: () -> Unit, onDismiss: () -> Unit) {
    GlassSheet("Missing songs", onDismiss) {
        Question("Save this playlist?", "${countOf(count, "song")} in this playlist ${if (count == 1) "is" else "are"} missing on your server. Saving removes ${if (count == 1) "it" else "them"}.") {
            Answers("Save", onDismiss, onYes = onSave)
        }
    }
}

@Composable
private fun Question(title: String, text: String?, rest: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(start = 22.dp, end = 22.dp, top = 18.dp, bottom = 14.dp)) {
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge, maxLines = 3, overflow = TextOverflow.Ellipsis)
        if (text != null) Text(text, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, modifier = Modifier.padding(top = 6.dp))
        rest()
    }
}

@Composable
private fun Answers(yes: String, onNo: () -> Unit, enabled: Boolean = true, danger: Boolean = false, onYes: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(top = 14.dp), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
        BothAnswers(yes, onNo, enabled, danger, onYes)
    }
}

@Composable
private fun BothAnswers(yes: String, onNo: () -> Unit, enabled: Boolean, danger: Boolean = false, onYes: () -> Unit) {
    Answer("Cancel", Cp.TextSoft, true, onNo)
    Spacer(Modifier.width(10.dp))
    Answer(yes, if (danger) Danger else Cp.TextStrong, enabled, onYes)
}

@Composable
private fun Answer(text: String, color: Color, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.clip(CircleShape).background(Cp.GlassFillStrong).border(1.dp, Cp.GlassStroke, CircleShape)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick).heightIn(min = 48.dp).padding(horizontal = 20.dp),
        contentAlignment = Alignment.Center,
    ) { Text(text, Modifier.greyUnless(enabled), style = MaterialTheme.typography.labelLarge, color = color) }
}
