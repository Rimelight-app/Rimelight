package com.tonihk00.clearplay.ui.stats

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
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
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.lifecycle.repeatOnLifecycle
import kotlin.math.roundToInt
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import kotlinx.coroutines.launch
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.library.AppLibrary
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.conflate
import com.tonihk00.clearplay.ui.EmptyState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.LocalLibrary
import com.tonihk00.clearplay.ui.LocalOnline
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.MetaChip
import com.tonihk00.clearplay.ui.components.NOT_DOWNLOADED
import com.tonihk00.clearplay.ui.components.greyUnless
import com.tonihk00.clearplay.ui.components.saysUnless
import com.tonihk00.clearplay.ui.components.SectionLabel
import com.tonihk00.clearplay.ui.components.glassPanel
import com.tonihk00.clearplay.data.stats.LibraryStats
import com.tonihk00.clearplay.data.stats.Ranked
import com.tonihk00.clearplay.data.stats.computeStats
import com.tonihk00.clearplay.data.stats.withPhonePlays
import com.tonihk00.clearplay.data.stats.fmtBytes
import com.tonihk00.clearplay.data.stats.fmtHours
import com.tonihk00.clearplay.data.stats.fmtInt
import androidx.compose.runtime.collectAsState
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion

@Composable
fun StatsScreen(bottomPadding: Dp, preset: LibraryStats? = null, presetSyncedAt: Long? = null) {
    val client = LocalClient.current
    val online = LocalOnline.current
    val actions = LocalActions.current
    val view = when {
        preset != null -> StatsView(preset, syncedAt = presetSyncedAt, subtitle = if (presetSyncedAt != null) OFFLINE_SUBTITLE else SERVER_SUBTITLE)
        client != null -> serverStats(client, online)
        else -> localStats()
    }

    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = bottomPadding + 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item { StatsHeader(view.subtitle, view.refresh) }
        val s = view.stats
        when {
            s == null && view.empty != null -> item { EmptyState(view.empty.first, view.empty.second, view.empty.third) }
            s == null -> item {
                Text(
                    if (view.loaded > 0) "Reading your library… ${fmtInt(view.loaded)} songs" else "Reading your library…",
                    style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, modifier = Modifier.padding(4.dp),
                )
            }
            else -> {
                item {
                    Column {
                        Tiles(s)
                        view.syncedAt?.let { LastSynced(it, view.updating) }
                    }
                }
                if (s.plays == 0) item { EmptyState(R.drawable.ic_chart_line, "No plays yet", "Statistics fill in as you listen.") }
                if (s.topArtists.isNotEmpty()) item { Section("Top artists") { BarList(s.topArtists) { r -> r.id?.let(actions::openArtist) } } }
                if (s.topAlbums.isNotEmpty()) item { TopAlbums(s.topAlbums) }
                if (s.topSongs.isNotEmpty()) item { Section("Top songs") { TopSongs(s.topSongs) } }
                if (s.topGenres.isNotEmpty()) item { Section("Top genres") { BarList(s.topGenres) { r -> actions.openGenre(r.key) } } }
                if (s.decades.isNotEmpty()) item { Section("Decades") { BarList(s.decades) { r -> r.key.removeSuffix("s").toIntOrNull()?.let(actions::openDecade) } } }
                item { Section("Formats") { Formats(s) } }
            }
        }
    }
}

private const val SERVER_SUBTITLE = "Your listening, from Navidrome's play counts"
private const val LOCAL_SUBTITLE = "Your listening, counted on this phone"
private const val OFFLINE_SUBTITLE = "Saved from Navidrome · you're offline"

/** The refresh button's state: [running] turns the icon; disabled offline. */
data class StatsRefresh(val enabled: Boolean, val running: Boolean, val onClick: () -> Unit)

/**
 * "Statistics" with the subtitle, and the refresh button on the title row, pushed to the right
 * (same place and style as Shuffle library on Library). The icon turns while a refresh runs
 * (not with Reduce motion).
 */
