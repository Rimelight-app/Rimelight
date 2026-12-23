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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.LoadBox
import com.tonihk00.clearplay.ui.LocalActions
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
fun StartRadioButton(seed: com.tonihk00.clearplay.player.Radio.Seed) {
    if (!com.tonihk00.clearplay.ui.radioAvailable()) return
    val actions = LocalActions.current
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopEnd) {
        Box(Modifier.statusBarsPadding().padding(12.dp)) {
            if (LocalLiquidMode.current != LiquidMode.Off && LocalSurface.current != null) {
                LiquidRoundButton(R.drawable.ic_radio, "Start radio", { actions.startRadio(seed) })
            } else Box(Modifier.glassPanel(CircleShape, strong = true)) {
                IconButtonCp(R.drawable.ic_radio, "Start radio", { actions.startRadio(seed) }, size = 40.dp, iconSize = 20.dp, tint = Cp.TextStrong)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DetailHeader(
    label: String,
    title: String,
    coverArt: String?,
    chips: List<String>,
    songs: List<Song>,
    subtitle: String? = null,
    onSubtitle: (() -> Unit)? = null,
    roundCover: Boolean = false,
    /** For an album page: its id, so Play becomes Pause while this album plays. */
    albumId: String? = null,
    /** A playlist's name: the queue's title in Android Auto. */
    queue: String? = null,
    /** An album page: its live cover (Settings → Live covers → Album page). */
    live: com.tonihk00.clearplay.live.LiveCoverRules.Query? = null,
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
        Cover(
            coverArt,
            Modifier.size(232.dp).then(
                if (liveOn != null) Modifier.onGloballyPositioned { c ->
                    val b = c.boundsInWindow()
                    onScreen = b.height >= c.size.height * 0.3f && b.width > 0f
                } else Modifier,
            ),
            if (roundCover) CircleShape else Cp.BigCoverShape,
            sizePx = 600,
            overlay = {
                // Plays while on screen and nothing covers the page.
                if (liveOn != null) LiveCoverLayer(
                    com.tonihk00.clearplay.live.LivePlace.AlbumPage, liveOn,
                    if (onScreen && !scene.pageCovered) com.tonihk00.clearplay.live.LiveMode.Play else com.tonihk00.clearplay.live.LiveMode.Off,
                )
            },
        )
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
        if (songs.isNotEmpty()) {
            Spacer(Modifier.height(20.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                if (LocalLiquidMode.current != LiquidMode.Off) {
                    // Liquid: the only tinted button on the page, in the cover's main colour.
                    val tint = rememberPlayTint(coverArt)
                    if (albumId != null) {
                        AlbumPlay(albumId, songs) { playing, onClick ->
                            TintedPill(tint, onClick,
                                Modifier.animateContentSize(tween(if (com.tonihk00.clearplay.ui.theme.LocalReduceMotion.current) 0 else Cp.ControlMs, easing = Cp.EaseOutSoft))) { ink ->
                                TintedPillLabel(if (playing) R.drawable.ic_pause_filled else R.drawable.ic_play_filled, if (playing) "Pause" else "Play", ink)
                            }
                        }
                    } else {
                        TintedPill(tint, { actions.play(songs, queue = queue) }) { ink -> TintedPillLabel(R.drawable.ic_play_filled, "Play", ink) }
                    }
                } else if (albumId != null) {
                    AlbumPlay(albumId, songs) { playing, onClick -> PlayPausePill(playing, onClick) }
                } else {
                    PrimaryPill("Play", R.drawable.ic_play_filled, { actions.play(songs, queue = queue) })
                }
                IconButtonCp(R.drawable.ic_shuffle, "Shuffle", { actions.play(songs, shuffle = true, queue = queue) }, size = 46.dp, outlined = true)
                IconButtonCp(R.drawable.ic_list_start, "Play next", { actions.playNext(songs) }, size = 46.dp, outlined = true)
                IconButtonCp(R.drawable.ic_list_plus, "Add to queue", { actions.addToQueue(songs) }, size = 46.dp, outlined = true)
                DownloadButton(songs)
            }
        }
    }
}

/**
 * Like the desktop: while a song from this album is loaded, the pill pauses and resumes it; otherwise it
 * plays the album from the start. Its own scope: a pause redraws the pill, not the page's header.
 */
@Composable
private fun AlbumPlay(albumId: String, songs: List<Song>, pill: @Composable (playing: Boolean, onClick: () -> Unit) -> Unit) {
    val actions = LocalActions.current
    val now = com.tonihk00.clearplay.ui.LocalNowPlaying.current
    val active = now.albumId == albumId
    pill(active && now.playing) { if (active) actions.togglePlay() else actions.play(songs) }
}

/** Songs in a quiet glass card, like the desktop track table. */
private fun LazyListScope.songCard(songs: List<Song>, playingId: String?, actions: UiActions, numbered: Boolean, queue: String? = null) {
    itemsIndexed(songs, key = { i, s -> "${s.id}-$i" }) { i, raw ->
        val first = i == 0
        val last = i == songs.lastIndex
        val shape = androidx.compose.foundation.shape.RoundedCornerShape(
            topStart = if (first) Cp.Radius else 0.dp, topEnd = if (first) Cp.Radius else 0.dp,
            bottomStart = if (last) Cp.Radius else 0.dp, bottomEnd = if (last) Cp.Radius else 0.dp,
        )
        Box(Modifier.padding(horizontal = 12.dp).background(if (LocalLiquidMode.current == LiquidMode.Off) Cp.GlassFill else LiquidTokens.card, shape).padding(horizontal = 6.dp).padding(top = if (first) 6.dp else 0.dp, bottom = if (last) 6.dp else 0.dp)) {
            val song = raw.edited()
            SongRow(
                song,
                { actions.play(songs, i, queue = queue) },
                { actions.songMenu(song) },
                playing = raw.id == playingId,
                showCover = !numbered,
                trackNumber = if (numbered) song.track ?: (i + 1) else null,
            )
        }
    }
}

@Composable
fun AlbumScreen(id: String, bottomPadding: Dp, playingId: String?, onBack: () -> Unit) {
    val state by rememberLoad(id) { album(id) }
    PullDownToGoBack(onBack) {
        LiquidPageSurface({
            LoadBox(state, Modifier.statusBarsPadding().padding(top = 80.dp), waiting = { com.tonihk00.clearplay.ui.components.WaitingPage { com.tonihk00.clearplay.ui.components.WaitingRows(PaddingValues(horizontal = 18.dp, vertical = 6.dp), cover = null) } }) { a -> AlbumContent(a, bottomPadding, playingId) }
        }) {
            BackButton(onBack)
            (state as? com.tonihk00.clearplay.ui.Load.Done)?.value?.let { a -> StartRadioButton(com.tonihk00.clearplay.player.Radio.Seed.OfAlbum(a.id, a.name)) }
        }
    }
}

@Composable
fun AlbumContent(a: Album, bottomPadding: Dp, playingId: String?) {
    val actions = LocalActions.current
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = bottomPadding + 16.dp)) {
        item {
            DetailHeader(
                "Album", a.name, a.coverArt,
                listOfNotNull(a.year?.toString(), a.genre, com.tonihk00.clearplay.ui.components.countOf(a.songCount, "song"), formatLongDuration(a.duration)),
                a.song, a.artist, a.artistId?.let { { actions.openArtist(it) } },
                albumId = a.id,
                live = androidx.compose.runtime.remember(a) { com.tonihk00.clearplay.live.LiveCoverRules.forAlbum(a) },
            )
        }
        songCard(a.song, playingId, actions, numbered = true)
    }
}

@Composable
fun PlaylistScreen(id: String, bottomPadding: Dp, playingId: String?, onBack: () -> Unit) {
    val actions = LocalActions.current
    val state by rememberLoad(id) { playlist(id) }
    PullDownToGoBack(onBack) {
        LiquidPageSurface({
            LoadBox(state, Modifier.statusBarsPadding().padding(top = 80.dp), waiting = { com.tonihk00.clearplay.ui.components.WaitingPage { com.tonihk00.clearplay.ui.components.WaitingRows(PaddingValues(horizontal = 18.dp, vertical = 6.dp)) } }) { p: Playlist ->
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = bottomPadding + 16.dp)) {
                    item {
                        DetailHeader("Playlist", p.name, p.coverArt, listOf(com.tonihk00.clearplay.ui.components.countOf(p.songCount, "song"), formatLongDuration(p.duration)), p.entry, p.owner, queue = p.name)
                    }
                    songCard(p.entry, playingId, actions, numbered = false, queue = p.name)
                }
            }
        }) {
            BackButton(onBack)
        }
    }
}

