package com.tonihk00.clearplay.autotest

import android.app.Activity
import android.appwidget.AppWidgetHost
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.util.SizeF
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/**
 * A stand-in launcher for Rimelight's home-screen widget (1.6.4): places the Small (2×2), Wide
 * (4×1) and Large (4×2) entries of [EXTRA_PACKAGE] at launcher-like sizes, on a light or a dark
 * "wallpaper". Needs `cmd appwidget grantbind --package com.tonihk00.clearplay.autotest`.
 *
 *   am start -n com.tonihk00.clearplay.autotest/.WidgetHostActivity --es pkg com.tonihk00.clearplay.debug --es bg light
 *
 * `--es only Small,Wide` places only those.
 */
class WidgetHostActivity : Activity() {
    private lateinit var host: AppWidgetHost

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pkg = intent.getStringExtra(EXTRA_PACKAGE) ?: "com.tonihk00.clearplay.debug"
        val light = intent.getStringExtra("bg") == "light"
        host = LoggingHost(this, HOST_ID)
        // A fresh start every time: the widgets of the last run are deleted.
        host.deleteHost()
        val mgr = AppWidgetManager.getInstance(this)
        val d = resources.displayMetrics.density
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding((16 * d).toInt(), (48 * d).toInt(), (16 * d).toInt(), (16 * d).toInt())
            background = GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                if (light) intArrayOf(Color.rgb(250, 248, 240), Color.rgb(214, 228, 240), Color.rgb(255, 255, 255))
                else intArrayOf(Color.rgb(12, 14, 22), Color.rgb(28, 30, 44), Color.rgb(6, 6, 10)),
            )
        }
        val only = intent.getStringExtra("only")?.split(',')
        val sizes = listOf(
            Triple("RimelightWidgetSmall", 150, 150),
            Triple("RimelightWidgetWide", 340, 80),
            Triple("RimelightWidgetLarge", 340, 180),
        ).filter { (cls) -> only == null || cls.removePrefix("RimelightWidget") in only }
        for ((cls, w, h) in sizes) {
            val provider = ComponentName(pkg, "com.tonihk00.clearplay.widget.$cls")
            val id = host.allocateAppWidgetId()
            val options = Bundle().apply {
                putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, w)
                putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, w)
                putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, h)
                putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, h)
                if (Build.VERSION.SDK_INT >= 31) putParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES, arrayListOf(SizeF(w.toFloat(), h.toFloat())))
            }
            val ok = mgr.bindAppWidgetIdIfAllowed(id, provider, options)
            Log.i(TAG, "bind $cls id=$id ok=$ok")
            val info = mgr.getAppWidgetInfo(id)
            val cell = FrameLayout(this)
            if (ok && info != null) {
                val view = host.createView(this, id, info)
                if (Build.VERSION.SDK_INT >= 31) view.updateAppWidgetSize(options, listOf(SizeF(w.toFloat(), h.toFloat())))
                else @Suppress("DEPRECATION") view.updateAppWidgetSize(options, w, h, w, h)
                view.contentDescription = "widget-$cls"
                cell.addView(view, FrameLayout.LayoutParams((w * d).toInt(), (h * d).toInt()))
                mgr.updateAppWidgetOptions(id, options)
            } else {
                cell.addView(TextView(this).apply { text = "not bound: $cls" })
            }
            col.addView(cell, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = (16 * d).toInt() })
        }
        setContentView(col)
    }

    override fun onStart() {
        super.onStart()
        host.startListening()
    }

    override fun onStop() {
        host.stopListening()
        super.onStop()
    }

    /**
     * Logs every redraw the app sends (1.6.5 §1): "draw id=<id> t=<elapsedRealtime> texts=a|b|c", read
     * after the new views are laid out. A redraw is the only way a widget's text can change.
     */
    private class LoggingHost(context: android.content.Context, id: Int) : AppWidgetHost(context, id) {
        override fun onCreateView(context: android.content.Context, appWidgetId: Int, appWidget: android.appwidget.AppWidgetProviderInfo?): android.appwidget.AppWidgetHostView =
            object : android.appwidget.AppWidgetHostView(context) {
                override fun updateAppWidget(remoteViews: android.widget.RemoteViews?) {
                    super.updateAppWidget(remoteViews)
                    post { Log.i(TAG, "draw id=$appWidgetId t=${android.os.SystemClock.elapsedRealtime()} texts=${texts(this).joinToString("|")}") }
                }
            }

        private fun texts(v: android.view.View): List<String> = when (v) {
            is TextView -> listOfNotNull(v.text?.toString()?.takeIf { it.isNotBlank() })
            is ViewGroup -> (0 until v.childCount).flatMap { texts(v.getChildAt(it)) }
            else -> emptyList()
        }
    }

    companion object {
        const val TAG = "RimelightWidgetHost"
        const val EXTRA_PACKAGE = "pkg"
        const val HOST_ID = 4242
    }
}
