package com.tonihk00.clearplay.ui.library

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.ui.Load
import com.tonihk00.clearplay.ui.LoadBox
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.LocalOnline
import com.tonihk00.clearplay.ui.LocalPlayable
import com.tonihk00.clearplay.ui.LocalToast
import com.tonihk00.clearplay.ui.Shows
import com.tonihk00.clearplay.ui.components.Danger
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.DragRow
import com.tonihk00.clearplay.ui.components.EmptySongRow
import com.tonihk00.clearplay.ui.components.GlassTint
import com.tonihk00.clearplay.ui.components.HeldGlassSources
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.LiftedSurface
import com.tonihk00.clearplay.ui.components.LocalSheetHost
import com.tonihk00.clearplay.ui.components.ShortMotion
import com.tonihk00.clearplay.ui.components.WaitingPage
import com.tonihk00.clearplay.ui.components.WaitingRows
import com.tonihk00.clearplay.ui.components.countOf
import com.tonihk00.clearplay.ui.components.dragsRows
import com.tonihk00.clearplay.ui.components.formatLongDuration
import com.tonihk00.clearplay.ui.components.glassPanel
import com.tonihk00.clearplay.ui.components.greyUnless
import com.tonihk00.clearplay.ui.components.liveGlass
import com.tonihk00.clearplay.ui.components.rememberRowDrag
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LiquidPageSurface
import com.tonihk00.clearplay.ui.liquid.LiquidTokens
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalSurface
import com.tonihk00.clearplay.ui.liquid.liquidGlass
import com.tonihk00.clearplay.ui.player.QueueGlass
import com.tonihk00.clearplay.ui.player.UndoPill
import com.tonihk00.clearplay.ui.player.UndoTimeout
import com.tonihk00.clearplay.ui.rememberLoad
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.rememberHazeState
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/** What a held row of a playlist blurs, the page's backdrop included ([com.tonihk00.clearplay.ui.components.Page]); null with Live glass blur off. */
@Composable
internal fun rememberHeldGlass(): QueueGlass? {
    val haze = rememberHazeState()
    val blur = LocalSheetHost.current?.haze != null
    return remember(haze, blur) { if (blur) QueueGlass(haze) else null }
}

/**
 * A playlist, and the same page while it is being edited: the rows stay where they are, but can be moved and
 * taken out ([PlaylistEditor]), and the buttons that play it give way to Rename and Delete.
 */
