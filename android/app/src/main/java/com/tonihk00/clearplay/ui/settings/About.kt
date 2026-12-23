package com.tonihk00.clearplay.ui.settings

import com.tonihk00.clearplay.ui.liquid.liquidGlass

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.dialog
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntSize
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.appBlur
import com.tonihk00.clearplay.ui.components.glassPanel
import kotlin.math.roundToInt
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.ui.components.IconButtonCp
import com.tonihk00.clearplay.ui.components.Logo
import com.tonihk00.clearplay.ui.theme.Cp

const val GITHUB_URL = "https://github.com/Rimelight-app/Rimelight"

/** The app's website (GitHub Pages): the desktop's websiteUrl (src/utils/appName.ts). */
const val WEBSITE_URL = "https://rimelight-app.github.io/Rimelight/"

/** What the About window shows; built from the package info and the connected server. */
data class AboutInfo(
    val versionName: String,
    val versionCode: Long,
    /** "Navidrome 0.64.2 (10114574)", or null when offline / no server. */
    val server: String?,
    /** "MIT licence · Copyright (c) 2026 …", read from the bundled licence file. */
    val licence: String?,
)

/** "navidrome" + "0.64.2 (…)" → "Navidrome 0.64.2 (…)". */
fun serverLabel(type: String?, version: String?): String? {
    version ?: return null
    val name = type?.replaceFirstChar { it.uppercase() } ?: "Server"
    return "$name $version"
}

/**
 * The app's own licence, as bundled in assets/licenses/Rimelight-<SPDX>.txt (a copy of the
 * repository's LICENSE.txt): the licence name from the file name, the copyright from its first line.
 */
fun licenceSummary(fileName: String, text: String): String {
    val spdx = fileName.removePrefix("Rimelight-").removeSuffix(".txt")
    val copyright = text.lineSequence().map { it.trim() }.firstOrNull { it.startsWith("Copyright", ignoreCase = true) }
    return listOfNotNull("$spdx licence", copyright).joinToString(" · ")
}

fun readAppLicence(context: android.content.Context): String? = runCatching {
    val name = context.assets.list("licenses")?.firstOrNull { it.startsWith("Rimelight-") } ?: return null
    licenceSummary(name, context.assets.open("licenses/$name").bufferedReader().use { it.readText() })
}.getOrNull()

/** For bug reports: versions and device only. No user names, addresses or tokens. */
fun debugInfo(about: AboutInfo, androidRelease: String, sdk: Int, manufacturer: String, model: String): String =
    listOf(
        "Rimelight ${about.versionName} (build ${about.versionCode})",
        "Android $androidRelease (API $sdk)",
        "Device: $manufacturer $model",
        "Server: ${about.server ?: "offline"}",
    ).joinToString("\n")

/** Black over the app around the About window (the scrim), and under its glass: as dark as what surrounds it. */
const val AboutDim = 0.55f

/**
 * Centered About window, a frosted card 90% wide up to 480 dp over a dimmed app. Closes with the
 * X, a tap outside or Back. Scrolls when the font is large or the screen is short.
 *
 * Drawn in the app's own window ([LocalSheetHost], like the sheets): a Compose Dialog is a window of
 * its own, where the app's backdrop and blur can't reach, so 1.6.3's card was a nearly solid grey.
 * The card is the Settings cards' glass ([glassPanel]: fill, border, radius) over what is behind it:
 * blurred with the app's blur ([appBlur]) or, with Live glass blur off, the page's own blurred cover
 * backdrop (what a Settings card shows through), under the scrim's black so text stays readable over
 * a white or busy cover. Without a host (tests) it draws in place.
 */
@Composable
fun AboutDialog(about: AboutInfo, onClose: () -> Unit) {
    val host = com.tonihk00.clearplay.ui.components.LocalSheetHost.current
    val backdrop = com.tonihk00.clearplay.ui.components.LocalPageBackdrop.current
    if (host == null) {
        AboutOverlay(about, null, backdrop, onClose)
        return
    }
    val close by rememberUpdatedState(onClose)
    val info by rememberUpdatedState(about)
    val page by rememberUpdatedState(backdrop)
    val key = remember { Any() }
    DisposableEffect(host, key) {
        host.show(key) { AboutOverlay(info, host.haze, page) { close() } }
        onDispose { host.hide(key) }
    }
}

