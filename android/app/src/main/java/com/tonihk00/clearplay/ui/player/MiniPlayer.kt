package com.tonihk00.clearplay.ui.player

import com.tonihk00.clearplay.ui.liquid.*
import com.tonihk00.clearplay.ui.components.LiveCoverLayer
import dev.chrisbanes.haze.glass.ContinuousRoundedCornerShape
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.background
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.edited
import com.tonihk00.clearplay.ui.components.Cover
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.LikeButton
import com.tonihk00.clearplay.ui.components.PlayButton
import com.tonihk00.clearplay.ui.components.GlassTint
import com.tonihk00.clearplay.ui.components.liveGlass
import com.tonihk00.clearplay.ui.theme.Cp
import dev.chrisbanes.haze.HazeState

private val MiniShape = RoundedCornerShape(20.dp)

private val LiquidMiniShape = ContinuousRoundedCornerShape(LiquidGeometry.miniRadius)
private val LiquidCoverShape = ContinuousRoundedCornerShape(LiquidGeometry.miniCoverRadius)
// Liquid: the same 68 dp bar, the cover filling it at an equal inset (concentric corners); the
// progress line runs under the text instead of under the cover.
private val LiquidCoverSize = 52.dp
private val LiquidTextStart = 12.dp

@Composable
fun MiniPlayer(state: PlayerState, controls: PlayerControls, onOpen: () -> Unit, haze: HazeState?, modifier: Modifier = Modifier) {
    val raw = state.current ?: return
    val song = raw.edited()
    val actions = LocalActions.current
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    val press = remember { MutableInteractionSource() }
    val bar = modifier.fillMaxWidth()
    val surface = if (liquid) bar.playerGlass(haze, LiquidMiniShape, press, LiquidTokens.Piece.MiniPlayerClear)
        else bar.liveGlass(haze, MiniShape, opaque = true, tint = GlassTint.Neutral, bar = true)
    val scene = com.tonihk00.clearplay.ui.components.LocalLiveScene.current
    Box(surface.clickable(press, null, onClick = onOpen)) {
        val inset = LiquidGeometry.miniCoverInset
        Column {
            Row(Modifier.padding(start = if (liquid) inset else 8.dp, end = 8.dp, top = if (liquid) inset else 8.dp, bottom = if (liquid) inset else 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Cover(song.coverArt, Modifier.size(if (liquid) LiquidCoverSize else 46.dp).miniArt(LocalArtFlight.current, if (liquid) LiquidGeometry.miniCoverRadius else 12.dp), if (liquid) LiquidCoverShape else RoundedCornerShape(12.dp), 150, overlay = {
                    // Paused while the mini player is hidden (full player open, keyboard up).
                    LiveCoverLayer(
                        com.tonihk00.clearplay.live.LivePlace.NowPlayingBar,
                        remember(raw) { com.tonihk00.clearplay.live.LiveCoverRules.forSong(raw) },
                        if (scene.barShown) com.tonihk00.clearplay.live.LiveMode.Play else com.tonihk00.clearplay.live.LiveMode.Off,
                    )
                })
                Column(Modifier.weight(1f).padding(start = if (liquid) LiquidTextStart else 12.dp)) {
                    Text(song.title, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(song.artist.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = if (liquid) Cp.TextStrong.copy(alpha = .88f) else Cp.TextSoft, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                if (!song.isLocal) LikeButton(song.isStarred, { actions.toggleLike(song) }, size = 40.dp, iconSize = 20.dp, halo = liquid)
                Spacer(Modifier.width(2.dp))
                PlaybackDirection {
                    Row {
                        PlayButton(state.isPlaying, controls::togglePlay, size = 42.dp)
                        IconButtonCp(R.drawable.ic_skip_forward_filled, "Next", controls::next, size = 42.dp, iconSize = 20.dp, halo = liquid, tint = Cp.TextStrong, transport = true)
                    }
                }
            }
            if (!liquid) {
                MiniProgress(controls::position, state.durationMs, state.isPlaying, raw.id, Modifier.padding(horizontal = 14.dp).clip(RoundedCornerShape(1.dp)), controls.timing, scene.barDrawn)
                Spacer(Modifier.size(6.dp))
            }
        }
        if (liquid) MiniProgress(controls::position, state.durationMs, state.isPlaying, raw.id,
            Modifier.align(Alignment.BottomStart).padding(start = inset + LiquidCoverSize + LiquidTextStart, end = 14.dp, bottom = 6.dp)
                .clip(RoundedCornerShape(1.dp)).background(Color.Black.copy(alpha = .48f)), controls.timing, scene.barDrawn)
    }
}
