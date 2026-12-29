package com.tonihk00.clearplay.ui.player

import com.tonihk00.clearplay.ui.liquid.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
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
import com.tonihk00.clearplay.ui.components.SheetAction
import com.tonihk00.clearplay.ui.components.SheetButtons
import com.tonihk00.clearplay.ui.components.SheetRow
import com.tonihk00.clearplay.ui.components.StarRating

/**
 * Long-press / ⋯ menu for a song: queue actions, like, 1–5 stars, go to album/artist.
 * The four things done most are buttons, the rest a list. On the menus' glass ([GlassSheet]).
 */
@Composable
fun SongMenu(song: Song, onDismiss: () -> Unit) {
    GlassSheet("Song menu", onDismiss) {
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
        // Offline and not downloaded: what would need the song itself is off; likes, stars and pages work.
        val plays = com.tonihk00.clearplay.ui.plays(raw)
        SheetButtons(buildList {
            add(SheetAction("Play next", R.drawable.ic_list_start, enabled = plays) { actions.playNext(listOf(raw)); onDismiss() })
            add(SheetAction("Queue", R.drawable.ic_list_plus, says = "Add to queue", enabled = plays) { actions.addToQueue(listOf(raw)); onDismiss() })
            if (!raw.isLocal && com.tonihk00.clearplay.ui.LocalLibrary.current?.hasServer == true) add(SheetAction("Playlist", R.drawable.ic_list_music, says = "Add to playlist") { actions.addToPlaylist(listOf(raw)) })
            if (!song.isLocal) add(SheetAction(
                "Favourite", if (song.isStarred) R.drawable.ic_heart_filled else R.drawable.ic_heart,
                says = if (song.isStarred) "Remove from favourites" else "Add to favourites", on = song.isStarred,
            ) { actions.toggleLike(song) })
        }, perRow = 4, Modifier.padding(top = 8.dp, bottom = 8.dp))
        if (com.tonihk00.clearplay.ui.radioAvailable(raw)) SheetRow(R.drawable.ic_radio, "Start radio") {
            onDismiss(); actions.startRadio(com.tonihk00.clearplay.player.Radio.Seed.OfSong(raw))
        }
        val dl = com.tonihk00.clearplay.ui.downloadOf(raw.id)
        if (!raw.isLocal) when {
            dl?.done == true -> SheetRow(R.drawable.ic_circle_check, "Remove download") { actions.removeDownload(listOf(raw)); onDismiss() }
            dl?.active == true -> SheetRow(R.drawable.ic_download, "Downloading… ${dl.percent.toInt()}%") {}
            else -> SheetRow(R.drawable.ic_download, "Download", plays) { actions.download(listOf(raw)); onDismiss() }
        }
        song.albumId?.let { id -> SheetRow(R.drawable.ic_disc_3, "Go to album") { onDismiss(); actions.openAlbum(id) } }
        song.artistId?.let { id -> SheetRow(R.drawable.ic_user, "Go to artist") { onDismiss(); actions.openArtist(id) } }
        if (!liquid) Spacer(Modifier.height(4.dp))
    }
}
