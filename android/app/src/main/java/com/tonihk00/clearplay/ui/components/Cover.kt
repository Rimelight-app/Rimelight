package com.tonihk00.clearplay.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.ui.theme.Cp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first

/** The active server's client, for cover URLs. Null in previews and screenshot tests. */
val LocalClient = compositionLocalOf<SubsonicClient?> { null }

/**
 * Told each time a cover finishes loading. The Albums grid uses it to report the app fully
 * drawn (Activity.reportFullyDrawn) once its first covers are on screen, for startup metrics.
 */
val LocalCoverLoaded = compositionLocalOf<(() -> Unit)?> { null }

/** Screenshot tests paint covers with gradients instead of loading them. */
val LocalFakeCovers = compositionLocalOf<((String) -> Brush)?> { null }

/** Covers are fetched in three sizes only, so a size that was shown before is found in the cache. */
val COVER_SIZES = listOf(150, 300, 600)

fun coverBucket(size: Int) = when {
    size <= 150 -> 150
    size <= 300 -> 300
    else -> 600
}

/**
 * The single place that builds cover requests. [coverArt] can be a server cover id, a
 * downloaded song's "srv:<base>|<id>", or a phone song's "local:<id>". A smaller copy
 * already in memory shows at once while the bigger one loads (no blank flash).
 *
 * The cover of a downloaded song is read from the file kept with the downloads ([DownloadCovers]),
 * before the image cache and the server.
 */
fun coverRequest(context: android.content.Context, client: SubsonicClient?, coverArt: String, sizePx: Int): ImageRequest? {
    val bucket = coverBucket(sizePx)
    val smaller = COVER_SIZES.filter { it < bucket }
    val b = ImageRequest.Builder(context)
    when {
        coverArt.startsWith(com.tonihk00.clearplay.data.api.Song.LOCAL_PREFIX) -> {
            fun key(n: Int) = "phone:$coverArt:$n"
            b.data(com.tonihk00.clearplay.data.PhoneArt(coverArt, bucket)).memoryCacheKey(key(bucket))
            smaller.lastOrNull()?.let { b.placeholderMemoryCacheKey(key(it)) }
        }
        else -> {
            val (base, art) = if (coverArt.startsWith("srv:")) {
                coverArt.removePrefix("srv:").substringBefore('|') to coverArt.substringAfter('|')
            } else {
                (client?.server?.baseUrl ?: return null) to coverArt
            }
            fun key(n: Int) = "cover:$base:$art:$n"
            val kept = (context.applicationContext as? com.tonihk00.clearplay.ClearPlayApp)?.covers?.ofDownloads?.file(base, art)
            if (kept != null) {
                // Its one size, made as small as the asked one.
                b.data(kept).size(bucket).precision(coil3.size.Precision.INEXACT)
            } else {
                b.data(client?.takeIf { it.server.baseUrl == base }?.coverUrl(art, bucket) ?: "$base/rest/getCoverArt?id=$art&size=$bucket")
            }
            b.memoryCacheKey(key(bucket)).diskCacheKey(key(bucket))
            b.extras[com.tonihk00.clearplay.data.CoverId.KEY] = com.tonihk00.clearplay.data.CoverId(base, art, bucket)
            smaller.lastOrNull()?.let { b.placeholderMemoryCacheKey(key(it)) }
        }
    }
    return b.build()
}

/**
 * The playing song's cover at its best, for the lock screen and the media notification: the stored
 * original (a phone song's embedded picture), decoded to fit [maxPx], never enlarged. With
 * [resized], the server's copy at that size instead (mobile data: an original can be several MB per
 * song). Kept apart from the three sizes the app's own screens use: its own cache keys, in the cache
 * of [com.tonihk00.clearplay.ClearPlayApp.fullCovers], and not in the shared memory cache.
 * Null when there is nobody to ask (no server for a server's cover).
 */
fun fullCoverRequest(context: android.content.Context, client: SubsonicClient?, coverArt: String, maxPx: Int, resized: Boolean = false): ImageRequest? {
    val b = ImageRequest.Builder(context).size(maxPx).precision(coil3.size.Precision.INEXACT)
        .memoryCachePolicy(coil3.request.CachePolicy.DISABLED)
    if (coverArt.startsWith(com.tonihk00.clearplay.data.api.Song.LOCAL_PREFIX)) {
        return b.data(com.tonihk00.clearplay.data.PhoneArt(coverArt, maxPx)).build()
    }
    val base = if (coverArt.startsWith("srv:")) coverArt.removePrefix("srv:").substringBefore('|') else client?.server?.baseUrl
    val art = coverArt.substringAfter('|')
    val server = client?.takeIf { it.server.baseUrl == base } ?: return null
    return b.data(if (resized) server.coverUrl(art, maxPx) else server.originalCoverUrl(art))
        .diskCacheKey(if (resized) "cover:$base:$art:max$maxPx" else fullCoverKey(base!!, art)).build()
}