@Composable
fun StatsHeader(subtitle: String, refresh: StatsRefresh?) {
    Row(Modifier.fillMaxWidth().statusBarsPadding().padding(start = 4.dp, top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("Statistics", style = MaterialTheme.typography.headlineMedium)
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint, modifier = Modifier.padding(top = 2.dp))
        }
        if (refresh != null) {
            val reduce = LocalReduceMotion.current
            val turn = remember { Animatable(0f) }
            LaunchedEffect(refresh.running, reduce) {
                if (refresh.running && !reduce) {
                    while (true) {
                        turn.animateTo(turn.value + 360f, tween(900, easing = androidx.compose.animation.core.LinearEasing))
                    }
                } else if (turn.value % 360f != 0f) {
                    turn.animateTo((turn.value / 360f).toInt() * 360f + 360f, tween(if (reduce) 0 else 300, easing = Cp.EaseOutSoft))
                }
            }
            com.tonihk00.clearplay.ui.components.IconButtonCp(
                R.drawable.ic_refresh_cw, "Refresh statistics", refresh.onClick,
                modifier = Modifier.padding(start = 8.dp).graphicsLayer { rotationZ = turn.value },
                outlined = true,
                enabled = refresh.enabled && !refresh.running,
            )
        }
    }
}

/** What the page shows: the numbers, or a progress count / empty state; [syncedAt] adds "Last synced". */
private data class StatsView(
    val stats: LibraryStats?,
    val subtitle: String,
    val syncedAt: Long? = null,
    val updating: Boolean = false,
    val loaded: Int = 0,
    val empty: Triple<Int, String, String?>? = null,
    val refresh: StatsRefresh? = null,
)

/**
 * With a server: the saved snapshot of what Navidrome last returned. Online, a snapshot older
 * than 10 minutes (or none) is refetched and replaced; offline it is shown unchanged with
 * "Last synced". Reconnecting refetches by itself (ClearPlayApp), and the page follows.
 */
@Composable
private fun serverStats(client: com.tonihk00.clearplay.data.api.SubsonicClient, online: Boolean): StatsView {
    val repo = com.tonihk00.clearplay.ClearPlayApp.instance.stats
    val key = remember(client) { com.tonihk00.clearplay.data.stats.StatsStore.keyOf(client.server) }
    val snapshots by repo.snapshots.collectAsState()
    val progress by repo.progress.collectAsState()
    val toast = com.tonihk00.clearplay.ui.LocalToast.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var failed by remember(client) { mutableStateOf(false) }
    var diskChecked by remember(client) { mutableStateOf(false) }
    // Gone for good (this page's ViewModel is cleared: the app was left, not just another tab):
    // stop reading pages. Like the desktop, which aborts the load when the page goes away.
    val cache = com.tonihk00.clearplay.ui.screenCache()
    androidx.compose.runtime.DisposableEffect(client) {
        cache.addCloseable("stats-load", AutoCloseable { repo.cancel(client.server) })
        onDispose { }
    }
    val app = com.tonihk00.clearplay.ClearPlayApp.instance
    val library = LocalLibrary.current as? AppLibrary
    // The library on this phone: its numbers at once, and again after every change (a listen, a read).
    suspend fun count(l: AppLibrary) {
        val readAt = l.sync.state.value?.fullReadAt ?: return
        com.tonihk00.clearplay.ui.attempt { repo.count(client.server, l.stamp("song") to l.account, readAt) { l.allSongs() } }
    }
    LaunchedEffect(library) {
        library?.from?.collectLatest { from -> if (from == AppLibrary.From.Store) library.stamps("song").conflate().collect { count(library) } }
    }
    LaunchedEffect(client, online, library) {
        library?.sync?.loaded?.await()
        if (library?.isStored == true) count(library)
        val saved = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { repo.saved(client.server) }
        diskChecked = true
        if (!online || !repo.isStale(saved)) return@LaunchedEffect
        failed = false
        try {
            app.refreshStats(client).await()
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e // left the page; the fetch itself carries on in the app
        } catch (e: Exception) {
            failed = true
        }
    }
    val snap = snapshots[key]
    val updating = key in progress
    // The refresh button: fetch now, however fresh the snapshot (joins a fetch that is running).
    // A failure keeps the numbers shown and says so.
    val refresh = StatsRefresh(enabled = online, running = updating) {
        if (!online) return@StatsRefresh
        val job = app.refreshStats(client)
        scope.launch {
            try {
                job.await()
                failed = false
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                if (snapshots[key] == null) failed = true
                toast("Couldn't refresh statistics")
            }
        }
    }
    return when {
        snap != null -> StatsView(
            snap.stats,
            subtitle = if (online) SERVER_SUBTITLE else OFFLINE_SUBTITLE,
            // Offline, or online but the refresh failed or is still running: say how old the numbers are.
            syncedAt = snap.fetchedAt.takeIf { !online || failed || updating },
            updating = online && updating,
            refresh = refresh,
        )
        !online && diskChecked -> StatsView(
            null, OFFLINE_SUBTITLE,
            empty = Triple(R.drawable.ic_chart_line, "No statistics saved yet", "Open Statistics once while connected to your server; they stay here for offline."),
            refresh = refresh,
        )
        failed -> StatsView(null, SERVER_SUBTITLE, empty = Triple(R.drawable.ic_circle_alert, "Couldn't read your library", null), refresh = refresh)
        else -> StatsView(null, SERVER_SUBTITLE, loaded = progress[key] ?: 0, refresh = refresh)
    }
}

