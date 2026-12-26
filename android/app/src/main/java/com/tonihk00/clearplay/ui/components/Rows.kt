package com.tonihk00.clearplay.ui.components

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.theme.Cp

fun formatDuration(seconds: Int): String {
    val s = seconds.coerceAtLeast(0)
    return if (s >= 3600) "%d:%02d:%02d".format(s / 3600, (s % 3600) / 60, s % 60) else "%d:%02d".format(s / 60, s % 60)
}

/** "1 song", "12 songs" (also albums). */
fun countOf(n: Int, one: String) = "$n $one${if (n == 1) "" else "s"}"

fun formatLongDuration(seconds: Int): String {
    val m = seconds / 60
    return if (m >= 60) "${m / 60} h ${m % 60} min" else "$m min ${"%02d".format(seconds % 60)} s"
}

/**
 * A song row: cover (or track number), title, artist, duration, menu. The playing song's
 * title is full white and the row sits on a faint glass chip.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun SongRow(
    song: Song,
    onClick: () -> Unit,
    onMenu: () -> Unit,
    modifier: Modifier = Modifier,
    playing: Boolean = false,
    showCover: Boolean = true,
    trackNumber: Int? = null,
) {
    // The highlight fades to and from the playing song; a row that comes on screen has it at once (M4).
    val reduce = com.tonihk00.clearplay.ui.theme.LocalReduceMotion.current
    val lit = androidx.compose.runtime.remember(song.id) { androidx.compose.animation.core.Animatable(if (playing) 1f else 0f) }
    androidx.compose.runtime.LaunchedEffect(lit, playing) {
        val to = if (playing) 1f else 0f
        if (reduce) lit.snapTo(to) else if (lit.value != to) lit.animateTo(to, androidx.compose.animation.core.tween(150, easing = Cp.EaseOutSoft))
    }
    // Offline and not downloaded: grey, and a tap says why nothing plays.
    val plays = com.tonihk00.clearplay.ui.plays(song)
    val grey = Modifier.greyUnless(plays)
    val toast = com.tonihk00.clearplay.ui.LocalToast.current
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .drawBehind { val a = lit.value; if (a > 0f) drawRect(Cp.Accent.copy(alpha = Cp.Accent.alpha * a)) }
            .combinedClickable(onClick = if (plays) onClick else { { toast(NOT_DOWNLOADED) } }, onLongClick = onMenu)
            .saysUnless(plays)
            .padding(horizontal = 8.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        when {
            showCover -> Cover(song.coverArt, Modifier.size(48.dp).then(grey), RoundedCornerShape(10.dp), 120)
            else -> Text(
                (trackNumber ?: song.track)?.toString() ?: "",
                Modifier.widthIn(min = 28.dp).then(grey),
                style = MaterialTheme.typography.bodyMedium,
                color = if (playing) Cp.TextStrong else Cp.TextFaint,
            )
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f).then(grey)) {
            Text(
                song.title,
                style = MaterialTheme.typography.titleMedium,
                color = if (playing) Cp.TextStrong else Cp.TextStrong.copy(alpha = 0.9f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                song.artist.orEmpty(),
                style = MaterialTheme.typography.bodyMedium,
                color = Cp.TextFaint,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (song.isStarred) {
            CpIcon(R.drawable.ic_heart_filled, size = 14.dp, tint = Cp.TextSoft)
            Spacer(Modifier.width(10.dp))
        }
        DownloadBadge(song.id)
        Text(formatDuration(song.duration), grey, style = MaterialTheme.typography.bodySmall, color = Cp.TextFaint)
        IconButtonCp(R.drawable.ic_ellipsis_vertical, "More", onMenu, size = 36.dp, iconSize = 18.dp, tint = Cp.TextFaint)
    }
}

/** The place of a song that is just being read, as high as [SongRow] with a cover. */
@Composable
fun EmptySongRow() {
    // The same texts, empty: as high as a real row, whatever the font size.
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp).heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Column {
            Text("", Modifier.clearAndSetSemantics {}, style = MaterialTheme.typography.titleMedium, maxLines = 1)
            Text("", Modifier.clearAndSetSemantics {}, style = MaterialTheme.typography.bodyMedium, maxLines = 1)
        }
    }
}

/** The cover's corners, 4 dp further out. */
private val TileShape = RoundedCornerShape(Cp.Radius + 4.dp)

