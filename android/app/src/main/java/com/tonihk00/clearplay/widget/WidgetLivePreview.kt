package com.tonihk00.clearplay.widget

import android.annotation.SuppressLint
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.requiredSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.viewinterop.AndroidView
import androidx.glance.appwidget.ExperimentalGlanceRemoteViewsApi
import androidx.glance.appwidget.GlanceRemoteViews

/**
 * The real widget for [model] with [options], at [size] (1.6.6 §9: the editor's live preview): Glance draws it
 * into RemoteViews (GlanceRemoteViews, the same WidgetContent the home screen gets) and they are shown here.
 * Only for the preview: never pushed to the launcher (see WidgetRepo). Its buttons don't react (a touch on the
 * preview does nothing); TalkBack reads it as one "Widget preview". Scaled down to fit when wider than the room.
 */
@OptIn(ExperimentalGlanceRemoteViewsApi::class)
@Composable
fun WidgetLivePreview(model: WidgetModel, options: WidgetOptions, accent: Int, size: DpSize, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    var views by remember { mutableStateOf<RemoteViews?>(null) }
    LaunchedEffect(model, options, accent, size) {
        views = runCatching { GlanceRemoteViews().compose(context, size) { WidgetContent(model, options, accent) }.remoteViews }.getOrNull()
    }
    BoxWithConstraints(modifier.semantics(mergeDescendants = true) { contentDescription = "Widget preview" }, contentAlignment = Alignment.Center) {
        val scale = if (maxWidth.value > 0 && size.width > maxWidth) maxWidth / size.width else 1f
        Box(Modifier.size(size.width * scale, size.height * scale), contentAlignment = Alignment.Center) {
            Box(Modifier.requiredSize(size.width, size.height).graphicsLayer { scaleX = scale; scaleY = scale }) {
                val v = views
                if (v != null) {
                    AndroidView(factory = { Inert(it) }, modifier = Modifier.requiredSize(size.width, size.height), update = { f ->
                        f.removeAllViews()
                        runCatching { f.addView(v.apply(f.context, f)) }
                    })
                }
            }
        }
    }
}

/** Holds the preview's views: touches stop here, and TalkBack doesn't go inside. */
@SuppressLint("ViewConstructor", "ClickableViewAccessibility")
private class Inert(context: android.content.Context) : FrameLayout(context) {
    init { importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS }
    override fun onInterceptTouchEvent(ev: MotionEvent?): Boolean = true
    override fun onTouchEvent(event: MotionEvent?): Boolean = true
}