fun fullCoverKey(base: String, art: String) = "cover:$base:$art:original"

@Composable
fun Cover(
    coverArt: String?,
    modifier: Modifier = Modifier,
    shape: Shape = Cp.CoverShape,
    sizePx: Int = 300,
    outline: Boolean = true,
    /** Drawn over the cover, inside its clip and under its outline (a live cover). */
    overlay: @Composable androidx.compose.foundation.layout.BoxScope.() -> Unit = {},
) {
    val client = LocalClient.current
    val fake = LocalFakeCovers.current
    val context = LocalContext.current
    val loaded = LocalCoverLoaded.current
    val request = remember(coverArt, sizePx, client) { coverArt?.let { coverRequest(context, client, it, sizePx) } }
    Box(
        modifier
            .clip(shape)
            .background(Cp.Card)
            .then(if (outline) Modifier.border(1.dp, Cp.GlassStroke, shape) else Modifier),
        contentAlignment = Alignment.Center,
    ) {
        when {
            fake != null && coverArt != null -> Box(Modifier.fillMaxSize().background(fake(coverArt)))
            request != null -> {
                var missing by remember(request) { mutableStateOf(false) }
                var smaller by remember(request) { mutableStateOf(false) }
                var tries by remember(request) { mutableIntStateOf(0) }
                key(tries) {
                    AsyncImage(
                        model = request,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize(),
                        onSuccess = { missing = false; smaller = it.result.isSmallerThan(request); loaded?.invoke() },
                        // A cover that can't load shows the placeholder: that tile is drawn too (else the
                        // start-up "fully drawn" report never comes when an album has no cover).
                        onError = { missing = true; loaded?.invoke() },
                    )
                }
                if (missing) CpIcon(R.drawable.ic_disc_3, size = 28.dp, tint = Cp.TextFaint)
                // (A picture on the phone that isn't there now isn't there later either.)
                if ((missing || smaller) && request.extras[com.tonihk00.clearplay.data.CoverId.KEY] != null) key(tries) { AskAgain(first = tries == 0) { tries++ } }
            }
            else -> {
                if (loaded != null) androidx.compose.runtime.LaunchedEffect(Unit) { loaded() }
                CpIcon(R.drawable.ic_disc_3, size = 28.dp, tint = Cp.TextFaint)
            }
        }
        overlay()
    }
}

/** The size at the end of a cover's name in the caches. */
private fun sizeOf(key: String?): Int? = key?.substringAfterLast(':')?.toIntOrNull()

/** Shown for now because the right size couldn't be had ([com.tonihk00.clearplay.data.CoverInstead]). */
private fun SuccessResult.isSmallerThan(asked: ImageRequest): Boolean =
    (sizeOf(memoryCacheKey?.key) ?: return false) < (sizeOf(asked.memoryCacheKey) ?: return false)

/**
 * Asks for a cover again that couldn't be had: when the server is back, or, if it seemed to be there ([first] time
 * only), a little later: the connection may have been gone for a moment.
 */
@Composable
private fun AskAgain(first: Boolean, ask: () -> Unit) {
    val online by rememberUpdatedState(com.tonihk00.clearplay.ui.LocalOnline.current)
    LaunchedEffect(Unit) {
        if (online) { if (first) delay(ASK_AGAIN_MS) else snapshotFlow { online }.first { !it } }
        snapshotFlow { online }.first { it }
        ask()
    }
}

private const val ASK_AGAIN_MS = 3_000L

@Composable
fun SquareCover(
    coverArt: String?,
    modifier: Modifier = Modifier,
    shape: Shape = Cp.Shape,
    sizePx: Int = 300,
    overlay: @Composable androidx.compose.foundation.layout.BoxScope.() -> Unit = {},
) {
    Cover(coverArt, modifier.fillMaxWidth().aspectRatio(1f), shape, sizePx, overlay = overlay)
}