@Composable
fun PlaylistScreen(id: String, bottomPadding: Dp, playingId: String?, glass: QueueGlass? = null, onBack: () -> Unit) {
    val actions = LocalActions.current
    val online = LocalOnline.current
    val say = LocalToast.current
    val playable = LocalPlayable.current
    val library = LocalLibrary.current as? AppLibrary
    val scope = rememberCoroutineScope()
    val state by rememberLoad("playlist:$id", *Shows.playlist) { playlistPage(id) }
    val page = (state as? Load.Done)?.value
    // Stays a moment longer than the editing: until what was saved is what the page has read.
    var editor by remember(library, id) { mutableStateOf<PlaylistEditor?>(null) }
    val e = editor
    val editing = e?.editing == true
    var asks by rememberSaveable { mutableStateOf<Asks?>(null) }

    // False once another page is open.
    val here = remember { booleanArrayOf(true) }
    DisposableEffect(Unit) { onDispose { here[0] = false } }
    DisposableEffect(e) { onDispose { e?.close() } }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { editor?.saveNow() }
    LaunchedEffect(e, page?.seen) { page?.seen?.let { e?.follow(it) } }
    // Without the server there is nothing to edit; what isn't saved is lost, and said so.
    LaunchedEffect(online) { if (!online) { editor?.leave(); asks = null } }
    BackHandler(editing) { e?.leave() }

    fun edit() {
        val seen = page?.seen ?: return
        if (!online) return say(PlaylistEditor.OFFLINE)
        if (e != null) { e.edit(); return e.look() }
        editor = (library ?: return).edit(id, seen, say).also { it.look() }
    }
    // The phone was turned while the page asked for a name: the sheet is there again, and it belongs to the editing.
    LaunchedEffect(page != null) { if (asks != null && editor == null) edit() }

    PullDownToGoBack(onBack, enabled = !editing) {
        LiquidPageSurface({
            LoadBox(state, Modifier.statusBarsPadding().padding(top = 80.dp), waiting = { WaitingPage { WaitingRows(PaddingValues(horizontal = 18.dp, vertical = 6.dp)) } }) { p: ListPage ->
                val rows = rememberRows("playlist:$id", p.songs)
                val list = rememberLazyListState()
                val shown = belowHeader(ROWS) { list.atTop }
                ReadRows(rows, list)
                // The songs of the edited rows. Those on screen are there from the start.
                val byId = remember(e) {
                    mutableStateMapOf<String, Song>().apply {
                        if (e != null) Snapshot.withoutReadObservation { for (i in list.layoutInfo.visibleItemsInfo) if (i.index in 1..rows.size) rows[i.index - 1]?.let { put(it.id, it) } }
                    }
                }
                if (e != null) {
                    ReadEdited(e, list, p.songs, byId, library)
                    LaunchedEffect(e, editing, e.busy, e.question, e.removed, e.rows, rows.list) {
                        if (!editing && !e.busy && e.question == null && e.removed == null && rows.list.ids == e.ids) editor = null
                    }
                }
                val ids = e?.ids ?: p.songs.ids.orEmpty()
                val songs = pageSongs(ids, p.songs.first.takeIf { p.songs.complete && e == null })
                fun play(i: Int) { scope.launch(start = CoroutineStart.UNDISPATCHED) { songs.from(i, playable.value).let { (those, at) -> actions.play(those, at, queue = p.name) } } }
                val drag = if (e == null) null else rememberRowDrag(
                    list, e.rows, PlaylistEditor.Row::key, before = 1,
                    insetTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 56.dp, insetBottom = bottomPadding, onMove = { row, _, to -> e.move(row.key, to) },
                ).also { HeldGlassSources(glass, it) }
                val moves = editing && !e.tooLong
                val liquid = LocalLiquidMode.current != LiquidMode.Off
                val reduce = LocalReduceMotion.current
                LazyColumn(
                    Modifier.fillMaxSize()
                        .then(if (drag != null) Modifier.dragsRows(drag, enabled = moves) else Modifier)
                        .then(if (moves) Modifier.cardBehind(list, { drag?.rows?.size ?: 0 }, if (liquid) LiquidTokens.card else Cp.GlassFill) else Modifier),
                    state = list, contentPadding = PaddingValues(bottom = bottomPadding + 16.dp),
                ) {
                    item {
                        Column {
                            DetailHeader(
                                "Playlist", p.name, p.coverArt, listOf(countOf(ids.size, "song"), formatLongDuration(p.duration)), songs,
                                subtitle = when {
                                    !editing -> p.owner
                                    e.tooLong -> "Too long to change its songs here"
                                    ids.size > 1 -> "Hold a song to move it"
                                    else -> p.owner
                                },
                                queue = p.name,
                                instead = if (!editing) null else { -> EditButtons({ asks = Asks.Name }, { asks = Asks.Delete }) },
                            )
                            // As much as the first row has above it otherwise.
                            if (moves) Spacer(Modifier.height(CardPad))
                        }
                    }
                    when {
                        ids.isEmpty() && (e != null || rows.size == 0) -> item(key = "none") {
                            Text(
                                "No songs yet. Add some with a song's menu.", Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 24.dp),
                                style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint, textAlign = TextAlign.Center,
                            )
                        }
                        drag != null && moves -> itemsIndexed(drag.rows, key = { _, r -> r.key }) { i, row ->
                            DragRow(
                                drag, row.key, glass,
                                { Modifier.animateItem(fadeInSpec = tween(if (reduce) 0 else 140, easing = ShortMotion.Enter), fadeOutSpec = tween(if (reduce) 0 else 100, easing = ShortMotion.Exit), placementSpec = tween(if (reduce) 0 else Cp.ControlMs + 40, easing = Cp.EaseOutSoft)) },
                            ) { at, lift, frosted ->
                                val song = byId[row.id]
                                fun step(by: Int): Boolean {
                                    if (i + by !in e.rows.indices) return false
                                    e.move(row.key, i + by)
                                    scope.launch { list.keepInSight(i + by + 1) }
                                    return true
                                }
                                EditRow(song, song?.id == playingId, i, drag.rows.size, lift, frosted, glass, { e.remove(row.key, song?.title.orEmpty()) }, { step(-1) }, { step(1) }, at)
                            }
                        }
                        e != null -> items(e.rows.size, key = { e.rows[it].key }) { i -> CardRow(i, e.rows.size, byId[e.rows[i].id], playingId, actions, number = null) { play(i) } }
                        else -> songCard(rows, shown.intValue, playingId, actions) { play(it) }
                    }
                }
            }
        }) {
            BackButton({ if (editing) e.leave() else onBack() })
            if (page?.mine == true) PageButtons {
                if (editing) DonePill { e.leave() }
                else Box(Modifier.greyUnless(online)) { PageButton(R.drawable.ic_pencil, "Edit playlist", ::edit) }
            }
            UndoTimeout(e?.removed) { e?.dismissUndo() }
            Box(Modifier.fillMaxSize().padding(bottom = bottomPadding + 8.dp), contentAlignment = Alignment.BottomCenter) {
                UndoPill(e?.removed, { it.title.ifEmpty { "a song" } }, { e?.undo(it) }, { e?.dismissUndo() }, Modifier.padding(horizontal = 16.dp))
            }
        }
    }

    e?.question?.let { MissingSongsSheet(it, onSave = e::agree, onDismiss = e::disagree) }
    when (asks) {
        Asks.Name -> NameSheet("Rename playlist", page?.name.orEmpty(), library, say, { name -> e?.rename(name) == true }) { asks = null }
        Asks.Delete -> DeletePlaylistSheet(page?.name.orEmpty(), {
            asks = null
            val name = page?.name.orEmpty()
            library?.keepOn {
                if (e?.delete() == true) { say("Deleted ${short(name)}"); if (here[0]) onBack() } else say("Couldn't delete the playlist")
            }
        }) { asks = null }
        null -> Unit
    }
}

