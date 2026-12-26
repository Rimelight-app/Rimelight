package com.tonihk00.clearplay.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asComposePath
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.graphics.drawable.toBitmap
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.ui.theme.Cp

/**
 * An app icon as the launcher draws it: the adaptive icon [icon] through the system's icon mask
 * (AdaptiveIconDrawable clips to it; a squircle-like circle where the system gives none), [size] square.
 */
@Composable
fun AdaptiveIcon(@DrawableRes icon: Int, size: Dp, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val px = with(LocalDensity.current) { size.roundToPx() }.coerceAtLeast(1)
    val bitmap: ImageBitmap? = remember(icon, px) {
        runCatching { androidx.core.content.ContextCompat.getDrawable(context, icon)?.toBitmap(px, px)?.asImageBitmap() }.getOrNull()
    }
    if (bitmap != null) Image(bitmap, null, modifier.size(size)) else Box(modifier.size(size))
}

/**
 * One choice in a grid of app icons (Settings → Appearance → App icon): a 64 dp [AdaptiveIcon] on
 * the glass, the [name] under it in bodySmall; the current one has a white ring and a check.
 * TalkBack reads "<name>, app icon" and whether it is the one in use.
 */
@Composable
fun IconTile(@DrawableRes icon: Int, name: String, current: Boolean, modifier: Modifier = Modifier, size: Dp = 64.dp, onClick: () -> Unit) {
    Column(
        modifier
            .width(size + 8.dp)
            .clip(Cp.Shape)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) {
                contentDescription = "$name, app icon" + if (current) ", in use" else ""
                selected = current
            }
            .padding(vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // Room for the ring on every tile, so the names stay on one line across a row.
        Box(Modifier.size(size + 8.dp), contentAlignment = Alignment.Center) {
            AdaptiveIcon(icon, size)
            if (current) {
                // The ring follows the icon's own mask (the launcher's shape), 3 dp outside it.
                val mask = rememberIconMask(icon)
                androidx.compose.foundation.Canvas(Modifier.size(size + 6.dp)) {
                    val stroke = 2.dp.toPx()
                    if (mask != null) {
                        val path = android.graphics.Path(mask)
                        val scale = (this.size.width - stroke) / 100f
                        path.transform(android.graphics.Matrix().apply { setScale(scale, scale); postTranslate(stroke / 2, stroke / 2) })
                        drawPath(path.asComposePath(), Color.White, style = androidx.compose.ui.graphics.drawscope.Stroke(stroke))
                    } else {
                        drawCircle(Color.White, radius = (this.size.minDimension - stroke) / 2, style = androidx.compose.ui.graphics.drawscope.Stroke(stroke))
                    }
                }
                Box(
                    // As on a chosen album: a dark tick on white, seen on every icon.
                    Modifier.align(Alignment.BottomEnd).size(20.dp).clip(CircleShape).background(Cp.Primary).border(1.5.dp, Cp.OnPrimary, CircleShape),
                    contentAlignment = Alignment.Center,
                ) { CpIcon(R.drawable.ic_check, size = 13.dp, tint = Cp.OnPrimary) }
            }
        }
        // Large font sizes: a long name breaks with a hyphen, not anywhere.
        Text(name, style = MaterialTheme.typography.bodySmall.copy(hyphens = androidx.compose.ui.text.style.Hyphens.Auto, lineBreak = androidx.compose.ui.text.style.LineBreak.Paragraph), color = if (current) Cp.TextStrong else Cp.TextSoft, textAlign = TextAlign.Center, maxLines = 2)
    }
}

/** The adaptive icon's mask (the launcher's shape) in a 100 × 100 box, or null when it isn't adaptive. */
@Composable
private fun rememberIconMask(@DrawableRes icon: Int): android.graphics.Path? {
    val context = LocalContext.current
    return remember(icon) {
        runCatching {
            (androidx.core.content.ContextCompat.getDrawable(context, icon) as? android.graphics.drawable.AdaptiveIconDrawable)
                ?.apply { setBounds(0, 0, 100, 100) }?.iconMask?.let { android.graphics.Path(it) }
        }.getOrNull()
    }
}
