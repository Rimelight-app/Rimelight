package com.tonihk00.clearplay.ui.library

import com.tonihk00.clearplay.ui.liquid.*
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import kotlinx.coroutines.launch
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.gestures.awaitLongPressOrCancellation
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import com.tonihk00.clearplay.ui.components.glassPanel
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.clickable
import androidx.compose.ui.unit.Dp
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import com.tonihk00.clearplay.data.AlbumSort
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.Genre
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.Starred
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.ui.EmptyState
import com.tonihk00.clearplay.ui.Load
import com.tonihk00.clearplay.ui.LoadBox
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.Shows
import com.tonihk00.clearplay.ui.edited
import com.tonihk00.clearplay.ui.forgetLoads
import com.tonihk00.clearplay.ui.rememberLoad
import com.tonihk00.clearplay.ui.components.AlbumCard
import com.tonihk00.clearplay.ui.components.ArtistRow
import com.tonihk00.clearplay.ui.components.ChoiceSheet
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.Logo
import com.tonihk00.clearplay.ui.components.PillTabs
import com.tonihk00.clearplay.ui.components.SectionLabel
import com.tonihk00.clearplay.ui.components.SheetMore
import com.tonihk00.clearplay.ui.components.SimpleRow
import com.tonihk00.clearplay.ui.components.SongRow
import com.tonihk00.clearplay.ui.components.formatLongDuration
import com.tonihk00.clearplay.ui.components.greyUnless
import com.tonihk00.clearplay.ui.theme.Cp

val LibraryTabs = listOf("Albums", "Artists", "Songs", "Playlists", "Favourites", "Genres", "Downloads")

@Composable
fun LibraryScreen(
    bottomPadding: Dp,
    playingId: String?,
    modifier: Modifier = Modifier,
    initialTab: Int? = null,
    /** The selected tab when the app holds it (AppRoot, so a shortcut can open Downloads). */
    tab: Int? = null,
    onTab: ((Int) -> Unit)? = null,
    libraryHaze: dev.chrisbanes.haze.HazeState? = null,
    albumSort: AlbumSort = AlbumSort.Name,
    /** Null: the order can't be changed, there is no button for it. */
    onAlbumSort: ((AlbumSort) -> Unit)? = null,
    albumOrder: AlbumOrder = remember { AlbumOrder() },
) {
    var ownTab by rememberSaveable { mutableStateOf(initialTab ?: 0) }
    val current = tab ?: ownTab
    fun select(t: Int) { if (onTab != null) onTab(t) else ownTab = t }
    // Long-press selection of albums, shared by the album grids.
    val selection = remember { androidx.compose.runtime.mutableStateMapOf<String, Album>() }
    var visible by remember { mutableStateOf<List<Album>>(emptyList()) }
    val sel = remember(selection) { AlbumSelection(selection) { visible = it } }
    androidx.activity.compose.BackHandler(selection.isNotEmpty()) { selection.clear() }
    LaunchedEffect(current) {
        selection.clear()
        if (current != 0) albumOrder.leave()
    }
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    val selectAll = { visible.forEach { a -> selection[a.id] = a } }
    // Where each tab was left (its list's saved scroll state), for this account's library only.
    val places = androidx.compose.runtime.saveable.rememberSaveableStateHolder()
    val library = com.tonihk00.clearplay.ui.LocalLibrary.current ?: LocalClient.current
    val owner = remember(library) { ownerKey(library) }
    var sorting by remember { mutableStateOf(false) }
    // Looked for when the sheet is asked for, not while the albums load; a moment later it opens, with it or without.
    var rediscover by remember(library) { mutableStateOf(emptyList<String>()) }
    val actions = LocalActions.current
    val asking = androidx.compose.runtime.rememberCoroutineScope()
    val playable = com.tonihk00.clearplay.ui.LocalPlayable.current
    fun sort() {
        if (sorting) return
        asking.launch {
            val now = playable.value
            rediscover = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) {
                kotlinx.coroutines.withTimeoutOrNull(REDISCOVER_MS) { runCatching { (library as? AppLibrary)?.rediscover(now::album) }.getOrNull() }
            }.orEmpty()
            sorting = true
        }
    }
    // Before the library was read once, the server sends it page by page, by name.
    val sorts = onAlbumSort != null && current == 0 && isStored(library)
    Column(modifier.fillMaxSize()) {
        AnimatedContent(
            selection.isNotEmpty(),
            transitionSpec = { fadeIn(tween(Cp.ControlMs)) togetherWith fadeOut(tween(120)) },
            label = "libheader",
        ) { selecting ->
            if (selecting && liquid) SelectionTitle(selection.size, selectAll, { selection.clear() }, liquid = true)
            else if (selecting) SelectionBar(selection.values.toList(), selectAll, { selection.clear() })
            else LibraryHeader(albumSort.takeIf { sorts }, ::sort)
        }
        PinnedControl(pageHaze = libraryHaze, header = {
            if (!liquid) {
                PillTabs(LibraryTabs, current, { select(it) }, Modifier.padding(bottom = 8.dp))
            } else LiquidLibraryControl(selection.values.toList(), current, ::select) { selection.clear() }
        }) { inset ->
            AnimatedContent(
                current,
                transitionSpec = { fadeIn(tween(200, easing = Cp.EaseOutSoft)) togetherWith fadeOut(tween(90)) },
                label = "libtab",
            ) { t ->
                val pad = PaddingValues(start = 12.dp, end = 12.dp, top = inset + 4.dp, bottom = bottomPadding + 12.dp)
                places.SaveableStateProvider("$t@$owner") {
                    when (t) {
                        0 -> AlbumsTab(pad, sel, albumSort, albumOrder) { select(DownloadsTabIndex) }
                        1 -> ArtistsTab(pad)
                        2 -> SongsTab(pad, playingId)
                        3 -> PlaylistsTab(pad)
                        4 -> FavoritesTab(pad, playingId)
                        5 -> GenresTab(pad)
                        else -> DownloadsTab(pad, sel)
                    }
                }
            }
        }
    }
    if (sorting && onAlbumSort != null) ChoiceSheet("Sort albums", AlbumSort.entries, albumSort, AlbumSort::label, { sorting = false },
        more = rediscover.takeIf { it.isNotEmpty() }?.let { ids -> SheetMore("Rediscover", REDISCOVER_LINE) { actions.openRediscover(ids) } }, onSelect = onAlbumSort)
}