private enum class Asks { Name, Delete }

/** The songs of the edited rows that are on screen, and some around them. */
@Composable
private fun ReadEdited(e: PlaylistEditor, list: LazyListState, page: SongList, into: MutableMap<String, Song>, library: AppLibrary?) {
    val now by rememberUpdatedState(page)
    LaunchedEffect(e, list, library) {
        snapshotFlow {
            val seen = list.layoutInfo.visibleItemsInfo
            val from = ((seen.firstOrNull()?.index ?: 0) - 1 - AROUND).coerceAtLeast(0)
            val to = ((seen.lastOrNull()?.index ?: 0) + AROUND).coerceAtMost(e.rows.size)
            if (from >= to) emptyList() else e.rows.subList(from, to).map { it.id }.filter { it !in into }.distinct()
        }.collectLatest { ids ->
            if (ids.isEmpty()) return@collectLatest
            // Before the library is stored, and for songs it doesn't have yet, the page has them.
            val here = now.first.filter { it.id in ids }
            val read = library?.songsWithIds(ids - here.mapTo(HashSet()) { it.id }).orEmpty()
            for (s in here + read) into[s.id] = s
        }
    }
}

private const val AROUND = 20

/** Scrolls as far as it takes to see the item at [index] whole: TalkBack's focus is on it. */
private suspend fun LazyListState.keepInSight(index: Int) {
    val i = layoutInfo.visibleItemsInfo.firstOrNull { it.index == index } ?: return animateScrollToItem((index - 1).coerceAtLeast(0))
    val room = i.size
    val over = i.offset + i.size + room - (layoutInfo.viewportEndOffset - layoutInfo.afterContentPadding)
    val under = layoutInfo.viewportStartOffset + 2 * room - i.offset
    if (over > 0) animateScrollBy(over.toFloat()) else if (under > 0) animateScrollBy(-under.toFloat())
}

private val CardPad = 6.dp

/**
 * The rows' card, as one piece behind the rows under the header: while they change places a part of it on each
 * row would come apart.
 */
