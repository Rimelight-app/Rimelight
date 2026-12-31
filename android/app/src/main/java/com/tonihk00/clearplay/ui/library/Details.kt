package com.tonihk00.clearplay.ui.library

import com.tonihk00.clearplay.ui.liquid.*
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
import com.tonihk00.clearplay.ui.components.LiveCoverLayer
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.data.library.PlaylistEdits
import com.tonihk00.clearplay.data.library.editableBy
import com.tonihk00.clearplay.ui.LoadBox
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.Shows
import com.tonihk00.clearplay.ui.UiActions
import com.tonihk00.clearplay.ui.edited
import com.tonihk00.clearplay.ui.rememberLoad
import com.tonihk00.clearplay.ui.components.AlbumCard
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.MetaChip
import com.tonihk00.clearplay.ui.components.PrimaryPill
import com.tonihk00.clearplay.ui.components.PlayPausePill
import com.tonihk00.clearplay.ui.components.SectionLabel
import com.tonihk00.clearplay.ui.components.SongRow
import com.tonihk00.clearplay.ui.components.formatLongDuration
import com.tonihk00.clearplay.ui.components.glassPanel
import com.tonihk00.clearplay.ui.theme.Cp
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

@Composable
fun BackButton(onBack: () -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.statusBarsPadding().padding(12.dp)) {
        // Liquid over a page that is its glass source (LiquidPageSurface); elsewhere the old panel.
        if (LocalLiquidMode.current != LiquidMode.Off && LocalSurface.current != null) {
            LiquidRoundButton(R.drawable.ic_arrow_left, "Back", onBack)
        } else Box(Modifier.glassPanel(CircleShape, strong = true)) {
            IconButtonCp(R.drawable.ic_arrow_left, "Back", onBack, size = 40.dp, iconSize = 20.dp, tint = Cp.TextStrong)
        }
    }
}

/** Start radio on an album or artist page: a frosted round button top right, like the back button top left. */
@Composable
fun StartRadioButton(seed: com.tonihk00.clearplay.player.Radio.Seed) = PageButtons { RadioButton(seed) }

@Composable
private fun RadioButton(seed: com.tonihk00.clearplay.player.Radio.Seed) {
    if (!com.tonihk00.clearplay.ui.radioAvailable()) return
    val actions = LocalActions.current
    PageButton(R.drawable.ic_radio, "Start radio") { actions.startRadio(seed) }
}

/** The buttons top right on a page. */
@Composable
internal fun PageButtons(buttons: @Composable () -> Unit) {
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopEnd) {
        Row(Modifier.statusBarsPadding().padding(12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) { buttons() }
    }
}

@Composable
internal fun PageButton(icon: Int, name: String, onClick: () -> Unit) {
    if (LocalLiquidMode.current != LiquidMode.Off && LocalSurface.current != null) {
        LiquidRoundButton(icon, name, onClick)
    } else Box(Modifier.glassPanel(CircleShape, strong = true)) {
        IconButtonCp(icon, name, onClick, size = 40.dp, iconSize = 20.dp, tint = Cp.TextStrong)
    }
}

