package com.tonihk00.clearplay.ui.player

import androidx.compose.foundation.layout.Box
import com.tonihk00.clearplay.ui.liquid.*
import androidx.compose.animation.core.tween
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.DragRow
import com.tonihk00.clearplay.ui.components.HeldGlassSources
import com.tonihk00.clearplay.ui.components.LiftedSurface
import com.tonihk00.clearplay.ui.components.RowDrag
import com.tonihk00.clearplay.ui.components.dragsRows
import com.tonihk00.clearplay.ui.components.rememberRowDrag
import com.tonihk00.clearplay.ui.components.glassPanel
import com.tonihk00.clearplay.ui.edited
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion

/** One queue row. [index] is its place in the player's queue; [key] stays the same while it moves. */
internal data class QueueEntry(val key: String, val song: Song, val index: Int)

/** Stable row keys: the song id plus which copy of it this is (a song can be queued twice). */
internal fun queueEntries(queue: List<Song>): List<QueueEntry> {
    val seen = HashMap<String, Int>()
    return queue.mapIndexed { i, s ->
        val n = (seen[s.id] ?: 0) + 1
        seen[s.id] = n
        QueueEntry("${s.id}#$n", s, i)
    }
}

/** [this] with the item at [from] moved to [to]. */
internal fun <T> List<T>.moved(from: Int, to: Int): List<T> =
    if (from == to || from !in indices || to !in indices) this else toMutableList().apply { add(to, removeAt(from)) }

/** Exactly one song came or went, and no other copy of it is queued (the copies' keys would shift). */
internal fun oneEdit(from: List<QueueEntry>, to: List<QueueEntry>): Boolean {
    if (from.isEmpty() || to.isEmpty() || kotlin.math.abs(from.size - to.size) != 1) return false
    val (small, big) = if (from.size < to.size) from to to else to to from
    val keys = small.mapTo(HashSet()) { it.key }
    val extra = big.filter { it.key !in keys }
    return extra.size == 1 && big.count { it.song.id == extra[0].song.id } == 1
}

/** Whether the last change of the queue is one that fades. */
private class QueueEdit {
    var fades by mutableStateOf(false)
    /** Rows keep the spec they were last laid out with, so it asks [fades] when a row really goes. */
    val out = object : androidx.compose.animation.core.FiniteAnimationSpec<Float> {
        override fun <V : androidx.compose.animation.core.AnimationVector> vectorize(converter: androidx.compose.animation.core.TwoWayConverter<Float, V>) =
            tween<Float>(if (fades) 100 else 0, easing = com.tonihk00.clearplay.ui.components.ShortMotion.Exit).vectorize(converter)
    }

    companion object {
        val In = tween<Float>(140, easing = com.tonihk00.clearplay.ui.components.ShortMotion.Enter)
    }
}

/**
 * The queue in the full player.
 * - Tap a song: play it.
 * - Hold it still: the row lifts; let go and the song menu opens (play next, go to album…).
 * - Hold and move: the row follows the finger and the others make room; let go to drop it there
 *   ([RowDrag]).
 */
