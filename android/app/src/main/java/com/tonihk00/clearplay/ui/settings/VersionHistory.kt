package com.tonihk00.clearplay.ui.settings

import android.content.Context
import android.content.Intent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import com.tonihk00.clearplay.BuildConfigInfo
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.VersionEntry
import com.tonihk00.clearplay.data.VersionHistory
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.theme.Cp
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

const val CHANGELOG_URL = "$GITHUB_URL/blob/android/android/CHANGELOG.md"

/** The last version under the old name; the line about it stands above this one. */
internal const val LAST_CLEARPLAY = "1.6.0"
internal const val CLEARPLAY_NOTE = "Up to 1.6.0 the app was called ClearPlay for Android."

/** Settings → Version history: the file is read when the page opens, from the app itself. */
@Composable
internal fun VersionHistoryRoute(bottom: Dp, onBack: () -> Unit) {
    val context = LocalContext.current
    val history by produceState<List<VersionEntry>?>(null) { value = withContext(Dispatchers.IO) { VersionHistory.read(context) } }
    VersionHistoryScreen(history, BuildConfigInfo.versionName, { context.openPage(it) }, bottom, onBack)
}

/** Without a browser nothing happens, as with the links in About. */
private fun Context.openPage(url: String) {
    runCatching { startActivity(Intent(Intent.ACTION_VIEW, url.toUri()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/** [history]: null while it is read, empty when it couldn't be: then only the way to the changelog is there. */
@Composable
fun VersionHistoryScreen(history: List<VersionEntry>?, installed: String, onLink: (String) -> Unit, bottomPadding: Dp, onBack: () -> Unit) {
    // The list comes with its content, so that it finds the place it was scrolled to again.
    if (history == null) return SettingsFrame("Version history", bottomPadding, onBack) {}
    // (A test build of a version, "1.8.1-test2", is that version here.)
    val mine = installed.substringBefore("-test")
    SettingsListFrame("Version history", bottomPadding, onBack) {
        items(history, key = { it.version }) { v ->
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (v.version == LAST_CLEARPLAY) Note(CLEARPLAY_NOTE)
                VersionCard(v, v.version == mine, onLink)
            }
        }
        item(key = "changelog") {
            Group(null) { ActionRow(null, "Full changelog on GitHub", null, opens = true) { onLink(CHANGELOG_URL) } }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VersionCard(v: VersionEntry, installed: Boolean, onLink: (String) -> Unit) = Group(null) {
    // TalkBack reads a version in one go.
    Column(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(Modifier.fillMaxWidth().padding(bottom = 2.dp)) {
            FlowRow(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(v.version, Modifier.alignByBaseline(), style = MaterialTheme.typography.titleMedium)
                // (Left to right in every phone language, or it would read "Dec 2026 27".)
                v.date?.let { Text(dateText(it), Modifier.alignByBaseline(), style = MaterialTheme.typography.bodyMedium.copy(textDirection = TextDirection.Ltr), color = Cp.TextSoft) }
            }
            if (installed) Text("Installed", Modifier.padding(start = 10.dp, top = 2.dp), style = MaterialTheme.typography.labelMedium, color = Cp.TextSoft)
        }
        for (p in v.points) Row {
            Text("•", Modifier.padding(end = 8.dp).clearAndSetSemantics {}, style = MaterialTheme.typography.bodyMedium, color = Cp.TextFaint)
            Text(p, style = MaterialTheme.typography.bodyMedium)
        }
    }
    v.credit?.let { name ->
        Divider()
        Row(
            Modifier.fillMaxWidth().clickable(role = Role.Button) { onLink("https://github.com/$name") }.heightIn(min = 48.dp).padding(horizontal = 16.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Idea by @$name", Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft)
            CpIcon(R.drawable.ic_chevron_right, Modifier.padding(start = 10.dp), size = 18.dp, tint = Cp.TextFaint)
        }
    }
}

/** "27 Dec 2026"; whatever stands there if it isn't a date. */
internal fun dateText(date: String): String =
    runCatching { LocalDate.parse(date).format(DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)) }.getOrDefault(date)
