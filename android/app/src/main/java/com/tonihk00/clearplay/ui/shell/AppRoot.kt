package com.tonihk00.clearplay.ui.shell

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.Session
import com.tonihk00.clearplay.ui.LocalBackdropMode
import com.tonihk00.clearplay.ui.LocalEdits
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.liquid.LiquidTheme
import com.tonihk00.clearplay.ui.login.LoginScreen
import kotlinx.coroutines.launch

/** Asks for the audio permission, then switches to "music on this phone". */
@Composable
fun rememberUsePhone(onDone: () -> Unit = {}): () -> Unit {
    val app = ClearPlayApp.instance
    val scope = rememberCoroutineScope()
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        app.phone.refresh()
        scope.launch { app.servers.setLocalMode(true); onDone() }
    }
    return {
        if (app.phone.hasPermission()) scope.launch { app.phone.refresh(); app.servers.setLocalMode(true); onDone() }
        else launcher.launch(app.phone.permission)
    }
}

@Composable
fun AppRoot() {
    val app = ClearPlayApp.instance
    val session by app.session.collectAsState()
    val settings by app.settings.state.collectAsState()
    val scope = rememberCoroutineScope()
    val usePhone = rememberUsePhone()
    // A shortcut used while signed out: the login screen shows and the shortcut is dropped.
    LaunchedEffect(session) {
        if (session is Session.LoggedOut) {
            app.shortcutRequests.collect { app.shortcutRequests.resetReplayCache() }
        }
    }
    CompositionLocalProvider(LocalBackdropMode provides settings.backdrop) {
        LiquidTheme(settings.theme, settings.liveBlur) {
            when (val s = session) {
                Session.Loading -> BackdropLayer(null)
                Session.LoggedOut -> Box(Modifier.fillMaxSize()) {
                    BackdropLayer(null)
                    LoginScreen(onLoggedIn = { app.servers.saveAndActivate(it) }, onUsePhone = usePhone)
                }
                is Session.Active -> CompositionLocalProvider(LocalClient provides s.client, LocalEdits provides app.edits) {
                    MainScaffold(app.player, s.client) {
                        scope.launch {
                            app.player.reset()
                            app.queueStore.clear()
                            app.libraryCache.clear(s.client.server)
                            app.forgetLibrary(s.client.server)
                            app.servers.remove(s.client.server)
                        }
                    }
                }
                Session.Local -> CompositionLocalProvider(LocalClient provides null, LocalEdits provides app.edits) {
                    MainScaffold(app.player, null) {
                        scope.launch {
                            app.player.reset()
                            app.queueStore.clear()
                            app.servers.setLocalMode(false)
                        }
                    }
                }
            }
        }
    }
}
