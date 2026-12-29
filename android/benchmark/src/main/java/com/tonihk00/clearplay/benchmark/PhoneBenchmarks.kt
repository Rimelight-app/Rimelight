package com.tonihk00.clearplay.benchmark

import android.os.Bundle
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.Until
import com.tonihk00.clearplay.benchmark.Journeys.flingAlbums
import com.tonihk00.clearplay.benchmark.Journeys.setLiveBlur
import com.tonihk00.clearplay.benchmark.Smooth.dragQueueOnce
import com.tonihk00.clearplay.benchmark.Smooth.openAlbum
import com.tonihk00.clearplay.benchmark.Smooth.songMenuOnAlbum
import com.tonihk00.clearplay.benchmark.Smooth.songMenuOverPlayer
import com.tonihk00.clearplay.benchmark.Smooth.startBenchQueue
import com.tonihk00.clearplay.benchmark.Smooth.toLibrary
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Reuse the macrobenchmark inputs without the stock rule's wake-up, system dexopt
 * cancellation or unfiltered trace files. The paired host records rtest frames only.
 */
@RunWith(AndroidJUnit4::class)
class PhoneBenchmarks : UiAutomatorTestScope() {
    @Test fun journey() {
        try {
            JourneyGuard.arm()
            val test = arg("journey", "")
            when (arg("phase", "")) {
                "setup" -> when (test) {
                    "songMenuA", "menuTen" -> openAlbum("White Cover")
                    "songMenuB" -> openAlbum("Red Cover")
                    "songMenuPlayer", "dragQueue", "queueIdle", "dragQueueLoop" -> pausedQueue()
                    "flingBlurOn", "flingBlurOff", "albums" -> {
                        pausedQueue()
                        toLibrary()
                        setLiveBlur(test != "flingBlurOff")
                    }
                    "tabs", "tap", "libraryTabs", "continueTen" -> toLibrary()
                    in Scroll.names -> with(Scroll) { setup(test) }
                    in Open.names -> with(Open) { setup(test) }
                    in AlbumPages.names -> with(AlbumPages) { setup() }
                    in Lists.names -> with(Lists) { setup() }
                    in Menus.names -> with(Menus) { setup(test) }
                    in Life.names -> {
                        pausedQueue()
                        with(Life) { setup(test) }
                    }
                    else -> error("Unknown setup")
                }
                "measure" -> {
                    mark("start")
                    when (test) {
                        "songMenuA", "songMenuB" -> songMenuOnAlbum()
                        "songMenuPlayer" -> songMenuOverPlayer()
                        "dragQueue" -> dragQueueOnce()
                        "queueIdle" -> SystemClock.sleep(30_000)
                        "dragQueueLoop" -> {
                            val end = SystemClock.elapsedRealtime() + 180_000
                            do { dragQueueOnce() } while (SystemClock.elapsedRealtime() < end)
                        }
                        "flingBlurOn", "flingBlurOff", "albums" -> flingAlbums()
                        "tabs" -> dragTabs()
                        "tap" -> tapTabs()
                        "menuTen" -> repeat(10) { songMenuOnAlbum() }
                        "libraryTabs" -> libraryTabs()
                        "continueTen" -> {
                            // Rig controls offers. Never tap a handoff or a server action.
                            val pill = By.textStartsWith("Playing on Rimelight desktop")
                            repeat(10) {
                                check(device.wait(Until.hasObject(pill), 20_000))
                                check(device.wait(Until.gone(pill), 20_000))
                            }
                        }
                        in Scroll.names -> with(Scroll) { measure(test) { mark(it) } }
                        in Life.names -> with(Life) { measure(test, { mark(it) }) { report(it) } }
                        in Open.names -> with(Open) { measure(test, { mark(it) }) { report(it) } }
                        in AlbumPages.names -> with(AlbumPages) { measure(test) { mark(it) } }
                        in Lists.names -> with(Lists) { dragOnce() }
                        in Menus.names -> with(Menus) { measure(test) { mark(it) } }
                        else -> error("Unknown measurement")
                    }
                    mark("end")
                }
                else -> error("Host phase required")
            }
            JourneyGuard.before()
        } finally {
            JourneyGuard.disarm()
        }
    }

    private fun pausedQueue() {
        startBenchQueue()
        // The player publishes its new state asynchronously, even after UI idle.
        val play = By.pkg(JourneyGuard.APP).desc("Play")
        val pause = By.pkg(JourneyGuard.APP).desc("Pause")
        check(device.wait(Until.hasObject(play), 3_000))
        check(device.wait(Until.gone(pause), 3_000))
        check(device.hasObject(play) && device.hasObject(By.textStartsWith("Queue ·")))
    }

