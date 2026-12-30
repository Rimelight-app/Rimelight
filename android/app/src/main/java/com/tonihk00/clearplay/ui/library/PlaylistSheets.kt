package com.tonihk00.clearplay.ui.library

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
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
import com.tonihk00.clearplay.ui.components.Answers
import com.tonihk00.clearplay.ui.components.BothAnswers
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.Danger
import com.tonihk00.clearplay.ui.components.GlassField
import com.tonihk00.clearplay.ui.components.GlassSheet
import com.tonihk00.clearplay.ui.components.LocalSheetFaint
import com.tonihk00.clearplay.ui.components.Question
import com.tonihk00.clearplay.ui.components.SheetButton
import com.tonihk00.clearplay.ui.components.countOf
import com.tonihk00.clearplay.ui.components.glassPanel
import com.tonihk00.clearplay.ui.liquid.LiquidGeometry
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.theme.Cp
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** What was asked for somewhere in the app and opens a sheet: songs to add ([lists]: where to), or a name for a new list. */
sealed interface PlaylistAsk {
    data class Add(val songs: List<Song>, val lists: List<Playlist>) : PlaylistAsk
    /** [songs]: what goes into it, or nothing. [leftOut]: how many more there were, on this phone only. */
    data class New(val songs: List<Song>, val leftOut: Int = 0) : PlaylistAsk {
        internal val naming = Naming()
    }
    /** Adding [songs] to [list] would repeat some: nothing was added yet. */
    data class Again(val songs: List<Song>, val list: Playlist, val repeats: PlaylistEdits.Repeats) : PlaylistAsk {
        internal val adding = Naming()
        /** The sheet was closed while they were being added: what came of it is said elsewhere. */
        internal var left = false
    }
}

/** A name that is being saved: whoever shows the sheet, also after the phone was turned, waits for the same answer. */
class Naming { var saving by mutableStateOf<Deferred<Boolean>?>(null) }

/** The playlists of [library] that can be filled here, the one changed last first. */
suspend fun AppLibrary.playlistsToFill(): List<Playlist> =
    playlists().filter { it.editableBy(client.server.user) }.sortedByDescending { timeKey(it.changed) ?: 0L }

/** The sheet for [ask], and what becomes of it. [asked]: what is asked just now. */
@Composable
fun PlaylistAskSheet(ask: PlaylistAsk, library: AppLibrary, say: (String) -> Unit, asked: () -> PlaylistAsk?, onAsk: (PlaylistAsk?) -> Unit) {
    when (ask) {
        is PlaylistAsk.Add -> AddToPlaylistSheet(ask, onNew = { onAsk(PlaylistAsk.New(ask.songs)) }, onDismiss = { onAsk(null) }) { list ->
            onAsk(null)
            library.keepOn {
                // On a slow connection it takes a moment: something was tapped, and it is under way.
                val slow = launch { delay(SLOW_MS); say("Adding to ${short(list.name)}…") }
                attempt { library.lists.addOrAsk(list.id, ask.songs.map { it.id }) }.also { slow.cancel() }
                    .fold({
                        when (it) {
                            is PlaylistEdits.Adding.Done -> say(addedText(list.name, ask.songs.size, it.added))
                            // Not over a sheet that was opened meanwhile.
                            is PlaylistEdits.Adding.Ask -> if (asked() == null) onAsk(PlaylistAsk.Again(ask.songs, list, it.repeats)) else say(notAdded(list.name))
                        }
                    }, { say(PlaylistEditor.FAILED) })
            }
        }
        is PlaylistAsk.Again -> androidx.compose.runtime.key(ask) {
            AddAgainSheet(ask, { ask.left = true; onAsk(null) }) { onlyNew ->
                ask.adding.saving = library.keepOn {
                    attempt { library.lists.addOrAsk(ask.list.id, ask.songs.map { it.id }, ask.repeats, onlyNew) }.fold({
                        when (it) {
                            is PlaylistEdits.Adding.Done -> {
                                val sent = if (onlyNew) ask.repeats.new.size else ask.songs.size
                                say(if (sent < ask.songs.size && it.added.arrived == sent) "Added ${countOf(sent, "song")} to ${short(ask.list.name)}" else addedText(ask.list.name, sent, it.added))
                                if (asked() === ask) onAsk(null)
                            }
                            is PlaylistEdits.Adding.Ask -> if (asked() === ask) onAsk(ask.copy(repeats = it.repeats)) else say(notAdded(ask.list.name))
                        }
                        true
                    }, { if (ask.left) say(PlaylistEditor.FAILED); false })
                }
            }
        }
        is PlaylistAsk.New -> NameSheet("New playlist", "", library, say, { name ->
            attempt { library.lists.create(name, ask.songs.map { it.id }) }
                .onSuccess { say(if (ask.songs.isEmpty()) "Created ${short(name)}" else addedText(name, ask.songs.size, PlaylistEdits.Added(it.arrived, 0), ask.leftOut)) }.isSuccess
        }, ask.naming) { onAsk(null) }
    }
}

