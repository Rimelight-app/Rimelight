package com.tonihk00.clearplay.ui.player

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.player.PlayerConnection
import com.tonihk00.clearplay.ui.components.GlassSheet
import com.tonihk00.clearplay.ui.components.SheetAction
import com.tonihk00.clearplay.ui.components.SheetButtons
import com.tonihk00.clearplay.ui.components.SheetRow
import com.tonihk00.clearplay.ui.components.SheetTitle
import com.tonihk00.clearplay.ui.components.sheetEnd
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

/** The sleep timer's choices, as buttons on the menus' glass. The same sheet from the player and from Settings. */
@Composable
fun SleepSheet(sleep: PlayerConnection.Sleep?, onSet: (Int?, Boolean) -> Unit, onDismiss: () -> Unit) {
    fun set(minutes: Int?, endOfSong: Boolean) { onSet(minutes, endOfSong); onDismiss() }
    GlassSheet("Sleep timer", onDismiss) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(bottom = sheetEnd)) {
            SheetTitle("Sleep timer", sleepLabel(sleep) ?: "Pauses the music by itself")
            SheetButtons(
                SleepChoices.map { m -> SheetAction("$m min", says = "$m minutes") { set(m, false) } } +
                    SheetAction("End of song", says = "End of this song", on = sleep?.endOfSong == true) { set(null, true) },
                perRow = 3, Modifier.padding(top = 4.dp, bottom = if (sleep == null) 8.dp else 6.dp),
            )
            if (sleep != null) SheetRow(R.drawable.ic_x, "Turn off") { set(null, false) }
        }
    }
}