@Composable
fun QueueList(state: PlayerState, controls: PlayerControls, modifier: Modifier = Modifier, glass: QueueGlass? = null) {
    val actions = LocalActions.current
    val reduce = LocalReduceMotion.current
    val list = rememberLazyListState(initialFirstVisibleItemIndex = state.index.coerceAtLeast(0))
    val fromPlayer = remember(state.queue) { queueEntries(state.queue) }
    // The player's order, except while a row is held (the drop sends its move to the player,
    // which then sends the same order back).
    // One song added or removed fades; a new queue, copies of a song and a held row don't (M7).
    val edit = remember { QueueEdit() }
    val drag = rememberRowDrag(
        list, fromPlayer, QueueEntry::key,
        onStill = { actions.songMenu(it.song) },
        onChange = { drag, comes -> edit.fades = !reduce && drag.lastKey == null && oneEdit(drag.rows, comes) },
        onMove = { _, from, to -> controls.move(from, to) },
    )
    // Follow the playing song when it changes (not when the queue is only reordered).
    // (Not while a row is held: that would pull the list away from under the finger.)
    LaunchedEffect(state.current?.id) { if (state.index >= 0 && drag.key == null) list.animateScrollToItem(state.index) }
    // By key, not by number: a row that just went is composed once more, and its old number may
    // be the playing song's new one.
    val playingKey = fromPlayer.getOrNull(state.index)?.key
    HeldGlassSources(glass, drag)

    Column(modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().padding(start = 24.dp, end = 16.dp, top = 6.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (state.endless) "Queue · shuffling the library" else "Queue · ${state.queue.size} song${if (state.queue.size == 1) "" else "s"}",
                style = MaterialTheme.typography.titleSmall,
                color = Cp.TextSoft,
                modifier = Modifier.weight(1f),
            )
            Row(
                Modifier.glassPanel(CircleShape, strong = true).clickable(onClick = controls::clearQueue).padding(horizontal = 14.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CpIcon(R.drawable.ic_list_x, size = 16.dp, tint = Cp.TextSoft)
                Spacer(Modifier.width(6.dp))
                Text("Clear", style = MaterialTheme.typography.labelLarge, color = Cp.TextSoft)
            }
            if (controls.hasServer) QueueServerMenu(controls)
        }
        LazyColumn(
            Modifier.fillMaxSize().dragsRows(drag).edgeFade(0.04f, 0.08f),
            state = list,
            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp),
        ) {
            items(drag.rows, key = { it.key }) { entry ->
                DragRow(
                    drag, entry.key, glass,
                    { Modifier.animateItem(fadeInSpec = if (edit.fades) QueueEdit.In else null, fadeOutSpec = edit.out, placementSpec = tween(if (reduce) 0 else Cp.ControlMs + 40, easing = Cp.EaseOutSoft)) },
                ) { row, lift, frosted ->
                    QueueRow(
                        entry.song.edited(),
                        current = entry.key == playingKey,
                        past = entry.index < state.index || entry.index == state.index && entry.key != playingKey,
                        lift = lift,
                        onClick = { controls.skipTo(entry.index) },
                        onRemove = { controls.removeAt(entry.index, entry.song.id) },
                        glass = glass,
                        frosted = frosted,
                        modifier = row,
                    )
                }
            }
        }
    }
}

@Composable
private fun QueueRow(
    song: Song,
    current: Boolean,
    past: Boolean,
    lift: Float,
    onClick: () -> Unit,
    onRemove: () -> Unit,
    modifier: Modifier = Modifier,
    glass: QueueGlass? = null,
    frosted: Boolean = false,
) {
    LiftedSurface(lift, frosted, glass, QueueRowPadH, QueueRowPadV, modifier, marked = current) { surface ->
        Row(
            surface.clickable(onClick = onClick).padding(horizontal = QueueRowPadH, vertical = QueueRowPadV),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Cover(song.coverArt, Modifier.size(44.dp), RoundedCornerShape(LiquidGeometry.queueCoverRadius), 120)
            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                val c = when { current -> Cp.TextStrong; past -> Cp.TextFaint; else -> Cp.TextStrong.copy(alpha = 0.88f) }
                Text(song.title, style = MaterialTheme.typography.titleMedium, color = c, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(song.artist.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (!current) IconButtonCp(R.drawable.ic_x, "Remove", onRemove, size = 34.dp, iconSize = 16.dp, tint = Cp.TextFaint)
        }
    }
}

private val QueueRowPadH = 8.dp
private val QueueRowPadV = 6.dp

/** ⋮ next to Clear: Load queue from server / Save queue to server (Continue on other devices). */
@Composable
private fun QueueServerMenu(controls: PlayerControls) {
    val host = com.tonihk00.clearplay.ui.components.LocalSheetHost.current
    if (LocalLiquidMode.current != LiquidMode.Off && host != null) {
        LiquidQueueMenu(controls, host)
        return
    }
    var open by remember { mutableStateOf(false) }
    androidx.compose.foundation.layout.Box {
        IconButtonCp(R.drawable.ic_ellipsis_vertical, "Queue menu", { open = true }, size = 36.dp, iconSize = 18.dp)
        androidx.compose.material3.DropdownMenu(
            expanded = open,
            onDismissRequest = { open = false },
            containerColor = Cp.Card,
            shape = RoundedCornerShape(14.dp),
        ) {
            androidx.compose.material3.DropdownMenuItem(
                text = { Text("Load queue from server", style = MaterialTheme.typography.bodyLarge) },
                leadingIcon = { CpIcon(R.drawable.ic_cloud_download, size = 18.dp, tint = Cp.TextSoft) },
                onClick = { open = false; controls.loadQueueFromServer() },
            )
            androidx.compose.material3.DropdownMenuItem(
                text = { Text("Save queue to server", style = MaterialTheme.typography.bodyLarge) },
                leadingIcon = { CpIcon(R.drawable.ic_server, size = 18.dp, tint = Cp.TextSoft) },
                onClick = { open = false; controls.saveQueueToServer() },
            )
        }
    }
}
