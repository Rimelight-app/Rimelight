package com.tonihk00.clearplay.widget

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp

/**
 * One Rimelight widget on the home screen (1.6.6 §9: Settings → Appearance → Widget). [size] is what the
 * launcher last told (portrait: the smallest width, the largest height), [kind] the face that size draws.
 */
data class PlacedWidget(val id: Int, val kind: WidgetSize, val size: DpSize, val cols: Int, val rows: Int) {
    /** "Large · 4×2". */
    val label: String get() = "${kind.name} · $cols×$rows"
}

object WidgetPlacement {
    private val providers = listOf(RimelightWidgetSmall::class.java, RimelightWidgetWide::class.java, RimelightWidgetLarge::class.java)

    /** The size each entry is placed at (the picker's): what a widget the launcher hasn't measured yet draws. */
    private val placedAt = mapOf(
        RimelightWidgetSmall::class.java to DpSize(150.dp, 150.dp),
        RimelightWidgetWide::class.java to DpSize(320.dp, 80.dp),
        RimelightWidgetLarge::class.java to DpSize(320.dp, 190.dp),
    )

    /** The cells each entry is placed at (its provider's targetCell*). */
    private val spans = mapOf(
        RimelightWidgetSmall::class.java to (2 to 2),
        RimelightWidgetWide::class.java to (4 to 1),
        RimelightWidgetLarge::class.java to (4 to 2),
    )

    /** Cells from dp for a resized widget: Android's sizing rule (70 × n − 30 dp), rounded down. */
    fun cells(dp: Int): Int = ((dp + 30) / 70).coerceAtLeast(1)

    /** The placed widgets, in the order the launcher gave their ids. */
    fun placed(context: Context): List<PlacedWidget> = runCatching {
        val m = AppWidgetManager.getInstance(context)
        providers.flatMap { p ->
            m.getAppWidgetIds(ComponentName(context, p)).map { id -> describe(m, id, placedAt.getValue(p), spans.getValue(p)) }
        }.sortedBy { it.id }
    }.getOrDefault(emptyList())

    /**
     * The launcher gives no cell count: a widget that draws its entry's own face is shown with the entry's
     * cells ("Large · 4×2"); a resized one with the cells its size gives.
     */
    fun describe(m: AppWidgetManager, id: Int, fallback: DpSize, span: Pair<Int, Int>): PlacedWidget {
        val o = m.getAppWidgetOptions(id)
        val w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
        val h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
        val size = if (w > 0 && h > 0) DpSize(w.dp, h.dp) else fallback
        val kind = widgetSizeOf(size)
        val (cols, rows) = if (kind == widgetSizeOf(fallback)) span else cells(w.coerceAtLeast(1)) to cells(h.coerceAtLeast(1))
        return PlacedWidget(id, kind, size, cols, rows)
    }

    /** The ids of the placed widgets. */
    fun ids(context: Context): List<Int> = runCatching {
        val m = AppWidgetManager.getInstance(context)
        providers.flatMap { p -> m.getAppWidgetIds(ComponentName(context, p)).toList() }
    }.getOrDefault(emptyList())

    /**
     * Widget [id] draws the Large face, upright or sideways. What the launcher hasn't told, or a widget that isn't
     * known, counts as Large: better one drawing too many than a line that stands still.
     */
    fun maybeLarge(context: Context, id: Int): Boolean = runCatching {
        val m = AppWidgetManager.getInstance(context)
        val o = m.getAppWidgetOptions(id)
        val w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH) to o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH)
        val h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT) to o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)
        if (w.first <= 0 || w.second <= 0 || h.first <= 0 || h.second <= 0) return true
        // Every size it can be asked for: launchers also mix them (a foldable, a launcher that turns).
        listOf(w.first, w.second).any { x -> listOf(h.first, h.second).any { y -> widgetSizeOf(DpSize(x.dp, y.dp)) == WidgetSize.Large } }
    }.getOrDefault(true)

    /** One widget by its id (the editor; null once it was removed). */
    fun byId(context: Context, id: Int): PlacedWidget? = placed(context).firstOrNull { it.id == id }

    /** "2 on your home screen" / "Not on your home screen". */
    fun summary(count: Int): String = if (count == 0) "Not on your home screen" else "$count on your home screen"

    /** The launcher can add a widget for the app (Android 8+, and the launcher says yes). */
    fun canPin(context: Context): Boolean = Build.VERSION.SDK_INT >= 26 &&
        runCatching { AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported }.getOrDefault(false)

    /** Asks the launcher to add the Large widget (it shows its own confirmation). */
    fun requestPin(context: Context): Boolean = Build.VERSION.SDK_INT >= 26 && runCatching {
        AppWidgetManager.getInstance(context).requestPinAppWidget(ComponentName(context, RimelightWidgetLarge::class.java), null, null)
    }.getOrDefault(false)
}
