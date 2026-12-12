package com.tonihk00.clearplay.widget

import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ClearPlayApp
import com.tonihk00.clearplay.ui.components.BackdropLayer
import com.tonihk00.clearplay.ui.components.blurOnce
import com.tonihk00.clearplay.ui.settings.WidgetEditor
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme

/**
 * The placing screen (1.6.6 §9): a widget's editor in a small activity with the app's theme and backdrop and a
 * "Done" button. The launcher opens it when a widget is placed (android:configure; on Android 12+ it may skip
 * it: configuration_optional) and from the widget's long-press "Widget settings" (reconfigurable). The widget
 * is kept whatever happens: the result is OK from the start, so Back is "done with the defaults".
 */
class WidgetConfigureActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        val id = intent?.extras?.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID) ?: AppWidgetManager.INVALID_APPWIDGET_ID
        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id))
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) {
            finish()
            return
        }
        WidgetTrace.log("configure", "id" to id)
        val app = ClearPlayApp.instance
        setContent {
            ClearPlayTheme {
                val settings by app.settings.state.collectAsState()
                val icon by app.appIcon.collectAsState()
                val options by app.widgetOptions.all.collectAsState()
                val model by WidgetRepo.model.collectAsState()
                LaunchedEffect(Unit) { WidgetRepo.ensure(app)() }
                // Just placed: the launcher may not have told its size yet; the entry's own size until then.
                val widget = remember { WidgetPlacement.byId(app, id) ?: PlacedWidget(id, WidgetSize.Large, androidx.compose.ui.unit.DpSize(320.dp, 190.dp), 4, 2) }
                val m = model ?: WidgetModel(WidgetView.NothingYet)
                val blurred = remember(m.cover) { m.cover?.let { blurOnce(it).asImageBitmap() } }
                CompositionLocalProvider(com.tonihk00.clearplay.ui.LocalBackdropMode provides settings.backdrop) {
                    Box(Modifier.fillMaxSize()) {
                        BackdropLayer(blurred)
                        Column(
                            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).statusBarsPadding().navigationBarsPadding()
                                .padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 16.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Row(Modifier.fillMaxWidth().padding(start = 4.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text("Widget", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.weight(1f))
                                com.tonihk00.clearplay.ui.settings.DoneButton { finish() }
                            }
                            WidgetEditor(widget, m, options[id] ?: WidgetOptions(), icon.accent.toInt()) { o -> WidgetRepo.setOptions(app, id, o) }
                        }
                    }
                }
            }
        }
    }
}