/** Without a server (phone music mode): downloads and phone music, with the plays counted on this phone. */
@Composable
private fun localStats(): StatsView {
    val library = LocalLibrary.current
    val cache = com.tonihk00.clearplay.ui.screenCache()
    val cacheKey = "stats@${System.identityHashCode(library)}"
    val counted = com.tonihk00.clearplay.ClearPlayApp.instance.phonePlays
    val plays by counted.all.collectAsState()
    var stats by remember(library) { mutableStateOf(cache.map[cacheKey] as LibraryStats?) }
    var loaded by remember(library) { mutableIntStateOf(0) }
    var failed by remember(library) { mutableStateOf(false) }
    var running by remember(library) { mutableStateOf(false) }
    // Refresh: count again. A listen that finishes does so by itself; the numbers stay until the new ones are there.
    var generation by remember(library) { mutableIntStateOf(0) }
    LaunchedEffect(Unit) { kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) { counted.load() } }
    LaunchedEffect(library, generation, plays) {
        val here = plays ?: return@LaunchedEffect
        if (library == null) return@LaunchedEffect
        running = stats == null
        failed = false
        try {
            com.tonihk00.clearplay.ui.attempt { library.allSongs { loaded = it } }
                .onSuccess { songs ->
                    stats = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Default) { computeStats(withPhonePlays(songs, here)) }
                    cache.map[cacheKey] = stats
                }
                .onFailure { failed = true }
        } finally {
            running = false
        }
    }
    return StatsView(
        stats, LOCAL_SUBTITLE, loaded = loaded,
        empty = if (failed) Triple(R.drawable.ic_circle_alert, "Couldn't read your library", null) else null,
        refresh = StatsRefresh(enabled = library != null, running = running) {
            cache.map.remove(cacheKey)
            stats = null
            loaded = 0
            generation++
        },
    )
}

/** "Last synced 12 minutes ago", kept current while the page is open. */
@Composable
private fun LastSynced(at: Long, updating: Boolean) {
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    val now by androidx.compose.runtime.produceState(System.currentTimeMillis(), at, lifecycle) {
        lifecycle.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            while (true) {
                value = System.currentTimeMillis()
                kotlinx.coroutines.delay(30_000)
            }
        }
    }
    val ago = if (now - at < 60_000) "just now"
    else android.text.format.DateUtils.getRelativeTimeSpanString(at, now, android.text.format.DateUtils.MINUTE_IN_MILLIS).toString()
    Text(
        "Last synced $ago" + if (updating) " · updating…" else "",
        style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint,
        modifier = Modifier.padding(start = 4.dp, top = 8.dp),
    )
}

@Composable
private fun Tiles(s: LibraryStats) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        TilePair({
            val days = java.math.BigDecimal(s.listenSeconds / 86_400.0).setScale(1, java.math.RoundingMode.HALF_UP).toPlainString()
            Tile("Hours listened", fmtHours(s.listenSeconds), "$days days of music", it)
        }) { Tile("Plays", fmtInt(s.plays), "${fmtInt(s.songsPlayed)} different song${plural(s.songsPlayed)}", it) }
        TilePair({
            Tile("Discovered", "${s.discoveredPercent}%", "${fmtInt(s.songsPlayed)} of ${fmtInt(s.songs)} songs played", it)
        }) { Tile("Library", fmtHours(s.librarySeconds), "${fmtInt(s.albums)} album${plural(s.albums)} · ${fmtInt(s.artists)} artist${plural(s.artists)} · ${fmtBytes(s.libraryBytes)}", it) }
    }
}

/** Side by side; with large text one below the other, where their words would break in the middle. */
@Composable
private fun TilePair(first: @Composable (Modifier) -> Unit, second: @Composable (Modifier) -> Unit) {
    if (androidx.compose.ui.platform.LocalDensity.current.fontScale > 1.4f) {
        first(Modifier.fillMaxWidth())
        second(Modifier.fillMaxWidth())
    } else Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        first(Modifier.weight(1f))
        second(Modifier.weight(1f))
    }
}

