package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.widget.FrameLayout
import android.widget.RemoteViews
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.ExperimentalGlanceRemoteViewsApi
import androidx.glance.appwidget.GlanceRemoteViews
import androidx.glance.appwidget.compose
import com.tonihk00.clearplay.widget.RimelightWidget
import com.tonihk00.clearplay.widget.WidgetBackground
import com.tonihk00.clearplay.widget.WidgetButtonColour
import com.tonihk00.clearplay.widget.WidgetContent
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetOptions
import com.tonihk00.clearplay.widget.WidgetPlayColour
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import com.tonihk00.clearplay.widget.WidgetTextSize
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * 1.6.6 §7 in pixels: each background style, opacity, text size and colour in each size
 * (build/screens/w3-*.png), and the editor's preview (GlanceRemoteViews + WidgetContent) draws exactly what the
 * launcher gets (RimelightWidget's session content) at the defaults.
 */
@OptIn(ExperimentalGlanceRemoteViewsApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class V166WidgetFaceOptionsShotTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    private val key = "toni@http://192.168.1.10:4533"
    private val songs = FakeServer.album("al1").song
    private val accent = 0xFF3B82F6.toInt()

    @Before fun setUp() {
        WidgetRepo.resetForTests()
        WidgetRepo.pusher = { _, _ -> }
    }

    @After fun tearDown() = WidgetRepo.resetForTests()

    private fun model(shuffle: Boolean = false): WidgetModel {
        val view = WidgetRules.view(
            WidgetRules.Account.Server, key,
            WidgetSnapshot(key, songs[1], songs[2], playing = false, positionMs = 61_000, durationMs = 200_000, shuffle = shuffle),
            null, online = true, serviceRunning = true,
        )
        val cover = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply {
            eraseColor(0xFFE8873A.toInt())
            for (x in 0 until 32) for (y in 0 until 64) setPixel(x, y, 0xFF2050C0.toInt())
        }
        return WidgetModel(view, cover, 0xFF8A4B2A.toInt())
    }

    private fun runOne(block: suspend () -> RemoteViews): RemoteViews {
        var views: RemoteViews? = null
        val job = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default.limitedParallelism(1)).launch { views = block() }
        val end = System.currentTimeMillis() + 60_000
        while (!job.isCompleted && System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(5)
        }
        if (!job.isCompleted) job.cancel()
        return views ?: error("the widget didn't compose")
    }

    private fun preview(m: WidgetModel, o: WidgetOptions, size: DpSize) =
        runOne { GlanceRemoteViews().compose(ctx, size) { WidgetContent(m, o, accent) }.remoteViews }

    private fun launcher(m: WidgetModel, size: DpSize): RemoteViews {
        WidgetRepo.setForTests(m)
        return runOne { RimelightWidget().compose(ctx, size = size) }
    }

    private fun pixels(rv: RemoteViews, size: DpSize): Bitmap {
        val d = ctx.resources.displayMetrics.density
        val w = (size.width.value * d).toInt()
        val h = (size.height.value * d).toInt()
        val host = FrameLayout(ctx)
        host.addView(rv.apply(ctx, host), FrameLayout.LayoutParams(w, h))
        host.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        host.layout(0, 0, w, h)
        return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { host.draw(Canvas(it)) }
    }

    private fun save(name: String, b: Bitmap) {
        File("build/screens").mkdirs()
        File("build/screens/w3-$name.png").outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private fun same(a: Bitmap, b: Bitmap): Boolean = a.width == b.width && a.height == b.height &&
        (0 until a.height).all { y -> (0 until a.width).all { x -> a.getPixel(x, y) == b.getPixel(x, y) } }

    private val sizes = mapOf("small" to DpSize(150.dp, 150.dp), "wide" to DpSize(320.dp, 80.dp), "large" to DpSize(380.dp, 190.dp))  // 4×2 on a 411 dp wide phone

    @Test fun thePreviewDrawsWhatTheLauncherGetsAtTheDefaults() {
        for ((name, size) in sizes) {
            val a = pixels(preview(model(), WidgetOptions(), size), size)
            val b = pixels(launcher(model(), size), size)
            save("default-$name-preview", a)
            assertEquals(name, true, same(a, b))
        }
    }

    @Test fun eachStyleInEachSize() {
        for ((name, size) in sizes) {
            val base = pixels(preview(model(), WidgetOptions(), size), size)
            for (b in WidgetBackground.entries.filter { it != WidgetBackground.Cover }) {
                val px = pixels(preview(model(), WidgetOptions(background = b), size), size)
                save("$name-${b.name.lowercase()}", px)
                assertNotEquals("$name $b looks like the default", true, same(base, px))
            }
            for (o in listOf(WidgetOptions(opacity = 30), WidgetOptions(opacity = 100), WidgetOptions(background = WidgetBackground.Transparent, opacity = 0))) {
                val px = pixels(preview(model(), o, size), size)
                save("$name-${o.background.name.lowercase()}-opacity-${o.opacity}", px)
                assertNotEquals("$name opacity ${o.opacity}", true, same(base, px))
            }
        }
    }

    /**
     * Shuffle off is drawn faint, on full white, as a launcher applies the RemoteViews. A tint colour's alpha is
     * dropped by RemoteViews (seen on rl-normal: both states drew full white), so the faint state is the image's
     * own alpha.
     */
    @Test fun shuffleOffIsFaintOnTheLauncher() {
        fun icon(shuffle: Boolean): android.widget.ImageView {
            val size = sizes.getValue("wide")
            val rv = preview(model(shuffle = shuffle), WidgetOptions(shuffle = true), size)
            val host = FrameLayout(ctx)
            host.addView(rv.apply(ctx, host))
            fun all(v: View): List<View> = listOf(v) + ((v as? android.view.ViewGroup)?.let { g -> (0 until g.childCount).flatMap { all(g.getChildAt(it)) } } ?: emptyList())
            val button = all(host).single { it.contentDescription == if (shuffle) "Shuffle on" else "Shuffle off" }
            return all(button).filterIsInstance<android.widget.ImageView>().single { it.drawable != null }
        }
        assertEquals("shuffle on: opaque", 255, icon(true).imageAlpha)
        val off = icon(false).imageAlpha
        assertTrue("shuffle off must be faint on the launcher, imageAlpha=$off", off in 60..100)
    }

    @Test fun textSizesAndColours() {
        for ((name, size) in sizes) {
            val base = pixels(preview(model(), WidgetOptions(), size), size)
            val looks = mapOf(
                "text-large" to WidgetOptions(textSize = WidgetTextSize.Large),
                "text-small" to WidgetOptions(textSize = WidgetTextSize.Small),
                "play-cover" to WidgetOptions(playColour = WidgetPlayColour.Cover),
                "play-icon" to WidgetOptions(playColour = WidgetPlayColour.AppIcon),
            ) + if (name == "small") emptyMap() else mapOf(
                "buttons-icon" to WidgetOptions(buttonColour = WidgetButtonColour.AppIcon),
                "shuffle" to WidgetOptions(shuffle = true),
            )
            for ((what, o) in looks) {
                val px = pixels(preview(model(), o, size), size)
                save("$name-$what", px)
                assertNotEquals("$name $what looks like the default", true, same(base, px))
            }
        }
        // The owner's soak set: Blurred, Large text, shuffle on, match the app icon.
        val soak = WidgetOptions(background = WidgetBackground.Blurred, textSize = WidgetTextSize.Large, shuffle = true,
            playColour = WidgetPlayColour.AppIcon, buttonColour = WidgetButtonColour.AppIcon)
        for ((name, size) in sizes) save("$name-soak-set", pixels(preview(model(shuffle = true), soak, size), size))
    }
}
