package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.graphics.drawable.RippleDrawable
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.compose
import com.tonihk00.clearplay.widget.RimelightWidget
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetRepo
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.roundToInt

/**
 * 1.6.5 §2: a pressed widget button shows a ROUND highlight. The widget's real RemoteViews (Glance)
 * are drawn twice, button up and button pressed: the pressed one differs at the button's centre
 * (the highlight is there) and not at the corners of the button's bounds (no square).
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "xxhdpi")
class V165WidgetPressTest {
    private val ctx get() = RuntimeEnvironment.getApplication()
    private val key = "toni@http://192.168.1.10:4533"
    private val songs = FakeServer.album("al1").song

    @org.junit.Before fun setUp() {
        WidgetRepo.resetForTests()
        // The app's own redraws only set the model here; this test composes it itself.
        WidgetRepo.pusher = { _, _ -> }
        // Let the app start (its sign-in state redraws the widget once) before the test sets the face.
        val end = System.currentTimeMillis() + 1_500
        while (System.currentTimeMillis() < end) { org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle(); Thread.sleep(10) }
    }

    @After fun tearDown() = WidgetRepo.resetForTests()

    private fun model(): WidgetModel {
        val view = WidgetRules.view(
            WidgetRules.Account.Server, key,
            WidgetSnapshot(key, songs[1], songs[2], playing = true, positionMs = 61_000, durationMs = 200_000),
            null, online = true, serviceRunning = true,
        )
        val cover = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFF2050C0.toInt()) }
        return WidgetModel(view, cover, 0xFF203060.toInt())
    }

    private class Drawn(val root: ViewGroup, val w: Int, val h: Int)

    private fun draw(size: DpSize): Drawn {
        WidgetRepo.setForTests(model())
        // Off the main thread, with the main looper idling (Glance's composition posts to it). The app's
        // own redraws don't compose at the same time (pusher stubbed in setUp). On ONE thread, as a Glance
        // session runs: on the multi-threaded Default pool a recomposition raced Glance's copy of the tree and
        // the face came out empty ("no Pause in []", 1 run in 6 on e87343e; same fix as V165WidgetPushTest).
        var views: android.widget.RemoteViews? = null
        val job = kotlinx.coroutines.CoroutineScope(kotlinx.coroutines.Dispatchers.Default.limitedParallelism(1)).launch { views = RimelightWidget().compose(ctx, size = size) }
        // Generous: the first composition in a fresh sandbox loads (and instruments) many classes.
        val end = System.currentTimeMillis() + 60_000
        while (!job.isCompleted && System.currentTimeMillis() < end) {
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
            Thread.sleep(5)
        }
        if (!job.isCompleted) job.cancel()   // never left running into the next test
        val rv = views ?: error("the widget didn't compose; " + Thread.getAllStackTraces().entries
            .filter { (_, st) -> st.any { "clearplay" in it.className || "glance" in it.className } }
            .joinToString(" || ") { (t, st) -> t.name + ": " + st.take(30).joinToString(" < ") { "${it.className.substringAfterLast('.')}.${it.methodName}:${it.lineNumber}" } })
        val host = FrameLayout(ctx)
        host.addView(rv.apply(ctx, host))
        val d = ctx.resources.displayMetrics.density
        val w = (size.width.value * d).roundToInt()
        val h = (size.height.value * d).roundToInt()
        host.measure(View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY))
        host.layout(0, 0, w, h)
        return Drawn(host, w, h)
    }

    private fun all(v: View): List<View> = listOf(v) + ((v as? ViewGroup)?.let { g -> (0 until g.childCount).flatMap { all(g.getChildAt(it)) } } ?: emptyList())

    /**
     * The view a label is on, and the view that takes the press: Glance draws a clickable Box as a
     * clickable FrameLayout whose last child is an ImageView holding the ripple (it follows its
     * parent's pressed state).
     */
    private fun button(root: ViewGroup, label: String): Pair<View, View> {
        val v = all(root).firstOrNull { it.contentDescription?.toString() == label } ?: error("no $label in ${all(root).mapNotNull { it.contentDescription }}; tree: " + tree(root))
        val clickable = (listOf(v) + generateSequence(v.parent as? View) { it.parent as? View }).firstOrNull { it.hasOnClickListeners() || it.isClickable }
            ?: error("$label is not clickable; tree: " + tree(root))
        check(ripples(clickable).isNotEmpty()) { "$label has no ripple; tree: " + tree(root) }
        return v to clickable
    }

    /** The ripples a press on [v] shows: its own background / foreground, or an overlay child's image. */
    private fun ripples(v: View): List<Drawable> =
        listOfNotNull(v.background, v.foreground).filterIsInstance<RippleDrawable>() +
            ((v as? ViewGroup)?.let { g -> (0 until g.childCount).map { g.getChildAt(it) }.mapNotNull { (it as? android.widget.ImageView)?.drawable as? RippleDrawable } } ?: emptyList())

    private fun tree(v: View, depth: Int = 0): String =
        "  ".repeat(depth) + "${v.javaClass.simpleName}#${v.id} cd=${v.contentDescription} bg=${v.background?.javaClass?.simpleName} fg=${v.foreground?.javaClass?.simpleName} click=${v.hasOnClickListeners()} ${v.width}x${v.height}\n" +
            ((v as? ViewGroup)?.let { g -> (0 until g.childCount).joinToString("") { tree(g.getChildAt(it), depth + 1) } } ?: "")

    /**
     * Each button's highlight (the overlay ripple of its clickable view): its mask is round, so a
     * press can only light up the circle inside the button's bounds, never its corners; and from
     * Android 12 the button is also clipped to a circle (cornerRadius). Robolectric doesn't paint a
     * ripple's press animation, so the mask is drawn instead: exactly where the highlight can show.
     * 1.6.4's default highlight (selectableItemBackground) has a rectangular mask: corners lit.
     */
    private fun check(sizeName: String, size: DpSize, labels: List<String>) {
        val d = draw(size)
        for (label in labels) {
            val (_, clickable) = button(d.root, label)
            assertRound("$sizeName/$label", clickable)
            assertTrue("$sizeName/$label: not clipped to its outline (Android 12+)", clickable.clipToOutline)
        }
    }

    /** Where [clickable]'s highlight can show: its ripple's mask, drawn at the view's size. */
    private fun maskOf(what: String, clickable: View): Bitmap {
        val ripple = ripples(clickable).single() as RippleDrawable
        val mask = ripple.findDrawableByLayerId(android.R.id.mask) ?: error("$what: the highlight has no mask, so it fills its whole square")
        val bmp = Bitmap.createBitmap(clickable.width, clickable.height, Bitmap.Config.ARGB_8888)
        mask.setBounds(0, 0, clickable.width, clickable.height)
        mask.draw(Canvas(bmp))
        return bmp
    }

    private fun assertRound(what: String, clickable: View) {
        val bmp = maskOf(what, clickable)
        val w = bmp.width; val h = bmp.height
        for ((x, y) in listOf(1 to 1, w - 2 to 1, 1 to h - 2, w - 2 to h - 2)) {
            assertEquals("$what: the highlight reaches the corner ($x,$y)", 0, Color.alpha(bmp.getPixel(x, y)))
        }
        assertTrue("$what: the highlight doesn't cover the button's centre", Color.alpha(bmp.getPixel(w / 2, h / 2)) > 0)
        // Edge midpoints are inside the circle: it is as big as the button (the touch target).
        for ((x, y) in listOf(w / 2 to 2, w / 2 to h - 3, 2 to h / 2, w - 3 to h / 2)) {
            assertTrue("$what: the highlight is smaller than the button at ($x,$y)", Color.alpha(bmp.getPixel(x, y)) > 0)
        }
    }

    @Test fun wide() = check("wide", DpSize(320.dp, 80.dp), listOf("Previous", "Pause", "Next", "Unlike"))
    @Test fun large() = check("large", DpSize(320.dp, 190.dp), listOf("Previous", "Pause", "Next", "Unlike"))
    @Test fun small() = check("small", DpSize(150.dp, 150.dp), listOf("Pause"))

    /** Small: the cover's tap area highlights inside the card's rounded corners (22 dp), not a square. */
    @Test fun smallCoverKeepsTheCardCorners() {
        val d = draw(DpSize(150.dp, 150.dp))
        val (_, clickable) = button(d.root, "Cover")
        val bmp = maskOf("small/Cover", clickable)
        val w = bmp.width; val h = bmp.height
        for ((x, y) in listOf(1 to 1, w - 2 to 1, 1 to h - 2, w - 2 to h - 2)) assertEquals("corner ($x,$y) lit", 0, Color.alpha(bmp.getPixel(x, y)))
        val r = (22 * ctx.resources.displayMetrics.density).toInt()
        assertTrue("the card's edge isn't covered", Color.alpha(bmp.getPixel(w / 2, 1)) > 0 && Color.alpha(bmp.getPixel(r, r)) > 0)
    }
}
