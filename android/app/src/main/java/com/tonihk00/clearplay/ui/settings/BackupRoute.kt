package com.tonihk00.clearplay.ui.settings

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.unit.Dp
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.data.api.SubsonicClient
import kotlinx.coroutines.launch

/**
 * Settings → Back up and restore (1.6.5): the system's file pickers (no storage permission), the
 * file format in data/SettingsBackup.kt, and the preview before anything is written.
 */
@Composable
internal fun BackupRoute(client: SubsonicClient?, bottom: Dp, onSignIn: (com.tonihk00.clearplay.data.SettingsBackup.Server) -> Unit, onBack: () -> Unit) {
    val app = ClearPlayApp.instance
    val context = androidx.compose.ui.platform.LocalContext.current
    val scope = rememberCoroutineScope()
    val toast = com.tonihk00.clearplay.ui.LocalToast.current
    val backup = com.tonihk00.clearplay.data.SettingsBackup
    // The file being restored and what it changes (shown in the preview; nothing written yet).
    var pending by remember { mutableStateOf<Pair<ByteArray, com.tonihk00.clearplay.data.SettingsBackup.Restore>?>(null) }
    val bitPerfectAvailable = com.tonihk00.clearplay.player.AudioPath.supported
    val save = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.CreateDocument("application/json"),
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val server = client?.server?.let { com.tonihk00.clearplay.data.SettingsBackup.Server(it.baseUrl, it.user) }
            val now = java.time.Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS).toString()
            val text = backup.export(app.settings.state.value, server, com.tonihk00.clearplay.BuildConfigInfo.versionName, now)
            val ok = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                runCatching { context.contentResolver.openOutputStream(uri, "wt")!!.use { it.write(text.encodeToByteArray()) } }.isSuccess
            }
            toast(if (ok) "Settings saved" else "Couldn't save the file")
        }
    }
    val open = androidx.activity.compose.rememberLauncherForActivityResult(
        androidx.activity.result.contract.ActivityResultContracts.OpenDocument(),
    ) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            // At most one byte more than the limit: a bigger file is refused without reading it all.
            val bytes = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                runCatching { context.contentResolver.openInputStream(uri)!!.use { readAtMost(it, backup.MAX_BYTES + 1) } }.getOrNull()
            }
            if (bytes == null) return@launch toast("Couldn't read the file")
            when (val r = backup.parse(bytes, app.settings.state.value, signedIn = client != null, bitPerfectAvailable = bitPerfectAvailable)) {
                is com.tonihk00.clearplay.data.SettingsBackup.Result.Error -> toast(r.message)
                is com.tonihk00.clearplay.data.SettingsBackup.Result.Ok -> pending = bytes to r.restore
            }
        }
    }
    BackupScreen(
        onSave = { save.launch(backup.fileName(java.time.LocalDate.now().toString())) },
        // application/json, and anything as a fallback (many file apps call a .json file text/plain or octet-stream).
        onRestore = { open.launch(arrayOf("application/json", "*/*")) },
        bottomPadding = bottom,
        onBack = onBack,
    )
    pending?.let { (bytes, restore) ->
        RestorePreviewSheet(
            restore,
            onRestore = {
                pending = null
                scope.launch {
                    // One update (all or nothing), read again against the settings as they are now.
                    app.settings.update { now ->
                        (backup.parse(bytes, now, signedIn = client != null, bitPerfectAvailable = bitPerfectAvailable) as? com.tonihk00.clearplay.data.SettingsBackup.Result.Ok)?.restore?.settings ?: now
                    }
                    toast("Settings restored")
                    if (client == null) restore.prefill?.let(onSignIn)
                }
            },
            onDismiss = { pending = null },
        )
    }
}

/** Up to [max] bytes of [input] (InputStream.readNBytes needs Android 13). */
internal fun readAtMost(input: java.io.InputStream, max: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buf = ByteArray(8192)
    while (out.size() < max) {
        val n = input.read(buf, 0, minOf(buf.size, max - out.size()))
        if (n < 0) break
        out.write(buf, 0, n)
    }
    return out.toByteArray()
}