/** So long the sort sheet waits for [AppLibrary.rediscover]: nobody notices, and a phone that is busy still gets its sheet. */
private const val REDISCOVER_MS = 200L

/** [sort]: the Albums tab's order, while there is a button for it. */
@Composable
private fun LibraryHeader(sort: AlbumSort?, onSort: () -> Unit) {
    val actions = LocalActions.current
    Row(
        Modifier.fillMaxWidth().statusBarsPadding().padding(start = 20.dp, end = 12.dp, top = 12.dp, bottom = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Logo(Modifier.size(30.dp))
        Spacer(Modifier.size(12.dp))
        Text("Library", style = MaterialTheme.typography.headlineMedium)
        // Offline: the same library, built from downloads (and phone music).
        Box(Modifier.weight(1f).padding(start = 10.dp)) {
            val logIn = com.tonihk00.clearplay.ui.LocalLogInAgain.current
            when {
                com.tonihk00.clearplay.ui.LocalOnline.current -> Unit
                // The server is there and says no: a new login is what helps.
                com.tonihk00.clearplay.ui.LocalLoginRefused.current && logIn != null -> Box(
                    // Room for a finger, without making the header higher: the tabs stay where they are.
                    Modifier.height(24.dp).wrapContentHeight(unbounded = true).clip(androidx.compose.foundation.shape.CircleShape)
                        .clickable(role = androidx.compose.ui.semantics.Role.Button, onClick = logIn).heightIn(min = 48.dp),
                    contentAlignment = Alignment.Center,
                ) { com.tonihk00.clearplay.ui.components.MetaChip("Log in again") }
                else -> com.tonihk00.clearplay.ui.components.MetaChip("Offline")
            }
        }
        // The last order stays named while the button fades.
        var last by remember { mutableStateOf(sort) }
        if (sort != null) last = sort
        AnimatedVisibility(sort != null, enter = fadeIn(tween(200, easing = Cp.EaseOutSoft)), exit = fadeOut(tween(90))) {
            IconButtonCp(R.drawable.ic_arrow_down_wide_narrow, "Sort albums", onSort, Modifier.semantics { last?.let { stateDescription = it.label } }.padding(end = 8.dp), outlined = true)
        }
        val playable = com.tonihk00.clearplay.ui.LocalPlayable.current
        val some by remember(playable) { derivedStateOf { playable.value.some } }
        IconButtonCp(R.drawable.ic_shuffle, "Shuffle library", { actions.shuffleLibrary() }, outlined = true, enabled = some)
    }
}

const val DownloadsTabIndex = 6

/** Names whose library this is in saved state: the same after a restart, and without the address or the user's name. */
private fun ownerKey(library: com.tonihk00.clearplay.data.api.MusicLibrary?): String = when (library) {
    null -> ""
    is com.tonihk00.clearplay.data.api.SubsonicClient ->
        com.tonihk00.clearplay.player.CoverUris.hashOf("${library.server.user}@${library.server.baseUrl}")
    is com.tonihk00.clearplay.data.library.AppLibrary ->
        com.tonihk00.clearplay.player.CoverUris.hashOf("${library.client.server.user}@${library.client.server.baseUrl}")
    is com.tonihk00.clearplay.data.api.OfflineLibrary -> "offline"
    else -> System.identityHashCode(library).toString()
}

fun isOnline(context: android.content.Context): Boolean {
    val cm = context.getSystemService(android.net.ConnectivityManager::class.java) ?: return true
    val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
    return caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
}

/** Shown when the server can't be reached: points to the downloads. */
@Composable
fun OfflineState(onDownloads: () -> Unit, onRetry: (() -> Unit)? = null) {
    Column(
        Modifier.fillMaxSize().padding(40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
    ) {
        com.tonihk00.clearplay.ui.components.CpIcon(R.drawable.ic_cloud_download, size = 32.dp, tint = Cp.TextFaint)
        Text("Can't reach your server", style = MaterialTheme.typography.titleMedium, color = Cp.TextSoft)
        Text("Your downloads still play.", style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint)
        Spacer(Modifier.height(8.dp))
        com.tonihk00.clearplay.ui.components.PrimaryPill("Downloads", R.drawable.ic_download, onDownloads)
        if (onRetry != null) RetryText(onRetry)
    }
}

@Composable
private fun RetryText(onRetry: () -> Unit) {
    Box(
        Modifier.clip(androidx.compose.foundation.shape.CircleShape)
            .clickable(role = androidx.compose.ui.semantics.Role.Button, onClick = onRetry)
            .heightIn(min = 48.dp).padding(horizontal = 20.dp),
        contentAlignment = Alignment.Center,
    ) { Text("Retry", style = MaterialTheme.typography.labelLarge, color = Cp.TextSoft) }
}

/** Under the rows that did load, when the next page failed. */
@Composable
private fun MoreFailed(onRetry: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(vertical = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text("Couldn't load more", style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint)
        RetryText(onRetry)
    }
}

/** Selection state handed to album grids. */
class AlbumSelection(val map: MutableMap<String, Album>, val setVisible: (List<Album>) -> Unit) {
    val active get() = map.isNotEmpty()
    fun toggle(a: Album) { if (map.containsKey(a.id)) map.remove(a.id) else map[a.id] = a }
    fun isSelected(a: Album) = map.containsKey(a.id)
}

/** Opens [album] from its tile in a grid: its cover may travel to the page. */
@Composable
internal fun openFromTile(album: Album): () -> Unit {
    val actions = LocalActions.current
    val travel = com.tonihk00.clearplay.ui.shell.LocalCoverTravel.current
    val page = com.tonihk00.clearplay.ui.shell.LocalTravelPage.current
    return {
        if (page != null) travel?.tap(page.entry, album)
        actions.openAlbum(album.id)
    }
}

/**
 * Album grid item honouring selection: tap opens (or toggles while selecting). In grids with
 * [dragSelect] the long-press is handled by the grid, so it can continue into a drag.
 */
@Composable
fun SelectableAlbum(album: Album, sel: AlbumSelection?, modifier: Modifier = Modifier, gridHandlesLongPress: Boolean = false) {
    val open = openFromTile(album)
    AlbumCard(
        album,
        onClick = { if (sel?.active == true) sel.toggle(album) else open() },
        modifier = modifier,
        selected = if (sel?.active == true) sel.isSelected(album) else null,
        onLongClick = if (gridHandlesLongPress) null else sel?.let { { it.toggle(album) } },
    )
}

/**
 * Long-press an album, then keep the finger down and slide: every album between the first
 * and the one under the finger is selected (or deselected, if the first one was selected).
 * Scrolls by itself near the top and bottom edges.
 */
@Composable
fun Modifier.dragSelect(grid: androidx.compose.foundation.lazy.grid.LazyGridState, albums: List<Album>, sel: AlbumSelection?, keyOf: (Album) -> Any = { it.id }): Modifier {
    if (sel == null) return this
    val haptic = androidx.compose.ui.platform.LocalHapticFeedback.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val latestAlbums = androidx.compose.runtime.rememberUpdatedState(albums)
    val motion = com.tonihk00.clearplay.ui.liquid.LocalPageMotion.current
    return this.pointerInput(sel, grid, motion) {
        fun indexAt(pos: androidx.compose.ui.geometry.Offset): Int {
            val item = grid.layoutInfo.visibleItemsInfo.firstOrNull { info ->
                pos.x >= info.offset.x && pos.x < info.offset.x + info.size.width &&
                    pos.y >= info.offset.y && pos.y < info.offset.y + info.size.height
            } ?: return -1
            return latestAlbums.value.indexOfFirst { keyOf(it) == item.key }
        }
        awaitEachGesture {
            val down = awaitFirstDown(requireUnconsumed = false)
            motion?.selects()
            val long = awaitLongPressOrCancellation(down.id) ?: return@awaitEachGesture
            val list = latestAlbums.value
            val anchor = indexAt(long.position)
            if (anchor < 0) return@awaitEachGesture
            haptic.performHapticFeedback(androidx.compose.ui.hapticfeedback.HapticFeedbackType.LongPress)
            val before = sel.map.toMap()
            val adding = !sel.isSelected(list[anchor])
            var last = -1
            fun applyRange(to: Int) {
                if (to == last) return
                last = to
                val range = minOf(anchor, to)..maxOf(anchor, to)
                sel.map.clear()
                sel.map.putAll(before)
                range.forEach { i -> list.getOrNull(i)?.let { a -> if (adding) sel.map[a.id] = a else sel.map.remove(a.id) } }
                haptic.performHapticFeedback(androidx.compose.ui.hapticfeedback.HapticFeedbackType.TextHandleMove)
            }
            applyRange(anchor)
            var edgeScroll: kotlinx.coroutines.Job? = null
            var edgeSpeed = 0f
            while (true) {
                // Initial pass: the album underneath never sees this gesture as a tap.
                val ev = awaitPointerEvent(androidx.compose.ui.input.pointer.PointerEventPass.Initial)
                val ch = ev.changes.firstOrNull { it.id == down.id } ?: break
                ch.consume()
                if (!ch.pressed) break
                indexAt(ch.position).takeIf { it >= 0 }?.let(::applyRange)
                val edge = 90.dp.toPx()
                val speed = when {
                    ch.position.y < edge -> -EDGE_PX_PER_MS
                    ch.position.y > size.height - edge -> EDGE_PX_PER_MS
                    else -> 0f
                }
                if (speed == edgeSpeed) continue
                edgeSpeed = speed
                edgeScroll?.cancel()
                // By the time that passed, so it is as fast and as smooth at 60, 90 and 120 Hz.
                if (speed != 0f) edgeScroll = scope.launch {
                    var last = androidx.compose.runtime.withFrameNanos { it }
                    while (true) {
                        val now = androidx.compose.runtime.withFrameNanos { it }
                        grid.scrollBy(speed * ((now - last) / 1_000_000f).coerceAtMost(EDGE_STALL_MS))
                        last = now
                    }
                }
            }
            edgeScroll?.cancel()
        }
    }
}

@Composable
private fun SelectionBar(albums: List<Album>, onSelectAll: () -> Unit, onClose: () -> Unit) {
    Column(Modifier.fillMaxWidth().statusBarsPadding().padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 8.dp)) {
        SelectionTitle(albums.size, onSelectAll, onClose)
        Row(
            Modifier.fillMaxWidth().padding(top = 6.dp).glassPanel(androidx.compose.foundation.shape.CircleShape).padding(4.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
        ) {
            SelectionActions(albums, onClose, 42.dp)
        }
    }
}

/**
 * Liquid: the title row takes the Library header's place (same height), and the actions are a
 * floating Thick glass capsule that slides down over the Library tabs (same height, so the list
 * under them never moves). 48 dp buttons 4 dp in: concentric with the capsule. All seven just fit on a
 * phone 360 dp wide.
 */
@Composable
private fun LiquidLibraryControl(albums: List<Album>, current: Int, select: (Int) -> Unit, onClose: () -> Unit) {
    val reduce = com.tonihk00.clearplay.ui.theme.LocalReduceMotion.current
    val selecting = albums.isNotEmpty()
    val tabs by androidx.compose.animation.core.animateFloatAsState(if (selecting) 0f else 1f,
        tween(if (reduce) 0 else Cp.ControlMs, easing = Cp.EaseOutSoft), label = "segments")
    // The last selection stays drawn while the capsule leaves.
    var shown by remember { mutableStateOf(albums) }
    if (selecting) shown = albums
    Box {
        Box(Modifier.graphicsLayer { alpha = tabs }
            .then(if (selecting) Modifier.clearAndSetSemantics {} else Modifier)) {
            LibrarySegments(LibraryTabs, current, select)
        }
        androidx.compose.animation.AnimatedVisibility(
            selecting,
            Modifier.matchParentSize(),
            enter = fadeIn(tween(160)) + (if (reduce) androidx.compose.animation.EnterTransition.None
                else androidx.compose.animation.slideInVertically(LiquidTokens.Motion.SheetOffset) { -it }),
            exit = fadeOut(tween(160)) + (if (reduce) androidx.compose.animation.ExitTransition.None
                else androidx.compose.animation.slideOutVertically(LiquidTokens.Motion.SheetOffset) { -it }),
        ) {
            Box(Modifier.padding(horizontal = 12.dp).padding(bottom = 8.dp)) {
                Row(
                    Modifier.fillMaxSize().testTag("selection-actions")
                        .liquidGlass(LiquidTokens.Piece.ThickRegular, LocalSurface.current, androidx.compose.foundation.shape.CircleShape)
                        .padding(vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    SelectionActions(shown, onClose, 48.dp)
                }
            }
        }
    }
}

@Composable
private fun SelectionTitle(count: Int, onSelectAll: () -> Unit, onClose: () -> Unit, liquid: Boolean = false) {
    Row(
        if (liquid) Modifier.fillMaxWidth().statusBarsPadding().padding(start = 12.dp, end = 12.dp, top = 12.dp, bottom = 12.dp).heightIn(min = 44.dp)
        else Modifier,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButtonCp(R.drawable.ic_x, "Cancel", onClose, size = 42.dp)
        Text(
            "$count selected",
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.weight(1f).padding(start = 6.dp),
        )
        Text(
            "Select all",
            Modifier.clip(androidx.compose.foundation.shape.CircleShape).clickable(onClick = onSelectAll).padding(horizontal = 12.dp, vertical = 8.dp),
            style = MaterialTheme.typography.labelLarge,
            color = Cp.TextSoft,
        )
    }
}

@Composable
private fun SelectionActions(albums: List<Album>, onClose: () -> Unit, size: Dp) {
    val actions = LocalActions.current
    val states = com.tonihk00.clearplay.ui.LocalDownloadStates.current
    val someDownloaded by remember(states) { derivedStateOf { states.value.isNotEmpty() } }
    val playable = com.tonihk00.clearplay.ui.LocalPlayable.current
    val some by remember(playable, albums) { derivedStateOf { albums.any { playable.value.album(it.id) } } }
    val server = com.tonihk00.clearplay.ui.LocalLibrary.current?.hasServer != false
    fun run(a: com.tonihk00.clearplay.ui.AlbumBulk) { actions.albums(albums, a); onClose() }
    IconButtonCp(R.drawable.ic_play_filled, "Play", { run(com.tonihk00.clearplay.ui.AlbumBulk.Play) }, size = size, iconSize = 20.dp, tint = Cp.TextStrong, enabled = some)
    IconButtonCp(R.drawable.ic_shuffle, "Shuffle", { run(com.tonihk00.clearplay.ui.AlbumBulk.Shuffle) }, size = size, iconSize = 20.dp, tint = Cp.TextStrong, enabled = some)
    IconButtonCp(R.drawable.ic_list_start, "Play next", { run(com.tonihk00.clearplay.ui.AlbumBulk.PlayNext) }, size = size, iconSize = 20.dp, tint = Cp.TextStrong, enabled = some)
    IconButtonCp(R.drawable.ic_list_plus, "Add to queue", { run(com.tonihk00.clearplay.ui.AlbumBulk.AddToQueue) }, size = size, iconSize = 20.dp, tint = Cp.TextStrong, enabled = some)
    if (server && albums.any { !AppLibrary.isPhones(it.id) }) IconButtonCp(R.drawable.ic_list_music, "Add to playlist", { run(com.tonihk00.clearplay.ui.AlbumBulk.AddToPlaylist) }, size = size, iconSize = 20.dp, tint = Cp.TextStrong)
    if (server) IconButtonCp(R.drawable.ic_download, "Download", { run(com.tonihk00.clearplay.ui.AlbumBulk.Download) }, size = size, iconSize = 20.dp, tint = Cp.TextStrong, enabled = com.tonihk00.clearplay.ui.LocalOnline.current)
    if (someDownloaded) IconButtonCp(R.drawable.ic_trash_2, "Remove download", { run(com.tonihk00.clearplay.ui.AlbumBulk.RemoveDownload) }, size = size, iconSize = 20.dp, tint = Cp.TextStrong)
}

/**
 * Where the albums' tiles are while they are ordered by what was played. A listen changes that order, but no tile
 * moves while someone looks, nor while an album is open over the grid: the new order comes when the tab is opened again.
 */
class AlbumOrder {
    private var sort = AlbumSort.Name
    private var ids: List<String>? = null
    /** Counts how often the tab was left: what was read before that is read again. */
    var visit = 0
        private set

    fun leave() { if (ids != null) { ids = null; visit++ } }

    /** [fresh] on the places the albums have already; as it is when albums came or went. */
    fun of(sort: AlbumSort, fresh: List<Album>): List<Album> {
        if (!sort.byListening) { ids = null; return fresh }
        ids?.takeIf { this.sort == sort && it.size == fresh.size }?.let { places ->
            val albums = fresh.associateBy { it.id }
            places.mapNotNull { albums[it] }.takeIf { it.size == fresh.size }?.let { return it }
        }
        this.sort = sort
        ids = fresh.map { it.id }
        return fresh
    }
}

/** What the grid shows, and in which order. */
private class Tiles(val sort: AlbumSort, val albums: List<Album>)

@Composable
fun AlbumsTab(pad: PaddingValues, sel: AlbumSelection? = null, albumSort: AlbumSort = AlbumSort.Name, order: AlbumOrder = remember { AlbumOrder() }, onDownloads: () -> Unit = {}) {
    val client = com.tonihk00.clearplay.ui.LocalLibrary.current ?: LocalClient.current
    val stored = isStored(client)
    val sort = if (stored) albumSort else AlbumSort.Name
    // Another order: the one before stays until this one is read, then the new list begins at its start.
    val last = remember(client) { arrayOfNulls<Tiles>(1) }
    val name = if (sort.byListening) "albums:$sort:${order.visit}" else "albums:$sort"
    // The whole list from the phone; the first tiles of a big one a moment earlier.
    val all = if (stored) (rememberLoad(name, *Shows.albums) { inOrder(sort, Int.MAX_VALUE) }.value as? Load.Done)?.value else null
    val placed = remember(all, sort) { all?.let { Tiles(sort, order.of(sort, it)) } }
    val before = last[0]?.takeIf { it.albums.isNotEmpty() }
    val grid = key(if (placed == null && before != null) before.sort else sort) { rememberLazyGridState() }
    // (not when coming back to a place further down).
    val start = if (stored && placed == null && before == null && grid.firstVisibleItemIndex == 0) (rememberLoad("albums-start:$sort", *Shows.albums) { inOrder(sort, ALBUM_PAGE) }.value as? Load.Done)?.value else null
    val tiles = if (stored) placed ?: start?.let { Tiles(sort, it) } ?: before else null
    val cache = com.tonihk00.clearplay.ui.screenCache()
    // One order is kept, not all of them.
    LaunchedEffect(name, placed != null) { if (placed != null) cache.forgetLoads("albums", name) }
    // Until the library was read for the first time it grows page by page from the server.
    val growing = rememberGrowing("albums", ALBUM_PAGE, client, !stored, { n -> (grid.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= n - 8 }, lostToo = true) { size, offset -> albumList(ALBUM_SORT, size, offset) }
    val albums: List<Album> = tiles?.albums ?: growing.items
    SideEffect { last[0] = tiles ?: if (stored) null else Tiles(AlbumSort.Name, growing.items) }
    val end = placed != null || (!stored && growing.end)
    val loading = !stored && growing.loading
    LaunchedEffect(tiles, albums.size) { sel?.setVisible?.invoke(albums.toList()) }
    // Startup is "fully drawn" once the first page is in and every cover on screen has loaded
    // (Activity.reportFullyDrawn, read by the startup benchmark). Reported once per activity.
    var coversLoaded by remember { mutableStateOf(0) }
    val coverLoaded = remember { { coversLoaded++; Unit } }
    androidx.activity.compose.ReportDrawnWhen {
        val visible = grid.layoutInfo.visibleItemsInfo.size
        albums.isNotEmpty() && visible > 0 && coversLoaded >= minOf(visible, albums.size)
    }
    growing.error?.takeIf { albums.isEmpty() && !stored }?.let { e ->
        val retry = growing::retry
        return if (client?.serverAnswers != false && e is com.tonihk00.clearplay.data.api.SubsonicException) {
            com.tonihk00.clearplay.ui.LoadBox<Unit>(com.tonihk00.clearplay.ui.failedLoad(e, client!!, retry)) {}
        } else OfflineState(onDownloads, retry)
    }
    if (albums.isEmpty() && end) return EmptyState(R.drawable.ic_disc_3, "No albums yet")
    if (albums.isEmpty()) {
        if (loading) com.tonihk00.clearplay.ui.components.Waiting { com.tonihk00.clearplay.ui.components.WaitingTiles(pad) }
        return
    }
    // Live covers in the grid (Settings → Live covers → Albums grid); null, and nothing at all, when off.
    val gridLive = com.tonihk00.clearplay.ui.components.rememberGridLive(grid) { albums }
    val back = com.tonihk00.clearplay.ui.shell.rememberTilesBack(grid)
    androidx.compose.runtime.CompositionLocalProvider(com.tonihk00.clearplay.ui.components.LocalGridLive provides gridLive) {
    LazyVerticalGrid(
        GridCells.Adaptive(150.dp),
        state = grid,
        contentPadding = pad,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize().dragSelect(grid, albums, sel),
    ) {
        items(albums, key = { it.id }) {
            back?.placeOf(it.id)?.let { high -> return@items com.tonihk00.clearplay.ui.shell.EmptyTile(high) }
            androidx.compose.runtime.CompositionLocalProvider(com.tonihk00.clearplay.ui.components.LocalCoverLoaded provides coverLoaded) {
                SelectableAlbum(it, sel, gridHandlesLongPress = sel != null)
            }
        }
        if (!stored && growing.error != null) item(span = { GridItemSpan(maxLineSpan) }) { MoreFailed(growing::retry) }
        if (loading) item(span = { GridItemSpan(maxLineSpan) }) { LoadBox<Unit>(com.tonihk00.clearplay.ui.Load.Loading) {} }
    }
    }
}

/** Selecting near the top or bottom edge scrolls on: 18 px every 16 ms until 1.7.2. */
private const val EDGE_PX_PER_MS = 18f / 16f
private const val EDGE_STALL_MS = 48f

/** By name (Navidrome's getAlbumList2 type): how the server sends the albums while the library isn't on the phone yet. */
const val ALBUM_SORT = "alphabeticalByName"

private suspend fun com.tonihk00.clearplay.data.api.MusicLibrary.inOrder(sort: AlbumSort, size: Int): List<Album> =
    (this as? AppLibrary)?.albumsBy(sort, size, 0) ?: albumList(ALBUM_SORT, size, 0)

/** So many albums at once: the server's pages, and the start of a big library. */
private const val ALBUM_PAGE = 60

/** The library is on the phone, complete: lists don't grow any more, they are there. */
@Composable
private fun isStored(library: com.tonihk00.clearplay.data.api.MusicLibrary?): Boolean =
    (library as? AppLibrary)?.from?.collectAsState()?.value.let { it == AppLibrary.From.Store || it == AppLibrary.From.Opening }

/**
 * How many rows a tab shows that was just opened: none in its first frame, then three more in each. All of them at once
 * was one frame of 55 to 60 ms the first time. A tab that comes back scrolled has them all, or it would lose its place.
 */
@Composable
private fun rowsOf(list: androidx.compose.foundation.lazy.LazyListState) = belowHeader(TAB_ROWS) { list.atTop }
private val TAB_ROWS = intArrayOf(3, 6, 9, 12)

@Composable
fun ArtistsTab(pad: PaddingValues) {
    val actions = LocalActions.current
    val state by rememberLoad("artists", *Shows.artists) { artists() }
    LoadBox(state, waiting = { com.tonihk00.clearplay.ui.components.WaitingRows(pad, androidx.compose.foundation.shape.CircleShape) }) { list: List<Artist> ->
        if (list.isEmpty()) return@LoadBox EmptyState(R.drawable.ic_user, "No artists yet")
        val place = rememberLazyListState()
        val shown = rowsOf(place)
        LazyColumn(Modifier.fillMaxSize(), place, pad) {
            items(minOf(list.size, shown.intValue), key = { list[it].id }) { list[it].let { a -> ArtistRow(a, { actions.openArtist(a.id) }) } }
        }
    }
}

@Composable
fun SongsTab(pad: PaddingValues, playingId: String?) {
    val client = com.tonihk00.clearplay.ui.LocalLibrary.current ?: LocalClient.current
    val actions = LocalActions.current
    val playable = com.tonihk00.clearplay.ui.LocalPlayable.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val list = rememberLazyListState()
    val stored = isStored(client)
    // From the phone: every row has its place at once, the songs are read in blocks around the screen.
    val all = if (stored) (rememberLoad("songs", *Shows.songs) { allSongRows() }.value as? Load.Done)?.value else null
    val rows = all?.let { rememberRows("songs", it).also { r -> ReadRows(r, list) } }
    // Until the library was read for the first time it grows page by page from the server.
    val growing = rememberGrowing("songs", 200, client, !stored, { n -> (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) >= n - 15 }) { size, offset -> songs(size, offset) }
    val songs = growing.items
    // Some milliseconds; a list without its rows would forget where it was left.
    if (stored && rows == null && songs.isEmpty()) return
    val empty = if (rows != null) rows.size == 0 else songs.isEmpty()
    if (empty) {
        val error = growing.error
        if (rows == null && !stored && error != null && client != null) {
            return LoadBox<Unit>(com.tonihk00.clearplay.ui.failedLoad(error, client, growing::retry)) {}
        }
        if (rows != null || growing.end) return EmptyState(R.drawable.ic_music, "No songs yet")
    }
    val shown = rowsOf(list)
    LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = pad) {
        item {
            val some by remember(playable) { derivedStateOf { playable.value.some } }
            SimpleRow("Shuffle library", "Plays everything in random order, then keeps going", { actions.shuffleLibrary() }, icon = R.drawable.ic_shuffle, enabled = some)
            Spacer(Modifier.height(8.dp))
        }
        if (rows != null) items(minOf(rows.size, shown.intValue), key = rows::key) { i ->
            val s = rows[i] ?: return@items com.tonihk00.clearplay.ui.components.EmptySongRow()
            val song = s.edited()
            SongRow(song, { scope.launch { (client as AppLibrary).around(i, s, playable.value).let { (those, at) -> actions.play(those, at) } } }, { actions.songMenu(song) }, playing = s.id == playingId)
        } else {
            itemsIndexed(songs, key = { i, s -> "${s.id}-$i" }) { i, s ->
                val song = s.edited()
                SongRow(song, { actions.play(songs, i) }, { actions.songMenu(song) }, playing = s.id == playingId)
            }
            if (songs.isEmpty() && !stored) item { com.tonihk00.clearplay.ui.components.Waiting(Modifier.fillParentMaxHeight()) { com.tonihk00.clearplay.ui.components.WaitingRows() } }
            if (growing.error != null && !stored) item { MoreFailed(growing::retry) }
        }
    }
}

/** The list of all songs: how many, and the first of them. */
private suspend fun com.tonihk00.clearplay.data.api.MusicLibrary.allSongRows(): SongList {
    this as AppLibrary
    val version = stamp("song")
    val n = songCount() ?: 0
    return SongList(n, null, songs(minOf(n, SongRows.BLOCK), 0), version)
}

/** What playing row [i] of the list of all songs queues: up to 1,000 songs around it, offline those of them that play. */
private suspend fun AppLibrary.around(i: Int, song: Song, now: com.tonihk00.clearplay.data.Playable): Pair<List<Song>, Int> {
    if (now.everything) {
        val from = (i - SongRows.BEFORE).coerceAtLeast(0)
        val songs = songs(SongRows.QUEUE, from)
        // The list may have changed since the tap: that song all the same.
        return songs to songs.indexOfFirst { it.id == song.id }.let { if (it >= 0) it else (i - from).coerceIn(0, songs.lastIndex.coerceAtLeast(0)) }
    }
    val ids = songIdsThatPlay().orEmpty()
    val (rows, at) = SongRows.queue(ids.size, ids.indexOf(song.id).coerceAtLeast(0), SongRows.QUEUE)
    return songsWithIds(rows.map { ids[it] }) to at
}

@Composable
fun PlaylistsTab(pad: PaddingValues) {
    val actions = LocalActions.current
    val state by rememberLoad("playlists", *Shows.playlists) { playlists() }
    LoadBox(state, waiting = { com.tonihk00.clearplay.ui.components.WaitingRows(pad) }) { list: List<Playlist> ->
        val server = com.tonihk00.clearplay.ui.LocalLibrary.current?.hasServer == true
        if (list.isEmpty() && !server) return@LoadBox EmptyState(R.drawable.ic_list_music, "No playlists yet")
        val place = rememberLazyListState()
        val shown = rowsOf(place)
        LazyColumn(Modifier.fillMaxSize(), place, pad) {
            if (server) item(key = "new playlist") {
                // Offline a tap says what it needs.
                SimpleRow("New playlist", "Name it, then add songs", actions::newPlaylist, Modifier.greyUnless(com.tonihk00.clearplay.ui.LocalOnline.current), icon = R.drawable.ic_plus)
            }
            if (list.isEmpty()) item { Box(Modifier.fillParentMaxHeight(.7f)) { EmptyState(R.drawable.ic_list_music, "No playlists yet") } }
            items(minOf(list.size, shown.intValue), key = { list[it].id }) { i ->
                val it = list[i]
                SimpleRow(it.name, "${com.tonihk00.clearplay.ui.components.countOf(it.songCount, "song")} · ${formatLongDuration(it.duration)}", { actions.openPlaylist(it.id) }, coverArt = it.coverArt)
            }
        }
    }
}

@Composable
fun FavoritesTab(pad: PaddingValues, playingId: String?) {
    val actions = LocalActions.current
    val state by rememberLoad("favourites", *Shows.favourites) { starred() }
    LoadBox(state, waiting = { com.tonihk00.clearplay.ui.components.WaitingRows(pad) }) { s: Starred -> FavoritesContent(s, pad, playingId, actions) }
}

@Composable
fun FavoritesContent(s: Starred, pad: PaddingValues, playingId: String?, actions: com.tonihk00.clearplay.ui.UiActions) {
    if (s.songs.isEmpty() && s.albums.isEmpty() && s.artists.isEmpty()) {
        return EmptyState(R.drawable.ic_heart, "No favourites yet", "Tap the heart on a song to keep it here.")
    }
    val place = rememberLazyListState()
    val shown = rowsOf(place)
    LazyColumn(Modifier.fillMaxSize(), place, pad) {
        if (s.albums.isNotEmpty()) {
            item { SectionLabel("Albums", Modifier.padding(start = 8.dp, top = 4.dp, bottom = 8.dp)) }
            item {
                androidx.compose.foundation.lazy.LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(s.albums, key = { it.id }) { AlbumCard(it, { actions.openAlbum(it.id) }, Modifier.size(width = 140.dp, height = 190.dp)) }
                }
            }
        }
        if (s.songs.isNotEmpty()) {
            item { SectionLabel("Songs", Modifier.padding(start = 8.dp, top = 16.dp, bottom = 8.dp)) }
            items(minOf(s.songs.size, shown.intValue), key = { s.songs[it].id }) { i ->
                val raw = s.songs[i]
                val song = raw.edited()
                SongRow(song, { actions.play(s.songs, i, queue = com.tonihk00.clearplay.player.QueueTitle.FAVOURITES) }, { actions.songMenu(song) }, playing = raw.id == playingId)
            }
        }
        if (s.artists.isNotEmpty() && shown.intValue >= s.songs.size) {
            item { SectionLabel("Artists", Modifier.padding(start = 8.dp, top = 16.dp, bottom = 8.dp)) }
            items(s.artists, key = { it.id }) { ArtistRow(it, { actions.openArtist(it.id) }) }
        }
    }
}

@Composable
fun GenresTab(pad: PaddingValues) {
    val actions = LocalActions.current
    val state by rememberLoad("genres", *Shows.genres) { genres() }
    LoadBox(state, waiting = { com.tonihk00.clearplay.ui.components.WaitingRows(pad) }) { list: List<Genre> ->
        if (list.isEmpty()) return@LoadBox EmptyState(R.drawable.ic_tag, "No genres yet")
        val place = rememberLazyListState()
        val shown = rowsOf(place)
        LazyColumn(Modifier.fillMaxSize(), place, pad) {
            items(minOf(list.size, shown.intValue), key = { list[it].value }) { i ->
                val it = list[i]
                SimpleRow(it.value, "${com.tonihk00.clearplay.ui.components.countOf(it.songCount, "song")} · ${com.tonihk00.clearplay.ui.components.countOf(it.albumCount, "album")}", { actions.openGenre(it.value) }, icon = R.drawable.ic_tag)
            }
        }
    }
}

/** What is still downloading and what failed, over the albums that play: a first download that failed was nowhere to be seen. */
@Composable
private fun UnfinishedDownloads(pending: com.tonihk00.clearplay.ui.PendingWork) {
    val d = pending.downloads
    fun songs(n: Int) = com.tonihk00.clearplay.ui.components.countOf(n, "song")
    Column(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, bottom = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (d.running.isNotEmpty()) Text(
            if (d.waitingForWifi) "${songs(d.running.size)} waiting for Wi-Fi" else "Downloading ${songs(d.running.size)}",
            style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft,
        )
        if (d.failed.isNotEmpty()) Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                val only = d.failed.singleOrNull()
                Text(
                    if (only != null) "Couldn't download ${only.first.title}" else "Couldn't download ${songs(d.failed.size)}",
                    style = MaterialTheme.typography.titleSmall, color = Cp.TextStrong, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                )
                // One reason when they share it (the likely case: no space, no server).
                val why = d.failed.mapTo(HashSet()) { it.second }.singleOrNull() ?: com.tonihk00.clearplay.data.DownloadError.Other
                Text(if (pending.retry == null) "Connect to your server to try again" else why.text, style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint)
            }
            pending.retry?.let { RetryText(it) }
        }
    }
}