@Composable
fun DetailHeader(
    label: String,
    title: String,
    coverArt: String?,
    chips: List<String>,
    songs: List<Song>,
    subtitle: String? = null,
    onSubtitle: (() -> Unit)? = null,
    albumId: String? = null,
    live: com.tonihk00.clearplay.live.LiveCoverRules.Query? = null,
    whole: Boolean = true,
) = DetailHeader(label, title, coverArt, chips, androidx.compose.runtime.remember(songs) { PageSongs(songs) }, subtitle, onSubtitle, albumId = albumId, live = live, whole = whole)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DetailHeader(
    label: String,
    title: String,
    coverArt: String?,
    chips: List<String>,
    songs: PageSongs,
    subtitle: String? = null,
    onSubtitle: (() -> Unit)? = null,
    roundCover: Boolean = false,
    /** For an album page: its id, so Play becomes Pause while this album plays. */
    albumId: String? = null,
    /** A playlist's name: the queue's title in Android Auto. */
    queue: String? = null,
    /** An album page: its live cover (Settings → Live covers → Album page). */
    live: com.tonihk00.clearplay.live.LiveCoverRules.Query? = null,
    /** Instead of the buttons that play it: what a playlist offers while it is being edited, as high as those. */
    instead: (@Composable () -> Unit)? = null,
    /** False: only the cover yet, in its place. */
    whole: Boolean = true,
) {
    val actions = LocalActions.current
    Column(
        Modifier.fillMaxWidth().statusBarsPadding().padding(start = 20.dp, end = 20.dp, top = 56.dp, bottom = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        // Switched off: nothing of the live cover at all (not even watching the position).
        val liveOn = live?.takeIf { com.tonihk00.clearplay.ui.components.LocalLiveSettings.current.albumPage }
        var onScreen by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(true) }
        val scene = com.tonihk00.clearplay.ui.components.LocalLiveScene.current
        val travels = if (albumId != null) com.tonihk00.clearplay.ui.shell.travellingCover() else null
        Cover(
            coverArt,
            (travels?.modifier ?: Modifier).size(232.dp).then(
                if (liveOn != null) Modifier.onGloballyPositioned { c ->
                    val b = c.boundsInWindow()
                    onScreen = b.height >= c.size.height * 0.3f && b.width > 0f
                } else Modifier,
            ),
            travels?.shape ?: if (roundCover) CircleShape else Cp.BigCoverShape,
            sizePx = 600,
            overlay = {
                // Plays while on screen and nothing covers the page.
                if (liveOn != null) LiveCoverLayer(
                    com.tonihk00.clearplay.live.LivePlace.AlbumPage, liveOn,
                    if (onScreen && !scene.pageCovered) com.tonihk00.clearplay.live.LiveMode.Play else com.tonihk00.clearplay.live.LiveMode.Off,
                )
            },
        )
        if (!whole) return@Column
        Spacer(Modifier.height(22.dp))
        SectionLabel(label)
        Spacer(Modifier.height(6.dp))
        Text(
            title,
            style = MaterialTheme.typography.displaySmall,
            textAlign = TextAlign.Center,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        if (subtitle != null) {
            Spacer(Modifier.height(6.dp))
            Text(
                subtitle,
                style = MaterialTheme.typography.titleMedium,
                color = Cp.TextSoft,
                modifier = if (onSubtitle != null) Modifier.clickable(onClick = onSubtitle) else Modifier,
            )
        }
        if (chips.isNotEmpty()) {
            Spacer(Modifier.height(14.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                chips.forEach { MetaChip(it) }
            }
        }
        // As high as the buttons they replace, so nothing below moves.
        val high = androidx.compose.runtime.remember { androidx.compose.runtime.mutableIntStateOf(0) }
        if (instead != null) {
            Spacer(Modifier.height(20.dp))
            Box(Modifier.heightIn(min = with(androidx.compose.ui.platform.LocalDensity.current) { high.intValue.toDp() }), contentAlignment = Alignment.Center) { instead() }
        } else if (songs.size > 0) {
            Spacer(Modifier.height(20.dp))
            // Offline these take only what is downloaded; with nothing of it here they are off.
            val playable = com.tonihk00.clearplay.ui.LocalPlayable.current
            val some by androidx.compose.runtime.remember(songs, playable) { androidx.compose.runtime.derivedStateOf { playable.value.any(songs.ids) } }
            val scope = androidx.compose.runtime.rememberCoroutineScope()
            // Songs that are at hand are taken at once, the others are read first.
            fun take(shuffle: Boolean = false, then: (List<Song>) -> Unit) {
                scope.launch(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { songs.toPlay(playable.value, shuffle).let { if (it.isNotEmpty()) then(it) } }
            }
            ButtonRow(Modifier.onSizeChanged { high.intValue = it.height }) {
                if (LocalLiquidMode.current != LiquidMode.Off) {
                    // Liquid: the only tinted button on the page, in the cover's main colour.
                    val tint = rememberPlayTint(coverArt)
                    if (albumId != null) {
                        AlbumPlay(albumId, some, { take { actions.play(it) } }) { playing, enabled, onClick ->
                            TintedPill(tint, onClick,
                                Modifier.animateContentSize(tween(if (com.tonihk00.clearplay.ui.theme.LocalReduceMotion.current) 0 else Cp.ControlMs, easing = Cp.EaseOutSoft)), enabled) { ink ->
                                TintedPillLabel(if (playing) R.drawable.ic_pause_filled else R.drawable.ic_play_filled, if (playing) "Pause" else "Play", ink)
                            }
                        }
                    } else {
                        TintedPill(tint, { take { actions.play(it, queue = queue) } }, enabled = some) { ink -> TintedPillLabel(R.drawable.ic_play_filled, "Play", ink) }
                    }
                } else if (albumId != null) {
                    AlbumPlay(albumId, some, { take { actions.play(it) } }) { playing, enabled, onClick -> PlayPausePill(playing, onClick, enabled = enabled) }
                } else {
                    PrimaryPill("Play", R.drawable.ic_play_filled, { take { actions.play(it, queue = queue) } }, enabled = some)
                }
                IconButtonCp(R.drawable.ic_shuffle, "Shuffle", { take(shuffle = true) { actions.play(it, shuffle = true, queue = queue) } }, size = 46.dp, outlined = true, enabled = some)
                IconButtonCp(R.drawable.ic_list_start, "Play next", { take { actions.playNext(it) } }, size = 46.dp, outlined = true, enabled = some)
                IconButtonCp(R.drawable.ic_list_plus, "Add to queue", { take { actions.addToQueue(it) } }, size = 46.dp, outlined = true, enabled = some)
                DownloadButton(songs)
            }
        }
    }
}

/**
 * A page's buttons side by side, 10 dp apart. They keep their size: on a narrow phone they stand closer together, and
 * what doesn't fit even so (large text) goes into a second line. (A Row squeezed the last one, down to 12 dp.)
 */
@Composable
private fun ButtonRow(modifier: Modifier, buttons: @Composable () -> Unit) = Layout(buttons, modifier) { all, constraints ->
    val room = constraints.maxWidth
    val parts = all.map { it.measure(Constraints(maxWidth = room)) }
    val wide = 10.dp.roundToPx()
    val close = 4.dp.roundToPx()
    val gap = if (parts.size < 2) wide else ((room - parts.sumOf { it.width }) / (parts.size - 1)).coerceIn(close, wide)
    val lines = ArrayList<ArrayList<Placeable>>()
    var left = 0
    for (p in parts) {
        if (lines.isEmpty() || p.width > left) { lines += ArrayList<Placeable>(); left = room }
        lines.last() += p
        left -= p.width + gap
    }
    val widths = lines.map { l -> l.sumOf { it.width } + gap * (l.size - 1) }
    val heights = lines.map { l -> l.maxOf { it.height } }
    val width = widths.maxOrNull() ?: 0
    layout(width, heights.sum() + wide * (lines.size - 1).coerceAtLeast(0)) {
        var y = 0
        lines.forEachIndexed { n, line ->
            var x = (width - widths[n]) / 2
            for (p in line) { p.placeRelative(x, y + Alignment.CenterVertically.align(p.height, heights[n])); x += p.width + gap }
            y += heights[n] + wide
        }
    }
}

/**
 * Like the desktop: while a song from this album is loaded, the pill pauses and resumes it; otherwise it
 * plays the album from the start. Its own scope: a pause redraws the pill, not the page's header.
 */
@Composable
private fun AlbumPlay(albumId: String, plays: Boolean, play: () -> Unit, pill: @Composable (playing: Boolean, enabled: Boolean, onClick: () -> Unit) -> Unit) {
    val actions = LocalActions.current
    val now = com.tonihk00.clearplay.ui.LocalNowPlaying.current
    val active = now.albumId == albumId
    pill(active && now.playing, active || plays) { if (active) actions.togglePlay() else play() }
}

/**
 * How much a page shows below its header. A page that just opened has its header in the first frame and then a little
 * more in each one ([steps]), at last everything: more at once would hold a frame up, and one late frame at the start
 * makes the whole slide late on a phone whose GPU has nothing to spare. The slide is hardly under way until then. A page
 * that comes back scrolled ([atTop] false) has everything at once, or it would lose its place.
 *
 * [atTop] is asked once, as the page opens, and not observed: the page would be composed again with every row that
 * passes, and at its top with every pixel.
 *
 * [first]: what the first frame has; less than 0: not even all of the header.
 */
@Composable
internal fun belowHeader(steps: IntArray, first: Int = 0, atTop: () -> Boolean): androidx.compose.runtime.IntState {
    val shown = androidx.compose.runtime.remember {
        androidx.compose.runtime.mutableIntStateOf(if (androidx.compose.runtime.snapshots.Snapshot.withoutReadObservation(atTop)) first else Int.MAX_VALUE)
    }
    androidx.compose.runtime.LaunchedEffect(shown) {
        if (shown.intValue == Int.MAX_VALUE) return@LaunchedEffect
        for (n in steps) androidx.compose.runtime.withFrameNanos { shown.intValue = n }
        androidx.compose.runtime.withFrameNanos { shown.intValue = Int.MAX_VALUE }
    }
    return shown
}

/** Rows of songs, two in a frame, as many as a phone shows below a header; one row of albums, then the others. */
internal val ROWS = intArrayOf(2, 4, 6, 8)
/**
 * An album's page opens with its cover, which may travel; the header's text and buttons come in the next frame, before
 * anything of the page shows (it fades in, or slides in from the right), and the rows after them. All of the header was
 * one frame of 14 to 20 ms.
 */
private const val COVER_ONLY = -1
private val ALBUM_ROWS = intArrayOf(0) + ROWS
private val TILES = intArrayOf(2)

internal val androidx.compose.foundation.lazy.LazyListState.atTop get() = firstVisibleItemIndex == 0 && firstVisibleItemScrollOffset == 0

/** Songs in a quiet glass card, like the desktop track table. The first [shown] of them. */
private fun LazyListScope.songCard(songs: List<Song>, shown: Int, playingId: String?, actions: UiActions) {
    items(minOf(songs.size, shown), key = { i -> "${songs[i].id}-$i" }) { i -> songs[i].let { raw -> CardRow(i, songs.size, raw, playingId, actions, number = raw.track ?: (i + 1)) { actions.play(songs, i) } } }
}

/** The same for a list that may be very long ([SongRows]). */
internal fun LazyListScope.songCard(rows: SongRows, shown: Int, playingId: String?, actions: UiActions, onPlay: (Int) -> Unit) {
    items(minOf(rows.size, shown), key = rows::key) { i -> CardRow(i, rows.size, rows[i], playingId, actions, number = null) { onPlay(i) } }
}

@Composable
internal fun CardRow(i: Int, size: Int, raw: Song?, playingId: String?, actions: UiActions, number: Int?, onPlay: () -> Unit) {
    val first = i == 0
    val last = i == size - 1
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(
        topStart = if (first) Cp.Radius else 0.dp, topEnd = if (first) Cp.Radius else 0.dp,
        bottomStart = if (last) Cp.Radius else 0.dp, bottomEnd = if (last) Cp.Radius else 0.dp,
    )
    Box(Modifier.padding(horizontal = 12.dp).background(if (LocalLiquidMode.current == LiquidMode.Off) Cp.GlassFill else LiquidTokens.card, shape).padding(horizontal = 6.dp).padding(top = if (first) 6.dp else 0.dp, bottom = if (last) 6.dp else 0.dp)) {
        // Being read (some milliseconds, far down a long list): its place, empty.
        if (raw == null) return@Box com.tonihk00.clearplay.ui.components.EmptySongRow()
        val song = raw.edited()
        SongRow(song, onPlay, { actions.songMenu(song) }, playing = raw.id == playingId, showCover = number == null, trackNumber = number)
    }
}

/** What a page shows of an album, an artist, a playlist and a genre. Read before the page opens (AppActions) and again by the page. */
suspend fun MusicLibrary.playlistPage(id: String): ListPage {
    val lib = this as? AppLibrary
    val stored = lib?.playlistIds(id)
    val p = stored?.first ?: playlist(id)
    val ids = stored?.second ?: p.entry.map { it.id }
    return ListPage(
        p.name, p.coverArt, p.owner, if (stored != null) ids.size else p.songCount, p.duration, if (stored != null) lib.rowsOf(ids) else SongList.of(p.entry),
        PlaylistEdits.Seen(p.changed, ids, maxOf(p.songCount, ids.size)), mine = lib != null && p.editableBy(lib.client.server.user),
    )
}

/** Every song of [genre] from the phone; asked from the server only 300, as before. */
suspend fun MusicLibrary.genrePage(genre: String): ListPage {
    val rows = (this as? AppLibrary)?.songIdsOfGenre(genre)?.let { rowsOf(it) } ?: SongList.of(songsByGenre(genre, 300))
    return ListPage(genre, rows.first.firstOrNull()?.coverArt, null, rows.size, 0, rows)
}

private suspend fun AppLibrary.rowsOf(ids: List<String>): SongList {
    val version = stamp("song")
    val first = songsWithIds(ids.take(SongRows.BLOCK))
    return SongList(ids.size, ids, first.takeIf { it.size == minOf(ids.size, SongRows.BLOCK) }.orEmpty(), version)
}

data class ListPage(
    val name: String, val coverArt: String?, val owner: String?, val songCount: Int, val duration: Int, val songs: SongList,
    /** A playlist as the server had it when this was read, and whether it can be edited here. */
    val seen: PlaylistEdits.Seen? = null, val mine: Boolean = false,
)

data class ArtistPage(val artist: Artist, val songIds: List<String>, val songs: List<Song>?)

suspend fun MusicLibrary.artistPage(id: String): ArtistPage {
    val artist = artist(id)
    val ids = (this as? AppLibrary)?.takeUnless { AppLibrary.isPhones(id) }?.songIdsOfAlbums(artist.album)
    if (ids != null) return ArtistPage(artist, ids, null)
    // Songs of every album, for Play / Shuffle; albums load in parallel.
    val songs = coroutineScope {
        artist.album.map { al -> async { runCatching { album(al.id).song }.getOrDefault(emptyList()) } }.awaitAll()
    }.flatten()
    return ArtistPage(artist, songs.map { it.id }, songs)
}

/** The page buttons' songs of a list that isn't in memory: read from the library when a button is tapped. */
@Composable
internal fun pageSongs(ids: List<String>, songs: List<Song>?, max: Int = Int.MAX_VALUE): PageSongs {
    val library = com.tonihk00.clearplay.ui.LocalLibrary.current
    return androidx.compose.runtime.remember(ids, songs, library) { PageSongs(ids, songs, max) { (library as? AppLibrary)?.songsWithIds(it).orEmpty() } }
}

@Composable
fun AlbumScreen(id: String, bottomPadding: Dp, playingId: String?, onBack: () -> Unit) {
    val state by rememberLoad("album:$id", *Shows.album) { album(id) }
    PullDownToGoBack(onBack, com.tonihk00.clearplay.ui.shell.rememberPullHome()) {
        LiquidPageSurface({
            LoadBox(state, Modifier.statusBarsPadding().padding(top = 80.dp), waiting = { com.tonihk00.clearplay.ui.components.WaitingPage { com.tonihk00.clearplay.ui.components.WaitingRows(PaddingValues(horizontal = 18.dp, vertical = 6.dp), cover = null) } }) { a -> AlbumContent(a, bottomPadding, playingId) }
        }) {
            BackButton(onBack)
            (state as? com.tonihk00.clearplay.ui.Load.Done)?.value?.let { a ->
                val actions = LocalActions.current
                PageButtons {
                    if (com.tonihk00.clearplay.ui.LocalLibrary.current?.hasServer == true && !AppLibrary.isPhones(a.id) && a.song.isNotEmpty()) {
                        PageButton(R.drawable.ic_list_music, "Add to playlist") { actions.addToPlaylist(a.song) }
                    }
                    RadioButton(com.tonihk00.clearplay.player.Radio.Seed.OfAlbum(a.id, a.name))
                }
            }
        }
    }
}

@Composable
fun AlbumContent(a: Album, bottomPadding: Dp, playingId: String?) {
    val actions = LocalActions.current
    val list = androidx.compose.foundation.lazy.rememberLazyListState()
    val shown = belowHeader(ALBUM_ROWS, COVER_ONLY) { list.atTop }
    LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(bottom = bottomPadding + 16.dp)) {
        item {
            DetailHeader(
                "Album", a.name, a.coverArt,
                listOfNotNull(a.year?.toString(), a.genre, com.tonihk00.clearplay.ui.components.countOf(a.songCount, "song"), formatLongDuration(a.duration)),
                a.song, a.artist, a.artistId?.let { { actions.openArtist(it) } },
                albumId = a.id,
                live = androidx.compose.runtime.remember(a) { com.tonihk00.clearplay.live.LiveCoverRules.forAlbum(a) },
                whole = shown.intValue != COVER_ONLY,
            )
        }
        songCard(a.song, shown.intValue.coerceAtLeast(0), playingId, actions)
    }
}

@Composable
fun GenreScreen(name: String, bottomPadding: Dp, playingId: String?, onBack: () -> Unit) {
    val state by rememberLoad("genre:$name", *Shows.genre) { genrePage(name) }
    ListScreen("genre:$name", state, bottomPadding, onBack, "Genre", { listOf(com.tonihk00.clearplay.ui.components.countOf(it.songCount, "song")) }, playingId, max = SongRows.QUEUE)
}

/** A page with a cover and a list of songs that may be very long. (A playlist's own: PlaylistScreen.kt.) */
@Composable
private fun ListScreen(key: String, state: com.tonihk00.clearplay.ui.Load<ListPage>, bottomPadding: Dp, onBack: () -> Unit, label: String, chips: (ListPage) -> List<String>, playingId: String?, max: Int = Int.MAX_VALUE) {
    val actions = LocalActions.current
    val playable = com.tonihk00.clearplay.ui.LocalPlayable.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    PullDownToGoBack(onBack) {
        LiquidPageSurface({
            LoadBox(state, Modifier.statusBarsPadding().padding(top = 80.dp), waiting = { com.tonihk00.clearplay.ui.components.WaitingPage { com.tonihk00.clearplay.ui.components.WaitingRows(PaddingValues(horizontal = 18.dp, vertical = 6.dp)) } }) { p: ListPage ->
                val rows = rememberRows(key, p.songs)
                val songs = pageSongs(p.songs.ids.orEmpty(), p.songs.first.takeIf { p.songs.complete }, max)
                val list = androidx.compose.foundation.lazy.rememberLazyListState()
                val shown = belowHeader(ROWS) { list.atTop }
                ReadRows(rows, list)
                LazyColumn(Modifier.fillMaxSize(), state = list, contentPadding = PaddingValues(bottom = bottomPadding + 16.dp)) {
                    item { DetailHeader(label, p.name, p.coverArt, chips(p), songs, p.owner) }
                    songCard(rows, shown.intValue, playingId, actions) { i ->
                        scope.launch(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { songs.from(i, playable.value).let { (those, at) -> actions.play(those, at) } }
                    }
                }
            }
        }) {
            BackButton(onBack)
        }
    }
}

@Composable
fun ArtistScreen(id: String, bottomPadding: Dp, onBack: () -> Unit) {
    val actions = LocalActions.current
    val state by rememberLoad("artist:$id", *Shows.artist) { artistPage(id) }
    PullDownToGoBack(onBack) {
        LiquidPageSurface({
            LoadBox(state, Modifier.statusBarsPadding().padding(top = 80.dp), waiting = { com.tonihk00.clearplay.ui.components.WaitingPage(round = true) { com.tonihk00.clearplay.ui.components.WaitingTiles(PaddingValues(horizontal = 12.dp)) } }) { page: ArtistPage ->
                val a = page.artist
                val songs = pageSongs(page.songIds, page.songs)
                val albums = androidx.compose.runtime.remember(a) { a.album.sortedByDescending { it.year ?: 0 } }
                val grid = androidx.compose.foundation.lazy.grid.rememberLazyGridState()
                val back = com.tonihk00.clearplay.ui.shell.rememberTilesBack(grid)
                val shown = belowHeader(TILES) { back == null && grid.firstVisibleItemIndex == 0 && grid.firstVisibleItemScrollOffset == 0 }
                LazyVerticalGrid(
                    GridCells.Adaptive(150.dp),
                    Modifier.fillMaxSize(),
                    state = grid,
                    contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = bottomPadding + 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        DetailHeader(
                            "Artist", a.name, a.coverArt,
                            listOf(com.tonihk00.clearplay.ui.components.countOf(a.albumCount, "album"), com.tonihk00.clearplay.ui.components.countOf(songs.size, "song")),
                            songs, roundCover = true,
                        )
                    }
                    item(span = { GridItemSpan(maxLineSpan) }) { SectionLabel("Albums", Modifier.padding(start = 8.dp, top = 8.dp)) }
                    items(minOf(albums.size, shown.intValue), key = { albums[it].id }) { i ->
                        val al = albums[i]
                        val place = back?.placeOf(al.id)
                        if (place != null) com.tonihk00.clearplay.ui.shell.EmptyTile(place) else AlbumCard(al, openFromTile(al))
                    }
                }
            }
        }) {
            BackButton(onBack)
            (state as? com.tonihk00.clearplay.ui.Load.Done)?.value?.artist?.let { a -> StartRadioButton(com.tonihk00.clearplay.player.Radio.Seed.OfArtist(a.id, a.name)) }
        }
    }
}

/** Albums from one decade (opened from Statistics → Decades). */
@Composable
fun DecadeScreen(start: Int, bottomPadding: Dp, onBack: () -> Unit) {
    val state by rememberLoad("decade:$start", *Shows.decade) { albumsByYear(start, start + 9) }
    AlbumsPage(state, "Decade", "${start}s", { com.tonihk00.clearplay.ui.components.countOf(it.size, "album") }, bottomPadding, onBack)
}

/** [ids]: chosen when the page was opened (Library → Sort albums → Rediscover). They stay while it is open, also when one is played. */
@Composable
fun RediscoverScreen(ids: List<String>, bottomPadding: Dp, onBack: () -> Unit) {
    val state by rememberLoad(rediscoverName(ids), *Shows.albums) { (this as? com.tonihk00.clearplay.data.library.AppLibrary)?.albumsWith(ids).orEmpty() }
    AlbumsPage(state, "Albums", "Rediscover", { REDISCOVER_LINE }, bottomPadding, onBack)
}

internal const val REDISCOVER_LINE = "Albums you haven’t played in a while"
internal fun rediscoverName(ids: List<String>) = "rediscover:${ids.joinToString(",")}"

/** A page that is a grid of albums under its title. */
@Composable
private fun AlbumsPage(state: com.tonihk00.clearplay.ui.Load<List<Album>>, label: String, title: String, line: (List<Album>) -> String, bottomPadding: Dp, onBack: () -> Unit) {
    PullDownToGoBack(onBack) {
        LiquidPageSurface({
            LoadBox(state, Modifier.statusBarsPadding().padding(top = 80.dp)) { albums: List<Album> ->
                val grid = androidx.compose.foundation.lazy.grid.rememberLazyGridState()
                val back = com.tonihk00.clearplay.ui.shell.rememberTilesBack(grid)
                LazyVerticalGrid(
                    GridCells.Adaptive(150.dp),
                    Modifier.fillMaxSize(),
                    state = grid,
                    contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = bottomPadding + 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        Column(Modifier.fillMaxWidth().statusBarsPadding().padding(start = 8.dp, top = 64.dp, bottom = 8.dp)) {
                            SectionLabel(label)
                            Text(title, style = MaterialTheme.typography.displaySmall, modifier = Modifier.padding(top = 4.dp))
                            Text(line(albums), style = MaterialTheme.typography.titleMedium, color = Cp.TextSoft, modifier = Modifier.padding(top = 4.dp))
                        }
                    }
                    items(albums, key = { it.id }) {
                        val place = back?.placeOf(it.id)
                        if (place != null) com.tonihk00.clearplay.ui.shell.EmptyTile(place) else SelectableAlbum(it, null)
                    }
                }
            }
        }) {
            BackButton(onBack)
        }
    }
}

/** How much of a list is downloaded: finished songs, whether some are on their way, and [part] of it all (0 to 1). */
private data class DownloadedPart(val done: Int, val active: Boolean, val part: Float) {
    companion object {
        fun of(ids: List<String>, states: Map<String, com.tonihk00.clearplay.data.DownloadState>): DownloadedPart {
            if (states.isEmpty() || ids.isEmpty()) return DownloadedPart(0, false, 0f)
            var done = 0; var active = false; var percent = 0.0
            for (id in ids) {
                val d = states[id] ?: continue
                if (d.done) done++ else if (d.active) active = true
                percent += if (d.done) 100f else d.percent
            }
            return DownloadedPart(done, active, (percent / ids.size / 100).toFloat())
        }
    }
}

/** Download all / progress / downloaded (tap to remove) for a page's songs. */
@Composable
fun DownloadButton(songs: PageSongs) {
    val actions = LocalActions.current
    val states = com.tonihk00.clearplay.ui.LocalDownloadStates.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    // Drawn again when these songs' downloads move on, not at every step of any download.
    val mine by androidx.compose.runtime.remember(states, songs) { androidx.compose.runtime.derivedStateOf { DownloadedPart.of(songs.ids, states.value) } }
    val allDone = mine.done == songs.size && songs.size > 0
    val library = com.tonihk00.clearplay.ui.LocalLibrary.current
    // Phone music: nothing to download (still show the check if it's all here). Without the server the
    // button stays in its place, off.
    if (!(library?.hasServer != false && songs.anyOfServer) && !allDone) return
    val online = com.tonihk00.clearplay.ui.LocalOnline.current
    fun all(then: (List<Song>) -> Unit) { scope.launch(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) { then(songs.all()) } }
    when {
        mine.active -> Box(Modifier.size(46.dp).glassPanel(CircleShape), contentAlignment = Alignment.Center) {
            androidx.compose.material3.CircularProgressIndicator(
                progress = { mine.part },
                modifier = Modifier.size(22.dp),
                color = Cp.TextStrong,
                trackColor = Cp.Muted,
                strokeWidth = 2.dp,
            )
        }
        allDone -> IconButtonCp(R.drawable.ic_circle_check, "Remove download", { all(actions::removeDownload) }, size = 46.dp, outlined = true, tint = Cp.TextStrong)
        else -> IconButtonCp(R.drawable.ic_download, "Download", { all(actions::download) }, size = 46.dp, outlined = true, enabled = online)
    }
}

/**
 * Pull the page down from its top to go back, like the full player: the page follows the
 * finger and goes back when let go far enough. [home]: an album page whose cover travels to its tile then.
 * Not [enabled]: the page is being edited.
 */
@Composable
internal fun PullDownToGoBack(onBack: () -> Unit, home: com.tonihk00.clearplay.ui.shell.PullHome? = null, enabled: Boolean = true, content: @Composable androidx.compose.foundation.layout.BoxScope.() -> Unit) {
    val pull = com.tonihk00.clearplay.ui.player.rememberPullToDismiss { if (home?.leave() != true) onBack() }
    if (home != null) {
        home.offset = { pull.offset }
        home.goBack = onBack
        androidx.compose.runtime.LaunchedEffect(home, pull) { androidx.compose.runtime.snapshotFlow { pull.offset }.collect { home.moved(it) } }
    }
    val travel = com.tonihk00.clearplay.ui.shell.LocalCoverTravel.current
    androidx.compose.runtime.DisposableEffect(travel, pull) {
        val down = { pull.offset }
        travel?.pulls?.add(down)
        onDispose { travel?.pulls?.remove(down) }
    }
    Box(
        Modifier.fillMaxSize()
            .graphicsLayer {
                // Follows the finger down; corners round softly. No shrinking or fading.
                val down = home?.left ?: pull.offset
                translationY = down
                val f = (down / size.height).coerceIn(0f, 1f)
                shape = androidx.compose.foundation.shape.RoundedCornerShape((f * 160).coerceAtMost(28f).dp)
                clip = down > 0f
            }
            .then(if (enabled) Modifier.nestedScroll(pull.connection) else Modifier),
        content = content,
    )
}