/**
 * Album tile. Long-press starts selecting; while selecting ([selected] not null) a tap
 * toggles it, and a selected tile shrinks slightly with a white ring and check.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun AlbumCard(
    album: Album,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    selected: Boolean? = null,
    onLongClick: (() -> Unit)? = null,
) {
    val haptic = androidx.compose.ui.platform.LocalHapticFeedback.current
    val on = selected == true
    val scale by androidx.compose.animation.core.animateFloatAsState(if (on) 0.92f else 1f, androidx.compose.animation.core.tween(Cp.ControlMs, easing = Cp.EaseOutSoft), label = "sel")
    // The Albums grid only (LocalGridLive is set there): its live tiles.
    val gridLive = LocalGridLive.current
    // Offline: grey when none of its songs plays. It still opens.
    val plays = com.tonihk00.clearplay.ui.albumPlays(album.id)
    Column(
        // A tile is drawn once and kept as one picture: while the grid scrolls it only moves, and every glass over
        // it draws it again (P0, 1.7.3). A tile showing its live cover changes all the time, so it isn't kept.
        modifier.greyUnless(plays).graphicsLayer {
            shape = TileShape; clip = true
            compositingStrategy = if (gridLive != null && album.id in gridLive.playing) CompositingStrategy.Auto else CompositingStrategy.Offscreen
        }
            .combinedClickable(
                onClick = onClick,
                onLongClick = onLongClick?.let { lc -> { haptic.performHapticFeedback(androidx.compose.ui.hapticfeedback.HapticFeedbackType.LongPress); lc() } },
            )
            .saysUnless(plays)
            .padding(4.dp),
    ) {
        Box(Modifier.graphicsLayer { scaleX = scale; scaleY = scale }) {
            // The cover of the album tapped last may travel to its page. As sharp as there then.
            val travels = com.tonihk00.clearplay.ui.shell.travellingTile(album.id)
            SquareCover(album.coverArt, travels?.modifier ?: Modifier, shape = travels?.shape ?: Cp.Shape, sizePx = if (travels != null) 600 else 300, overlay = {
                if (gridLive != null) LiveCoverLayer(
                    com.tonihk00.clearplay.live.LivePlace.AlbumsGrid,
                    androidx.compose.runtime.remember(album) { com.tonihk00.clearplay.live.LiveCoverRules.forAlbum(album) },
                    gridLive.modeOf(album.id),
                )
            })
            if (on) {
                Box(Modifier.matchParentSize().clip(Cp.Shape).background(androidx.compose.ui.graphics.Color.Black.copy(alpha = 0.25f)).border(2.dp, Cp.TextStrong, Cp.Shape))
            }
            if (selected != null) {
                Box(
                    Modifier.align(Alignment.TopEnd).padding(8.dp).size(24.dp).clip(CircleShape)
                        .background(if (on) Cp.Primary else androidx.compose.ui.graphics.Color.Black.copy(alpha = 0.35f))
                        .border(1.5.dp, Cp.TextStrong, CircleShape),
                    contentAlignment = Alignment.Center,
                ) { if (on) CpIcon(R.drawable.ic_check, size = 14.dp, tint = Cp.OnPrimary) }
            }
        }
        Spacer(Modifier.height(8.dp))
        Text(album.name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(
            listOfNotNull(album.artist, album.year?.toString()).joinToString(" · "),
            style = MaterialTheme.typography.bodySmall,
            color = Cp.TextFaint,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun ArtistRow(artist: Artist, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(onClick = onClick).padding(horizontal = 8.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Cover(artist.coverArt, Modifier.size(48.dp), CircleShape, 120)
        Column(Modifier.weight(1f)) {
            Text(artist.name, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                "${artist.albumCount} album${if (artist.albumCount == 1) "" else "s"}",
                style = MaterialTheme.typography.bodyMedium,
                color = Cp.TextFaint,
            )
        }
        CpIcon(R.drawable.ic_chevron_right, size = 18.dp, tint = Cp.TextFaint)
    }
}

/** Plain list row for playlists / genres. */
@Composable
fun SimpleRow(title: String, subtitle: String, onClick: () -> Unit, modifier: Modifier = Modifier, coverArt: String? = null, icon: Int? = null, enabled: Boolean = true) {
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).clickable(enabled = enabled, onClick = onClick).padding(horizontal = 8.dp, vertical = 6.dp).greyUnless(enabled),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (icon != null) {
            Box(Modifier.size(48.dp).glassPanel(RoundedCornerShape(10.dp)), contentAlignment = Alignment.Center) {
                CpIcon(icon, size = 20.dp, tint = Cp.TextSoft)
            }
        } else {
            Cover(coverArt, Modifier.size(48.dp), RoundedCornerShape(10.dp), 120)
        }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        CpIcon(R.drawable.ic_chevron_right, size = 18.dp, tint = Cp.TextFaint)
    }
}

/** Quiet marker in song rows: a check when downloaded, a thin progress ring while downloading. */
@Composable
fun DownloadBadge(songId: String, size: androidx.compose.ui.unit.Dp = 14.dp) {
    val st = com.tonihk00.clearplay.ui.downloadOf(songId) ?: return
    when {
        st.done -> CpIcon(R.drawable.ic_circle_check, size = size, tint = Cp.TextSoft)
        st.active -> androidx.compose.material3.CircularProgressIndicator(
            progress = { st.percent / 100f },
            modifier = Modifier.size(size),
            color = Cp.TextSoft,
            trackColor = Cp.Muted,
            strokeWidth = 1.5.dp,
        )
        else -> return
    }
    Spacer(Modifier.width(10.dp))
}
