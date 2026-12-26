package com.tonihk00.clearplay.benchmark

import android.graphics.Rect
import android.os.Build
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiAutomatorTestScope
import com.tonihk00.clearplay.benchmark.Journeys.fail
import com.tonihk00.clearplay.benchmark.Scroll.libraryTab
import com.tonihk00.clearplay.benchmark.Scroll.target

/**
 * 1.8.0: an album opened from its tile and left again, five times, one journey for each way out. The same finger for
 * both album motions, so they can be compared.
 *  - albumOpen: opened; left with the Back key, which isn't looked at
 *  - albumArrow: left by the page's back arrow
 *  - albumSwipe: left by a back swipe from the edge, let go half-way
 *  - albumPull: left by pulling the page down, let go well past the point where it goes back
 * Marks: "open" / "leave" (the finger that begins it comes down), "release" (it lifts after a swipe or a pull) and "rest",
 * [MOVE_MS] later. Nothing reads the screen in between: that would make the app work while its frames are counted.
 */
internal object AlbumPages {
    val names = setOf("albumOpen", "albumArrow", "albumSwipe", "albumPull")

    private const val APP = JourneyGuard.APP
    private const val MOVE_MS = 900L

    fun UiAutomatorTestScope.setup() {
        // Still there from the journey before: nothing to look for.
        if (onAlbum() || tiles().size < 4) libraryTab("Albums")
        device.waitForIdle()
        SystemClock.sleep(1_000)
    }

    fun UiAutomatorTestScope.measure(test: String, mark: (String) -> Unit) {
        SystemClock.sleep(1_000)
        val w = device.displayWidth
        val h = device.displayHeight
        repeat(5) { i ->
            val tile = tiles().let { if (it.isEmpty()) fail("No albums") else it[i % it.size] }
            mark("open")
            Finger(tile.centerX(), tile.centerY()).run { rest(60); up() }
            SystemClock.sleep(MOVE_MS)
            mark("rest")
            if (!becomes(open = true)) fail("Album $i didn't open")
            when (test) {
                "albumOpen" -> {
                    // (Its answer says whether the screen changed within a second; whether the page closed is checked below.)
                    JourneyGuard.before()
                    device.pressBack()
                }
                "albumArrow" -> {
                    val b = fresh { device.findObject(By.pkg(APP).desc("Back"))?.visibleBounds ?: fail("No back arrow") }
                    mark("leave")
                    Finger(b.centerX(), b.centerY()).run { rest(60); up() }
                }
                "albumSwipe" -> {
                    mark("leave")
                    Finger(1, h / 2).run { move(w / 2, h / 2, 400); mark("release"); up() }
                }
                "albumPull" -> {
                    mark("leave")
                    Finger(w / 2, h * 2 / 5).run { move(w / 2, h * 7 / 10, 500); mark("release"); up() }
                }
                else -> error("Unknown album journey")
            }
            SystemClock.sleep(MOVE_MS)
            mark("rest")
            if (!becomes(open = false)) fail("Album $i didn't close")
            SystemClock.sleep(300)
        }
    }

    /** UiAutomation's copy of the screen lags behind a page that just moved, so it is read anew. */
    private fun UiAutomatorTestScope.onAlbum(): Boolean {
        if (Build.VERSION.SDK_INT >= 34) instrumentation.uiAutomation.clearCache()
        return device.hasObject(By.pkg(APP).text("ALBUM"))
    }

    private fun UiAutomatorTestScope.becomes(open: Boolean): Boolean {
        val end = SystemClock.elapsedRealtime() + 4_000
        while (onAlbum() != open) {
            if (SystemClock.elapsedRealtime() > end) return false
            SystemClock.sleep(50)
        }
        return true
    }

    /** The whole tiles on screen, clear of the mini player and the tab bar. */
    private fun UiAutomatorTestScope.tiles(): List<Rect> = fresh {
        val list = target().visibleBounds
        device.findObjects(By.pkg(APP).clickable(true)).map { it.visibleBounds }
            .filter { it.top >= list.top && it.centerY() < device.displayHeight * .72 && it.width() in list.width() / 3..list.width() * 2 / 3 && it.height() > 80 }
            .sortedWith(compareBy({ it.top }, { it.left }))
    }

    /** Checked before it comes down, not after: a slow answer turns a tap into a long press and lets a swipe stand still. */
    private class Finger(private var x: Int, private var y: Int) {
        private val ui = InstrumentationRegistry.getInstrumentation().uiAutomation
        private val downAt: Long

        init {
            JourneyGuard.before()
            downAt = SystemClock.uptimeMillis()
            send(MotionEvent.ACTION_DOWN)
        }

        private fun send(action: Int) {
            val e = MotionEvent.obtain(downAt, SystemClock.uptimeMillis(), action, x.toFloat(), y.toFloat(), 0)
            e.source = InputDevice.SOURCE_TOUCHSCREEN
            try { check(ui.injectInputEvent(e, true)) } finally { e.recycle() }
        }

        /** To [toX], [toY] in [ms], an event every 8 ms, and still moving at the end, as a real one. */
        fun move(toX: Int, toY: Int, ms: Long) {
            val fromX = x
            val fromY = y
            val start = SystemClock.uptimeMillis()
            do {
                val t = ((SystemClock.uptimeMillis() - start).toFloat() / ms).coerceAtMost(1f)
                x = (fromX + (toX - fromX) * t).toInt()
                y = (fromY + (toY - fromY) * t).toInt()
                send(MotionEvent.ACTION_MOVE)
                if (t < 1f) SystemClock.sleep(8)
            } while (t < 1f)
        }

        fun rest(ms: Long) = SystemClock.sleep(ms)

        fun up() = send(MotionEvent.ACTION_UP)
    }
}