private fun Modifier.cardBehind(list: LazyListState, rowCount: () -> Int, fill: Color): Modifier = drawBehind {
    val count = rowCount()
    val info = list.layoutInfo
    val rows = info.visibleItemsInfo.filter { it.index in 1..count && it.key != "none" }
    val first = rows.firstOrNull() ?: return@drawBehind
    val last = rows.last()
    val pad = CardPad.toPx()
    val r = CornerRadius(Cp.Radius.toPx())
    val open = CornerRadius.Zero
    val side = 12.dp.toPx()
    val top = first.offset - info.viewportStartOffset - if (first.index == 1) pad else 0f
    val bottom = last.offset + last.size - info.viewportStartOffset + if (last.index == count) pad else 0f
    val above = if (first.index == 1) r else open
    val below = if (last.index == count) r else open
    drawPath(Path().apply { addRoundRect(RoundRect(Rect(Offset(side, top), Size(size.width - 2 * side, bottom - top)), above, above, below, below)) }, fill)
}

/** A song while the list is edited. TalkBack moves it with its actions; hold it and move your finger does the same. */
@Composable
private fun EditRow(
    song: Song?, playing: Boolean, place: Int, of: Int, lift: Float, frosted: Boolean, glass: QueueGlass?,
    onRemove: () -> Unit, onUp: () -> Boolean, onDown: () -> Boolean, modifier: Modifier,
) {
    Box(modifier.padding(horizontal = 18.dp)) {
        LiftedSurface(lift, frosted, glass, RowPadH, RowPadV) { surface ->
            if (song == null) return@LiftedSurface Box(surface) { EmptySongRow() }
            Row(
                surface.semantics(mergeDescendants = true) {
                    stateDescription = "${place + 1} of $of"
                    customActions = listOfNotNull(
                        CustomAccessibilityAction("Move up", onUp).takeIf { place > 0 },
                        CustomAccessibilityAction("Move down", onDown).takeIf { place < of - 1 },
                    )
                }.clip(RoundedCornerShape(12.dp)).background(if (playing) Cp.Accent else Color.Transparent).padding(horizontal = RowPadH, vertical = RowPadV),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Cover(song.coverArt, Modifier.size(48.dp), RoundedCornerShape(10.dp), 120)
                Column(Modifier.weight(1f).padding(start = 12.dp, end = 4.dp)) {
                    Text(song.title, style = MaterialTheme.typography.titleMedium, color = Cp.TextStrong.copy(alpha = 0.9f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(song.artist.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                IconButtonCp(R.drawable.ic_x, "Remove ${song.title}", onRemove, size = 48.dp, iconSize = 18.dp, tint = Cp.TextSoft)
            }
        }
    }
}

private val RowPadH = 8.dp
private val RowPadV = 6.dp

@Composable
private fun EditButtons(onRename: () -> Unit, onDelete: () -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        QuietPill("Rename", R.drawable.ic_pencil, Cp.TextStrong, onRename)
        QuietPill("Delete", R.drawable.ic_trash_2, Danger, onDelete)
    }
}

@Composable
private fun QuietPill(text: String, icon: Int, tint: Color, onClick: () -> Unit) {
    Row(
        Modifier.clip(CircleShape).glassPanel(CircleShape, strong = true).clickable(role = Role.Button, onClick = onClick).heightIn(min = 46.dp).padding(horizontal = 18.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CpIcon(icon, size = 18.dp, tint = tint)
        Spacer(Modifier.width(8.dp))
        Text(text, style = MaterialTheme.typography.titleSmall, color = tint, maxLines = 1)
    }
}

/** Top right while editing. Rows with their Remove buttons pass under it, so without Liquid's blur it is solid. */
@Composable
private fun DonePill(onClick: () -> Unit) {
    val glass = if (LocalLiquidMode.current != LiquidMode.Off && LocalSurface.current != null) Modifier.liquidGlass(LiquidTokens.Piece.ThinRegular, LocalSurface.current, CircleShape) else Modifier.liveGlass(null, CircleShape, opaque = true, tint = GlassTint.Neutral)
    Box(glass.clip(CircleShape).clickable(role = Role.Button, onClick = onClick).heightIn(min = 40.dp).padding(horizontal = 18.dp), contentAlignment = Alignment.Center) {
        Text("Done", style = MaterialTheme.typography.titleSmall, color = Cp.TextStrong)
    }
}