@Composable
fun GenreScreen(name: String, bottomPadding: Dp, playingId: String?, onBack: () -> Unit) {
    val actions = LocalActions.current
    val state by rememberLoad(name) { songsByGenre(name, 300) }
    PullDownToGoBack(onBack) {
        LiquidPageSurface({
            LoadBox(state, Modifier.statusBarsPadding().padding(top = 80.dp), waiting = { com.tonihk00.clearplay.ui.components.WaitingPage { com.tonihk00.clearplay.ui.components.WaitingRows(PaddingValues(horizontal = 18.dp, vertical = 6.dp)) } }) { songs: List<Song> ->
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = bottomPadding + 16.dp)) {
                    item { DetailHeader("Genre", name, songs.firstOrNull()?.coverArt, listOf(com.tonihk00.clearplay.ui.components.countOf(songs.size, "song")), songs) }
                    songCard(songs, playingId, actions, numbered = false)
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
    val state by rememberLoad(id) {
        val artist = artist(id)
        // Songs of every album, for Play / Shuffle; albums load in parallel.
        val songs = coroutineScope {
            artist.album.map { al -> async { runCatching { album(al.id).song }.getOrDefault(emptyList()) } }.awaitAll()
        }.flatten()
        artist to songs
    }
    PullDownToGoBack(onBack) {
        LiquidPageSurface({
            LoadBox(state, Modifier.statusBarsPadding().padding(top = 80.dp), waiting = { com.tonihk00.clearplay.ui.components.WaitingPage(round = true) { com.tonihk00.clearplay.ui.components.WaitingTiles(PaddingValues(horizontal = 12.dp)) } }) { (a: Artist, songs: List<Song>) ->
                LazyVerticalGrid(
                    GridCells.Adaptive(150.dp),
                    Modifier.fillMaxSize(),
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
                    items(a.album.sortedByDescending { it.year ?: 0 }, key = { it.id }) { AlbumCard(it, { actions.openAlbum(it.id) }) }
                }
            }
        }) {
            BackButton(onBack)
            (state as? com.tonihk00.clearplay.ui.Load.Done)?.value?.first?.let { a -> StartRadioButton(com.tonihk00.clearplay.player.Radio.Seed.OfArtist(a.id, a.name)) }
        }
    }
}

/** Albums from one decade (opened from Statistics → Decades). */
@Composable
fun DecadeScreen(start: Int, bottomPadding: Dp, onBack: () -> Unit) {
    val state by rememberLoad(start) { albumsByYear(start, start + 9) }
    PullDownToGoBack(onBack) {
        LiquidPageSurface({
            LoadBox(state, Modifier.statusBarsPadding().padding(top = 80.dp)) { albums: List<Album> ->
                LazyVerticalGrid(
                    GridCells.Adaptive(150.dp),
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 12.dp, end = 12.dp, bottom = bottomPadding + 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        Column(Modifier.fillMaxWidth().statusBarsPadding().padding(start = 8.dp, top = 64.dp, bottom = 8.dp)) {
                            SectionLabel("Decade")
                            Text("${start}s", style = MaterialTheme.typography.displaySmall, modifier = Modifier.padding(top = 4.dp))
                            Text(
                                "${albums.size} album${if (albums.size == 1) "" else "s"}",
                                style = MaterialTheme.typography.titleMedium, color = Cp.TextSoft, modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                    items(albums, key = { it.id }) { SelectableAlbum(it, null) }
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
        fun of(songs: List<Song>, states: Map<String, com.tonihk00.clearplay.data.DownloadState>): DownloadedPart {
            if (states.isEmpty() || songs.isEmpty()) return DownloadedPart(0, false, 0f)
            var done = 0; var active = false; var percent = 0.0
            for (s in songs) {
                val d = states[s.id] ?: continue
                if (d.done) done++ else if (d.active) active = true
                percent += if (d.done) 100f else d.percent
            }
            return DownloadedPart(done, active, (percent / songs.size / 100).toFloat())
        }
    }
}

/** Download all / progress / downloaded (tap to remove) for a list of songs. */
@Composable
fun DownloadButton(songs: List<Song>) {
    val actions = LocalActions.current
    val states = com.tonihk00.clearplay.ui.LocalDownloadStates.current
    // Drawn again when these songs' downloads move on, not at every step of any download.
    val mine by androidx.compose.runtime.remember(states, songs) { androidx.compose.runtime.derivedStateOf { DownloadedPart.of(songs, states.value) } }
    val allDone = mine.done == songs.size && songs.isNotEmpty()
    val active = mine.active
    // Offline or phone music: nothing to download (still show the check if it's all here).
    val canDownload = com.tonihk00.clearplay.ui.LocalLibrary.current?.serverAnswers != false && songs.any { !it.isLocal }
    if (!canDownload && !allDone) return
    when {
        active -> Box(Modifier.size(46.dp).glassPanel(CircleShape), contentAlignment = Alignment.Center) {
            androidx.compose.material3.CircularProgressIndicator(
                progress = { mine.part },
                modifier = Modifier.size(22.dp),
                color = Cp.TextStrong,
                trackColor = Cp.Muted,
                strokeWidth = 2.dp,
            )
        }
        allDone -> IconButtonCp(R.drawable.ic_circle_check, "Remove download", { actions.removeDownload(songs) }, size = 46.dp, outlined = true, tint = Cp.TextStrong)
        else -> IconButtonCp(R.drawable.ic_download, "Download", { actions.download(songs) }, size = 46.dp, outlined = true)
    }
}

/**
 * Pull the page down from its top to go back, like the full player: the page follows the
 * finger and goes back when let go far enough.
 */
@Composable
fun PullDownToGoBack(onBack: () -> Unit, content: @Composable androidx.compose.foundation.layout.BoxScope.() -> Unit) {
    val pull = com.tonihk00.clearplay.ui.player.rememberPullToDismiss(onBack)
    Box(
        Modifier.fillMaxSize()
            .graphicsLayer {
                // Follows the finger down; corners round softly. No shrinking or fading.
                translationY = pull.offset
                val f = (pull.offset / size.height).coerceIn(0f, 1f)
                shape = androidx.compose.foundation.shape.RoundedCornerShape((f * 160).coerceAtMost(28f).dp)
                clip = pull.offset > 0f
            }
            .nestedScroll(pull.connection),
        content = content,
    )
}