/** [songs] as albums, in the order their first song comes. */
private fun albumsOf(songs: List<Song>): List<Album> = songs.groupBy { it.albumId ?: it.id }.map { (id, s) ->
    val f = s.first()
    Album(
        id = id, name = f.album ?: f.title, artist = f.artist, artistId = f.artistId,
        coverArt = s.firstNotNullOfOrNull { it.coverArt }, songCount = s.size,
        duration = s.sumOf { it.duration }, year = f.year, genre = f.genre, song = s,
    )
}

/** Downloaded albums (tap to open, long-press to select), then the phone's own music; everything here plays offline. */
@Composable
fun DownloadsTab(pad: PaddingValues, sel: AlbumSelection? = null) {
    val actions = LocalActions.current
    val songs = com.tonihk00.clearplay.ui.LocalDownloadedSongs.current
    val pending = com.tonihk00.clearplay.ui.LocalPendingDownloads.current
    val unfinished = pending.downloads.running.isNotEmpty() || pending.downloads.failed.isNotEmpty()
    val phone = com.tonihk00.clearplay.ui.LocalPhoneMusic.current
    if (songs.isEmpty() && phone.isEmpty()) {
        if (unfinished) return Column(Modifier.fillMaxSize().padding(pad)) { UnfinishedDownloads(pending) }
        return EmptyState(
            R.drawable.ic_download, "No downloads yet",
            "Tap the download button on an album or playlist, or long-press albums to download several at once.",
        )
    }
    val albums = remember(songs) { albumsOf(songs) }
    val phoneAlbums = remember(phone) { albumsOf(phone).sortedBy { it.name.lowercase() } }
    val every = remember(albums, phoneAlbums) { albums + phoneAlbums }
    LaunchedEffect(every) { sel?.setVisible?.invoke(every) }
    val grid = rememberLazyGridState()
    val back = com.tonihk00.clearplay.ui.shell.rememberTilesBack(grid) { (it as String).removePrefix("dl") }
    @Composable fun tile(a: Album) {
        val place = back?.placeOf("dl" + a.id)
        if (place != null) com.tonihk00.clearplay.ui.shell.EmptyTile(place) else SelectableAlbum(a, sel, gridHandlesLongPress = sel != null)
    }
    LazyVerticalGrid(
        GridCells.Adaptive(150.dp),
        state = grid,
        contentPadding = pad,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize().dragSelect(grid, every, sel) { "dl" + it.id },
    ) {
        if (unfinished) item(span = { GridItemSpan(maxLineSpan) }) { UnfinishedDownloads(pending) }
        if (songs.isNotEmpty()) {
            item(span = { GridItemSpan(maxLineSpan) }) { GroupHead(albums.size, songs, "Shuffle downloads", actions) }
            items(albums, key = { "dl" + it.id }) { tile(it) }
        }
        if (phone.isNotEmpty()) {
            item(span = { GridItemSpan(maxLineSpan) }) { SectionLabel("On this phone", Modifier.padding(start = 4.dp, top = if (songs.isEmpty()) 0.dp else 16.dp)) }
            item(span = { GridItemSpan(maxLineSpan) }) { GroupHead(phoneAlbums.size, phone, "Shuffle music on this phone", actions) }
            items(phoneAlbums, key = { "dl" + it.id }) { tile(it) }
        }
    }
}

/** How much there is, with Shuffle and Play for all of it. */
@Composable
private fun GroupHead(albums: Int, songs: List<Song>, shuffle: String, actions: com.tonihk00.clearplay.ui.UiActions) {
    // Downloads don't play with Playback source on "Always server" and no server.
    val some = songs.firstOrNull()?.let { com.tonihk00.clearplay.ui.plays(it) } ?: false
    Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(
            "$albums album${if (albums == 1) "" else "s"} · ${songs.size} song${if (songs.size == 1) "" else "s"}",
            style = MaterialTheme.typography.titleSmall, color = Cp.TextSoft, modifier = Modifier.weight(1f),
        )
        IconButtonCp(R.drawable.ic_shuffle, shuffle, { actions.play(songs, shuffle = true) }, outlined = true, enabled = some)
        Spacer(Modifier.size(8.dp))
        com.tonihk00.clearplay.ui.components.PrimaryPill("Play", R.drawable.ic_play_filled, { actions.play(songs) }, enabled = some)
    }
}