private fun plural(n: Int) = if (n == 1) "" else "s"

@Composable
private fun Tile(label: String, value: String, note: String, modifier: Modifier) {
    Column(modifier.glassPanel().padding(16.dp)) {
        Text(label.uppercase(), style = MaterialTheme.typography.labelSmall, color = Cp.TextFaint)
        Text(value, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(top = 6.dp))
        Text(note, style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, maxLines = 3)
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().glassPanel().padding(16.dp)) {
        Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = Cp.TextStrong.copy(alpha = 0.9f))
        Spacer(Modifier.height(12.dp))
        content()
    }
}

/** Rows with a thin white bar sized by listening time; bars grow in once. */
@Composable
private fun BarList(items: List<Ranked>, onClick: ((Ranked) -> Unit)?) {
    val max = items.maxOfOrNull { it.seconds }?.coerceAtLeast(1) ?: 1
    val reduce = LocalReduceMotion.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        items.forEach { r ->
            val click = onClick?.let { f -> { f(r) } }
            val grow = remember { Animatable(if (reduce) 1f else 0f) }
            LaunchedEffect(Unit) { grow.animateTo(1f, tween(700, easing = Cp.EaseOutSoft)) }
            // (Square at the bottom, here and in TopAlbums: what stands in the corner there is a bar's end, or a digit.)
            Column(Modifier.fillMaxWidth().then(if (click != null) Modifier.clip(RoundedCornerShape(topStart = 8.dp, topEnd = 8.dp)).clickable(onClick = click) else Modifier)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(r.label, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    Text("${fmtHours(r.seconds)} · ${fmtInt(r.plays)}", style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint)
                }
                Spacer(Modifier.height(6.dp))
                Box(Modifier.fillMaxWidth().height(4.dp).clip(CircleShape).background(Cp.Muted)) {
                    // The fill grows while drawing: 700 ms without laying the page out again.
                    Canvas(Modifier.fillMaxSize()) {
                        val w = (size.width * (r.seconds.toFloat() / max * grow.value)).roundToInt().toFloat()
                        val start = if (layoutDirection == androidx.compose.ui.unit.LayoutDirection.Rtl) size.width - w else 0f
                        drawRoundRect(Cp.TextStrong.copy(alpha = 0.8f), Offset(start, 0f), Size(w, size.height), cornerRadius = CornerRadius(minOf(w, size.height) / 2))
                    }
                }
            }
        }
    }
}

@Composable
private fun TopAlbums(albums: List<Ranked>) {
    val actions = LocalActions.current
    Column {
        SectionLabel("Top albums", Modifier.padding(start = 4.dp, bottom = 8.dp))
        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            items(albums, key = { it.key }) { a ->
                Column(Modifier.width(132.dp).clip(RoundedCornerShape(topStart = 16.dp, topEnd = 16.dp)).clickable { a.id?.let(actions::openAlbum) }) {
                    Cover(a.coverArt, Modifier.size(132.dp), Cp.Shape, 300)
                    Text(a.label, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
                    Text("${fmtInt(a.plays)} play${plural(a.plays)}", style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint)
                }
            }
        }
    }
}

@Composable
private fun TopSongs(songs: List<Song>) {
    val actions = LocalActions.current
    val toast = com.tonihk00.clearplay.ui.LocalToast.current
    Column {
        songs.forEachIndexed { i, s ->
            val plays = com.tonihk00.clearplay.ui.plays(s)
            val grey = Modifier.greyUnless(plays)
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).clickable { if (plays) actions.play(songs, i) else toast(NOT_DOWNLOADED) }.saysUnless(plays).padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("${i + 1}", style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint, modifier = Modifier.width(26.dp))
                Cover(s.coverArt, Modifier.size(40.dp).then(grey), RoundedCornerShape(8.dp), 150)
                Column(Modifier.weight(1f).padding(start = 12.dp).then(grey)) {
                    Text(s.title, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(s.artist.orEmpty(), style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint, maxLines = 1)
                }
                Text("${fmtInt(s.playCount)}×", style = MaterialTheme.typography.bodySmall, color = Cp.TextSoft)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Formats(s: LibraryStats) {
    Column {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            s.formats.take(8).forEach { (f, n) -> MetaChip("$f · ${fmtInt(n)}") }
        }
        Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            CpIcon(R.drawable.ic_sparkles, size = 16.dp, tint = Cp.TextSoft)
            Text("${(s.losslessShare * 100).toInt()}% lossless", style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, modifier = Modifier.padding(start = 8.dp))
        }
    }
}