    private fun report(line: String) {
        instrumentation.sendStatus(2, Bundle().apply { putString("rimelight_life", line) })
    }

    private fun mark(name: String, time: Long = SystemClock.elapsedRealtimeNanos()) {
        instrumentation.sendStatus(2, Bundle().apply { putString("rimelight", "$name=$time") })
    }

    private fun tab(label: String) = fresh {
        device.findObjects(By.text(label)).single {
            it.applicationPackage == JourneyGuard.APP && it.visibleCenter.y > device.displayHeight * .85
        }.visibleCenter
    }

    private fun send(action: Int, x: Float, y: Float, start: Long): Long {
        JourneyGuard.touch(action)
        val now = SystemClock.uptimeMillis()
        val e = MotionEvent.obtain(if (action == MotionEvent.ACTION_DOWN) now else start, now, action, x, y, 0)
        e.source = InputDevice.SOURCE_TOUCHSCREEN
        try {
            // Synchronous injection can return after the first page frame has started.
            val issuedAt = SystemClock.elapsedRealtimeNanos()
            check(uiAutomation.injectInputEvent(e, true))
            if (action == MotionEvent.ACTION_UP) mark("released", issuedAt)
        } finally {
            e.recycle()
        }
        return now
    }

    private fun dragTabs() {
        val a = tab("Library")
        val b = tab("Settings")
        check(a.x < b.x)
        repeat(5) {
            val t = send(MotionEvent.ACTION_DOWN, a.x.toFloat(), a.y.toFloat(), 0)
            for (direction in 0..1) {
                val begin = SystemClock.uptimeMillis()
                do {
                    val f = ((SystemClock.uptimeMillis() - begin) / 800f).coerceIn(0f, 1f)
                    val x = a.x + (b.x - a.x) * if (direction == 0) f else 1 - f
                    send(MotionEvent.ACTION_MOVE, x, a.y.toFloat(), t)
                    SystemClock.sleep(8)
                } while (f < 1f)
            }
            send(MotionEvent.ACTION_UP, a.x.toFloat(), a.y.toFloat(), t)
            SystemClock.sleep(450)
        }
    }

    private fun tapTabs() {
        repeat(3) {
            for (label in listOf("Search", "Stats", "Settings", "Library")) {
                val point = tab(label)
                val down = send(MotionEvent.ACTION_DOWN, point.x.toFloat(), point.y.toFloat(), 0)
                SystemClock.sleep(65)
                send(MotionEvent.ACTION_UP, point.x.toFloat(), point.y.toFloat(), down)
                SystemClock.sleep(500)
                if (label == "Search") {
                    // Autofocus can obscure the entire dock. Verify the app search field
                    // before dismissing the keyboard, then require Search to remain open.
                    val field = By.pkg(JourneyGuard.APP).clazz("android.widget.EditText")
                    val stats = By.pkg(JourneyGuard.APP).text("Stats")
                    check(device.wait(Until.hasObject(field), 2_000))
                    if (!device.hasObject(stats)) {
                        device.checkedBack()
                        check(device.wait(Until.hasObject(stats), 2_000))
                        check(device.hasObject(field))
                    }
                }
            }
        }
    }

    private fun libraryTabs() {
        val d = device
        val names = listOf("Albums", "Artists", "Songs", "Playlists", "Favourites", "Genres", "Downloads")
        for (label in names + listOf("Albums")) {
            fun find() = fresh { d.findObjects(By.text(libraryName(label))).firstOrNull {
                it.applicationPackage == JourneyGuard.APP && it.visibleCenter.y < d.displayHeight * .25 &&
                    it.visibleBounds.width() > 80
            } }
            var tries = 0
            while (find() == null && tries++ < 4) {
                val row = fresh { d.findObjects(By.scrollable(true)).first { it.visibleBounds.height() < d.displayHeight / 5 } }
                val b = row.visibleBounds
                val left = b.left + b.width() / 4
                val right = b.right - b.width() / 4
                val backwards = label == "Albums"
                JourneyGuard.before(row)
                check(d.swipe(if (backwards) left else right, b.centerY(), if (backwards) right else left, b.centerY(), 36))
                SystemClock.sleep(400)
            }
            checkNotNull(find()).checkedClick()
            SystemClock.sleep(600)
        }
    }
}