private fun notAdded(list: String) = "Nothing was added. Some songs are already in ${short(list, 24)}"

/** What adding would repeat: "3 of 12 songs are already in this playlist." */
internal fun repeatsText(r: PlaylistEdits.Repeats): String {
    val all = r.songs.size
    val there = "${if (r.there == all) "All $all" else "${r.there} of $all"} songs ${if (r.there == 1) "is" else "are"} already in this playlist"
    return when {
        all == 1 -> "This song is already in this playlist."
        r.twice == 0 -> "$there."
        r.there == 0 -> "${r.twice} of $all songs ${if (r.twice == 1) "repeats another one" else "repeat others"} you chose."
        else -> "$there, and ${r.twice} more ${if (r.twice == 1) "repeats another one" else "repeat others"} you chose."
    }
}

/** Asks before songs are in a list twice. [onAdd]: only the new ones, or all. */
@Composable
internal fun AddAgainSheet(ask: PlaylistAsk.Again, onDismiss: () -> Unit, onAdd: (onlyNew: Boolean) -> Unit) {
    val r = ask.repeats
    val busy = ask.adding.saving != null
    var failed by remember { mutableStateOf(false) }
    LaunchedEffect(ask.adding.saving) {
        if (ask.adding.saving?.await() == false) { failed = true; ask.adding.saving = null }
    }
    // (A second tap in the same frame finds it busy, too.)
    fun add(onlyNew: Boolean) { if (ask.adding.saving == null) { failed = false; onAdd(onlyNew) } }
    GlassSheet("Add to playlist", onDismiss) {
        Question("Add to ${ask.list.name}?", repeatsText(r)) {
            if (failed) Text(PlaylistEditor.FAILED, Modifier.padding(top = 8.dp).semantics { liveRegion = LiveRegionMode.Polite }, style = MaterialTheme.typography.bodyMedium, color = Danger)
            if (r.new.isEmpty()) Answers("Add anyway", onDismiss, enabled = !busy) { add(false) }
            else Column(Modifier.fillMaxWidth().padding(top = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SheetButton("Add ${r.new.size} new", { add(true) }, Modifier.fillMaxWidth(), enabled = !busy)
                SheetButton("Add all ${r.songs.size}", { add(false) }, Modifier.fillMaxWidth(), enabled = !busy)
                SheetButton("Cancel", onDismiss, Modifier.fillMaxWidth())
            }
        }
    }
}

private const val SLOW_MS = 700L

/** A name in a short message: the rest of the sentence has to fit as well. */
internal fun short(name: String, max: Int = 32): String = if (name.length <= max) name else name.take(max - 1).trimEnd() + "…"

/** What is said after [asked] songs were added: how many were in the list already, and if the server didn't have some of them. */
internal fun addedText(name: String, asked: Int, a: PlaylistEdits.Added, leftOut: Int = 0): String {
    if (leftOut > 0 && a.arrived > 0) {
        return "Added ${countOf(a.arrived, "song")} to ${short(name, 24)}${if (name.length > 24) "" else "."} ${countOf(leftOut, "song")} ${if (leftOut == 1) "is" else "are"} only on this phone."
    }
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
    GlassSheet("Add to playlist", onDismiss) {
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
fun NameSheet(title: String, start: String, library: AppLibrary?, say: (String) -> Unit, onSave: suspend (String) -> Boolean, naming: Naming = remember { Naming() }, onDismiss: () -> Unit) {
    val here = remember { booleanArrayOf(true) }
    DisposableEffect(Unit) { onDispose { here[0] = false } }
    GlassSheet(title, onDismiss, keyboard = true) {
        val focus = remember { FocusRequester() }
        val keyboard = LocalSoftwareKeyboardController.current
        var name by rememberSaveable(stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue(start, TextRange(start.length))) }
        val saving = naming.saving != null
        var failed by remember { mutableStateOf(false) }
        val given = name.text.trim()
        val can = given.isNotEmpty() && !saving
        fun save() {
            if (!can) return
            if (given == start) return onDismiss()
            naming.saving = library?.keepOn { onSave(given).also { if (!it && !here[0]) say(PlaylistEditor.FAILED) } }
            failed = naming.saving == null
        }
        LaunchedEffect(naming.saving) {
            if (naming.saving?.await() ?: return@LaunchedEffect) { keyboard?.hide(); onDismiss() } else { failed = true; naming.saving = null }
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
