package com.tonihk00.clearplay.ui.liquid

import android.util.LruCache
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import coil3.SingletonImageLoader
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.LocalFakeCovers
import com.tonihk00.clearplay.ui.components.coverRequest
import com.tonihk00.clearplay.ui.components.extractPalette
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The cover-coloured Play pill's fill (desktop hero.tsx), worked out off the main thread. */
internal object CoverTint {
    const val MIN_CONTRAST = 4.6f
    const val STEP = .93f
    const val MAX_STEPS = 40

    fun contrastWithWhite(c: Color) = 1.05f / (c.luminance() + .05f)

    /** The main colour darkened step by step until white text on it reaches [MIN_CONTRAST]. */
    fun forPalette(palette: List<Color>): Color? {
        var c = palette.firstOrNull() ?: return null
        var steps = 0
        while (contrastWithWhite(c) < MIN_CONTRAST && steps < MAX_STEPS) {
            c = Color(c.red * STEP, c.green * STEP, c.blue * STEP)
            steps++
        }
        return c
    }

    // About 60 covers; a cover without a usable colour is remembered too.
    private val cache = LruCache<String, Color>(60)

    fun cached(coverArt: String): Color? = cache.get(coverArt)
    fun remember(coverArt: String, color: Color) { cache.put(coverArt, color) }
}

/** null until known (the pill stays white); [Color.Unspecified] never escapes this function. */
@Composable
internal fun rememberPlayTint(coverArt: String?): Color? {
    val client = LocalClient.current
    val context = LocalContext.current
    val fake = LocalFakeCovers.current != null
    var tint by remember(coverArt) {
        mutableStateOf(coverArt?.let { CoverTint.cached(it) }?.takeIf { it != Color.Unspecified })
    }
    LaunchedEffect(coverArt, client) {
        if (coverArt == null || fake || CoverTint.cached(coverArt) != null) return@LaunchedEffect
        val req = coverRequest(context, client, coverArt, 150)?.newBuilder()?.allowHardware(false)?.build() ?: return@LaunchedEffect
        val result = SingletonImageLoader.get(context).execute(req) as? SuccessResult ?: return@LaunchedEffect
        val color = withContext(Dispatchers.Default) { CoverTint.forPalette(extractPalette(result.image.toBitmap())) }
        CoverTint.remember(coverArt, color ?: Color.Unspecified)
        tint = color
    }
    return tint
}