/** The About window itself, drawn where it is called. [haze] null: blur off (or tests). */
@Composable
fun AboutOverlay(about: AboutInfo, haze: dev.chrisbanes.haze.HazeState?, pageBackdrop: androidx.compose.ui.graphics.ImageBitmap?, onClose: () -> Unit) {
    val context = LocalContext.current
    // Liquid with live blur: Thick glass with the desktop's lg-settings fill. Blur off: as before.
    val liquid = com.tonihk00.clearplay.ui.liquid.LocalLiquidMode.current != com.tonihk00.clearplay.ui.liquid.LiquidMode.Off && haze != null
    val shape = if (liquid) androidx.compose.foundation.shape.RoundedCornerShape(com.tonihk00.clearplay.ui.liquid.LiquidGeometry.aboutRadius) else Cp.Shape
    val focus = remember { FocusRequester() }
    val close by rememberUpdatedState(onClose)
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    // Back (button, key, gesture): overlay priority, asked before the page stack.
    val dispatcher = androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner.current?.navigationEventDispatcher
    if (dispatcher == null) {
        androidx.activity.compose.BackHandler { close() }
    } else {
        val handler = remember { com.tonihk00.clearplay.ui.components.OverlayBackHandler { close() } }
        DisposableEffect(dispatcher, handler) {
            dispatcher.addHandler(handler, androidx.navigationevent.NavigationEventDispatcher.PRIORITY_OVERLAY)
            onDispose { handler.remove() }
        }
    }
    var rootSize by remember { mutableStateOf(IntSize.Zero) }
    var cardAt by remember { mutableStateOf(Offset.Zero) }
    Box(Modifier.fillMaxSize().onSizeChanged { rootSize = it }, contentAlignment = Alignment.Center) {
        // The scrim: tapping the space around the card closes it.
        Box(
            Modifier.fillMaxSize().testTag("aboutScrim")
                .background(Color.Black.copy(alpha = AboutDim))
                .pointerInput(Unit) { detectTapGestures { close() } }
                .semantics {
                    contentDescription = "Close About"
                    traversalIndex = 1f
                    onClick { close(); true }
                },
        )
        Box(
            Modifier.padding(vertical = 16.dp).fillMaxWidth(0.9f).widthIn(max = 480.dp)
                .onGloballyPositioned { cardAt = it.positionInRoot() }
                .testTag("about")
                .semantics {
                    paneTitle = "About Rimelight"
                    dialog()
                    isTraversalGroup = true
                    traversalIndex = 0f
                }
                .then(if (liquid) Modifier.liquidGlass(com.tonihk00.clearplay.ui.liquid.LiquidTokens.Piece.ThickRegular, haze,
                    shape, fill = com.tonihk00.clearplay.ui.liquid.LiquidTokens.about) else Modifier)
                .clip(shape)
                .then(if (haze != null && !liquid) Modifier.appBlur(haze) else Modifier)
                // A focused node gets the Back key before the back dispatcher: the card takes it itself.
                .onPreviewKeyEvent { e ->
                    if (e.key == Key.Back || e.key == Key.Escape) {
                        if (e.type == KeyEventType.KeyUp) close()
                        true
                    } else {
                        false
                    }
                }
                .focusRequester(focus)
                .focusable()
                .clickable(interactionSource = null, indication = null) {},
        ) {
            if (haze == null && rootSize != IntSize.Zero) {
                // Blur off: the page's blurred cover, lined up with the window as on the page itself.
                Box(
                    Modifier.matchParentSize().layout { m, c ->
                        val p = m.measure(Constraints.fixed(rootSize.width, rootSize.height))
                        layout(c.maxWidth, c.maxHeight) { p.place(-cardAt.x.roundToInt(), -cardAt.y.roundToInt()) }
                    },
                ) { BackdropLayer(pageBackdrop) }
            }
            if (!liquid) Box(Modifier.matchParentSize().background(Color.Black.copy(alpha = AboutDim)).glassPanel(shape))
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 22.dp, vertical = 26.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Logo(Modifier.size(64.dp))
                Spacer(Modifier.height(14.dp))
                Text("Rimelight", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.SemiBold)
                Text(
                    "Version ${about.versionName} · build ${about.versionCode}" + if (com.tonihk00.clearplay.ui.shell.AlbumTrial.motion(context) == 2) " · motion 2" else "",
                    trialSwitch(),
                    style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(10.dp))
                Text(
                    "A Navidrome client focused on sound quality.",
                    style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint, textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(18.dp))
                // Like a Settings card's rows: the same glass panel.
                Column(Modifier.fillMaxWidth().glassPanel()) {
                    AboutLine("Server", about.server ?: "Offline")
                    about.licence?.let { AboutLine("Licence", it) }
                }
                Spacer(Modifier.height(18.dp))
                PillButton("View on GitHub", primary = true) {
                    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, GITHUB_URL.toUri()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                }
                Spacer(Modifier.height(8.dp))
                PillButton("Website", primary = true) {
                    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, WEBSITE_URL.toUri()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                }
                Spacer(Modifier.height(8.dp))
                var copied by remember { mutableStateOf(false) }
                LaunchedEffect(copied) { if (copied) { kotlinx.coroutines.delay(2000); copied = false } }
                PillButton(if (copied) "Copied" else "Copy debug info", primary = false) {
                    val text = debugInfo(about, Build.VERSION.RELEASE, Build.VERSION.SDK_INT, Build.MANUFACTURER, Build.MODEL)
                    context.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Rimelight debug info", text))
                    copied = true
                }
                Spacer(Modifier.height(8.dp))
                // The widget's own log (song ids only): for a widget that showed the wrong song or button.
                PillButton("Share widget log", primary = false) {
                    val text = com.tonihk00.clearplay.widget.WidgetTrace.text().ifEmpty { "(empty)" }
                    val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                        .putExtra(Intent.EXTRA_SUBJECT, "Rimelight widget log")
                        .putExtra(Intent.EXTRA_TEXT, debugInfo(about, Build.VERSION.RELEASE, Build.VERSION.SDK_INT, Build.MANUFACTURER, Build.MODEL) + "\n\n" + text)
                    runCatching { context.startActivity(Intent.createChooser(send, "Share widget log").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                }
            }
            IconButtonCp(R.drawable.ic_x, "Close", { close() }, Modifier.align(Alignment.TopEnd).padding(6.dp), size = 40.dp, iconSize = 18.dp)
        }
    }
}

/** Test builds: five taps change how albums open (AlbumTrial). The app's screen is made anew with the other motion. */
@Composable
private fun trialSwitch(): Modifier {
    val context = LocalContext.current
    if (!com.tonihk00.clearplay.ui.shell.AlbumTrial.offered(context)) return Modifier
    val activity = androidx.activity.compose.LocalActivity.current
    var taps by remember { mutableStateOf(0) }
    return Modifier.pointerInput(activity) {
        detectTapGestures {
            if (++taps < com.tonihk00.clearplay.ui.shell.AlbumTrial.TAPS) return@detectTapGestures
            taps = 0
            val motion = com.tonihk00.clearplay.ui.shell.AlbumTrial.switch(context)
            android.widget.Toast.makeText(context, "Album motion $motion", android.widget.Toast.LENGTH_SHORT).show()
            activity?.recreate()
        }
    }
}

@Composable
private fun AboutLine(label: String, value: String) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 11.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint)
        Text(value, style = MaterialTheme.typography.bodyMedium, color = Cp.TextStrong, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
    }
}

@Composable
private fun PillButton(text: String, primary: Boolean, onClick: () -> Unit) {
    Text(
        text,
        Modifier.fillMaxWidth()
            .then(
                if (primary) Modifier.clip(CircleShape).background(Cp.Primary).border(1.dp, Cp.Primary, CircleShape)
                // The Settings secondary buttons' glass.
                else Modifier.glassPanel(CircleShape, strong = true),
            )
            .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 16.dp, vertical = 12.dp),
        style = MaterialTheme.typography.labelLarge,
        color = if (primary) Cp.OnPrimary else Cp.TextSoft,
        fontWeight = FontWeight.SemiBold,
        textAlign = TextAlign.Center,
    )
}
