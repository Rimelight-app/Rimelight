package com.tonihk00.clearplay.ui.player

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.GlassSheet
import com.tonihk00.clearplay.ui.theme.Cp
import kotlinx.coroutines.delay

/** "Pauses in 23 min", "Pauses after this song", or null. */
@Composable
fun sleepLabel(sleep: PlayerConnection.Sleep?): String? {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    // The label only (the timer itself is PlayerConnection's): while the app is on screen.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(sleep, lifecycle) {
        if (sleep?.endsAtMs != null) lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                now = System.currentTimeMillis()
                delay(15_000)
            }
        }
    }
    return when {
        sleep == null -> null
        sleep.endOfSong -> "Pauses after this song"
        else -> "Pauses in ${(((sleep.endsAtMs ?: now) - now) / 60_000 + 1).coerceAtLeast(1)} min"
    }
}

val SleepChoices = listOf(15, 30, 45, 60, 90)

/** The sleep timer's choices: frosted glass over the app (GlassSheet), like the song menu. */
@Composable
fun SleepSheet(sleep: PlayerConnection.Sleep?, onSet: (Int?, Boolean) -> Unit, onDismiss: () -> Unit) {
    GlassSheet("Sleep timer", onDismiss) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(vertical = 12.dp)) {
            Text("Sleep timer", style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(horizontal = 22.dp, vertical = 8.dp))
            sleepLabel(sleep)?.let {
                Text(it, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, modifier = Modifier.padding(horizontal = 22.dp))
            }
            SleepChoices.forEach { m -> SleepRow("$m minutes") { onSet(m, false); onDismiss() } }
            SleepRow("End of this song") { onSet(null, true); onDismiss() }
            if (sleep != null) SleepRow("Turn off", R.drawable.ic_x) { onSet(null, false); onDismiss() }
        }
    }
}

@Composable
private fun SleepRow(label: String, icon: Int = R.drawable.ic_moon, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 22.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CpIcon(icon, size = 20.dp, tint = Cp.TextSoft)
        Text(label, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(start = 16.dp))
    }
}
