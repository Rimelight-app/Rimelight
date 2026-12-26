package com.tonihk00.clearplay.ui.player

import com.tonihk00.clearplay.ui.liquid.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.edited
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.GlassSheet
import com.tonihk00.clearplay.ui.components.LocalSheetFaint
import com.tonihk00.clearplay.ui.components.SheetGlass
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.StarRating
import com.tonihk00.clearplay.ui.components.greyUnless
import com.tonihk00.clearplay.ui.theme.Cp

/**
 * Long-press / ⋯ menu for a song: queue actions, like, 1–5 stars, go to album/artist.
 * Frosted glass over the app (GlassSheet), like the mini player and the tab bar; its own lighter
 * glass shows more of the album's colour ([SheetGlass.Menu], 1.6.7 §3).
 */
@Composable
fun SongMenu(song: Song, onDismiss: () -> Unit) {
    GlassSheet("Song menu", onDismiss, glass = SheetGlass.Menu) {
        SongMenuContent(song, onDismiss)
    }
}

@Composable
fun SongMenuContent(raw: Song, onDismiss: () -> Unit) {
    val song = raw.edited()
    val actions = LocalActions.current
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    Column(Modifier.fillMaxWidth().navigationBarsPadding()
        .verticalScroll(rememberScrollState())
        .then(if (liquid) Modifier.padding(top = 12.dp, bottom = LiquidGeometry.sheetRowInset) else Modifier.padding(vertical = 12.dp))) {
        Row(Modifier.padding(horizontal = 20.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Cover(song.coverArt, Modifier.size(52.dp), RoundedCornerShape(if (liquid) LiquidGeometry.sheetCoverRadius else 12.dp), 150)
            Column(Modifier.weight(1f).padding(start = 14.dp)) {
                Text(song.title, style = MaterialTheme.typography.titleMedium.playerText(liquid), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    listOfNotNull(song.artist, song.album).joinToString(" · "),
                    style = MaterialTheme.typography.bodyMedium, color = LocalSheetFaint.current, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (!song.isLocal) StarRating(song.userRating, { actions.rate(song, it) }, Modifier.padding(start = 14.dp, top = 4.dp, bottom = 6.dp), starSize = 20.dp)
        HorizontalDivider(color = Cp.Border, modifier = Modifier.padding(vertical = 6.dp))
        // Offline and not downloaded: what would need the song itself is off; likes, stars and pages work.
        val plays = com.tonihk00.clearplay.ui.plays(raw)
        MenuItem(R.drawable.ic_list_start, "Play next", plays) { actions.playNext(listOf(raw)); onDismiss() }
        MenuItem(R.drawable.ic_list_plus, "Add to queue", plays) { actions.addToQueue(listOf(raw)); onDismiss() }
        if (!raw.isLocal && com.tonihk00.clearplay.ui.LocalLibrary.current?.hasServer == true) MenuItem(R.drawable.ic_list_music, "Add to playlist") { actions.addToPlaylist(listOf(raw)) }
        if (com.tonihk00.clearplay.ui.radioAvailable(raw)) MenuItem(R.drawable.ic_radio, "Start radio") {
            onDismiss(); actions.startRadio(com.tonihk00.clearplay.player.Radio.Seed.OfSong(raw))
        }
        if (!song.isLocal) MenuItem(if (song.isStarred) R.drawable.ic_heart_filled else R.drawable.ic_heart, if (song.isStarred) "Remove from favourites" else "Add to favourites") {
            actions.toggleLike(song)
        }
        val dl = com.tonihk00.clearplay.ui.downloadOf(raw.id)
        if (!raw.isLocal) when {
            dl?.done == true -> MenuItem(R.drawable.ic_circle_check, "Remove download") { actions.removeDownload(listOf(raw)); onDismiss() }
            dl?.active == true -> MenuItem(R.drawable.ic_download, "Downloading… ${dl.percent.toInt()}%") {}
            else -> MenuItem(R.drawable.ic_download, "Download", plays) { actions.download(listOf(raw)); onDismiss() }
        }
        song.albumId?.let { id -> MenuItem(R.drawable.ic_disc_3, "Go to album") { onDismiss(); actions.openAlbum(id) } }
        song.artistId?.let { id -> MenuItem(R.drawable.ic_user, "Go to artist") { onDismiss(); actions.openArtist(id) } }
        if (!liquid) Spacer(Modifier.height(4.dp))
    }
}

@Composable
private fun MenuItem(icon: Int, label: String, enabled: Boolean = true, onClick: () -> Unit) {
    Row(
        (if (LocalLiquidMode.current != LiquidMode.Off) Modifier.fillMaxWidth().liquidMenuItem(onClick, enabled)
        else Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onClick).padding(horizontal = 22.dp, vertical = 14.dp)).greyUnless(enabled),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CpIcon(icon, size = 20.dp, tint = Cp.TextSoft)
        Text(label, style = MaterialTheme.typography.titleMedium.playerText(LocalLiquidMode.current != LiquidMode.Off), modifier = Modifier.padding(start = 16.dp))
    }
}
