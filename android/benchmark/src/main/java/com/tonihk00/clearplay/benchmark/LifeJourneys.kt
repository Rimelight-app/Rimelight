package com.tonihk00.clearplay.benchmark

import android.os.SystemClock
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.Until
import com.tonihk00.clearplay.benchmark.Journeys.fail
import com.tonihk00.clearplay.benchmark.Scroll.bottomTab
import com.tonihk00.clearplay.benchmark.Scroll.gestures
import com.tonihk00.clearplay.benchmark.Scroll.libraryTab
import com.tonihk00.clearplay.benchmark.Scroll.settingsTop
import com.tonihk00.clearplay.benchmark.Scroll.strokes
import com.tonihk00.clearplay.benchmark.Scroll.tabTop
import com.tonihk00.clearplay.benchmark.Scroll.tabsLoop
import com.tonihk00.clearplay.benchmark.Smooth.albumFromQueueMenu
import com.tonihk00.clearplay.benchmark.Smooth.openQueue
import com.tonihk00.clearplay.benchmark.Smooth.toLibrary

/**
 * 1.7.0 lifecycle journeys: what earlier screens leave behind. The app is not restarted between
 * setup and measurement (the host restarts it, or not, to compare a clean launch with a long
 * session). Every journey needs the paused benchmark queue (the mini player shows), set up by
 * PhoneBenchmarks before [setup].
 *  - lifeAlbumViaPlayer: three times the full player, its queue, a song's menu, "Go to album",
 *    a short scroll of the album page, Back
 *  - lifePlayerTen: the full player opened from the mini player and closed, ten times
 *  - lifeSwitchAfter / lifeSwitchClean: tab switching, then the Settings scroll, after the album
 *    and player interactions above (After) or straight after the queue was set up (Clean)
 *  - lifeCycle: one mixed navigation cycle (every tab, an album, the player, its queue, "Go to
 *    album"); lifeLong: four cycles. Each cycle reports the graphics memory and gfxinfo's frame
 *    summary for that cycle, and lifeLong fails when graphics memory or slow frames grow.
 */
internal object Life {
    val names = setOf("lifeAlbumViaPlayer", "lifePlayerTen", "lifeSwitchAfter", "lifeSwitchClean", "lifeCycle", "lifeLong")

    private const val TARGET = JourneyGuard.APP

    fun UiAutomatorTestScope.setup(test: String) {
        when (test) {
            "lifeSwitchAfter" -> {
                openQueue()
                albumFromQueueMenu()
                device.checkedBack()
                device.waitForIdle()
                repeat(3) { playerOnce() }
                toLibrary()
            }
            else -> toLibrary()
        }
        device.waitForIdle()
        SystemClock.sleep(1_000)
    }

    fun UiAutomatorTestScope.measure(test: String, mark: (String) -> Unit, report: (String) -> Unit) {
        when (test) {
            "lifeAlbumViaPlayer" -> repeat(3) {
                mark("open")
                openQueue()
                albumFromQueueMenu()
                mark("album")
                strokes(4)
                backFromAlbum()
            }
            "lifePlayerTen" -> repeat(10) {
                mark("player")
                playerOnce()
            }
            "lifeSwitchAfter", "lifeSwitchClean" -> {
                tabsLoop(mark)
                settingsTop()
                if (scrolls()) gestures(mark)
            }
            "lifeCycle" -> cycle(0, mark, report)
            "lifeLong" -> {
                val cycles = (0 until 4).map { cycle(it, mark, report) }
                // After the first cycle (caches, glass layers and pages warm), nothing may keep growing.
                val first = cycles[0]
                val last = cycles.last()
                check(last.graphicsKb - first.graphicsKb < 24 * 1024) { "Graphics memory grew: $first -> $last" }
                check(last.gpuBytes - first.gpuBytes < 24L * 1024 * 1024) { "GPU memory grew: $first -> $last" }
                check(last.p90 <= maxOf(first.p90 * 3 / 2, first.p90 + 4)) { "Frames slowed down: $first -> $last" }
            }
            else -> error("Unknown life measurement")
        }
    }

    /** Since 1.8.1 the first Settings page is short and may fit on the screen. */
    private fun UiAutomatorTestScope.scrolls() = device.hasObject(By.pkg(TARGET).scrollable(true))

    /** The mini player → the full player → Back. */
    private fun UiAutomatorTestScope.playerOnce() {
        val d = device
        val y = fresh { (d.findObject(By.pkg(TARGET).desc("Next")) ?: fail("No mini player")).visibleCenter.y }
        d.checkedClick(d.displayWidth / 3, y)
        if (d.wait(Until.hasObject(By.pkg(TARGET).desc("Lyrics")), 10_000) != true) fail("Full player didn't open")
        SystemClock.sleep(700)
        d.checkedBack()
        if (d.wait(Until.gone(By.pkg(TARGET).desc("Lyrics")), 5_000) != true) fail("Full player didn't close")
        d.waitForIdle()
        SystemClock.sleep(500)
    }

    private fun UiAutomatorTestScope.backFromAlbum() {
        val d = device
        d.checkedBack()
        if (d.wait(Until.gone(By.pkg(TARGET).text("ALBUM")), 5_000) != true) fail("Album page didn't close")
        d.waitForIdle()
        SystemClock.sleep(500)
    }

    data class Sample(val cycle: Int, val gpuBytes: Long, val graphicsKb: Int, val pssKb: Int, val frames: Int, val janky: Int, val p90: Int, val p99: Int)

    /** One mixed cycle, about 70 s; each step is marked. Ends on the Library tab. */
    private fun UiAutomatorTestScope.cycle(i: Int, mark: (String) -> Unit, report: (String) -> Unit): Sample {
        device.executeShellCommand("dumpsys gfxinfo $TARGET reset")
        mark("settings")
        settingsTop()
        if (scrolls()) strokes(4)
        mark("albums")
        libraryTab("Albums")
        strokes(4)
        mark("viaPlayer")
        openQueue()
        strokes(2)
        albumFromQueueMenu()
        strokes(3)
        backFromAlbum()
        mark("player")
        repeat(2) { playerOnce() }
        mark("stats")
        tabTop("Stats")
        strokes(4)
        mark("search")
        bottomTab("Search").checkedClick()
        SystemClock.sleep(1_200)
        if (device.findObject(By.pkg(TARGET).text("Stats")) == null) device.checkedBack() // the keyboard
        SystemClock.sleep(500)
        mark("tabs")
        for (label in listOf("Settings", "Library", "Stats", "Library")) {
            bottomTab(label).checkedClick()
            SystemClock.sleep(700)
        }
        toLibrary()
        SystemClock.sleep(1_500)
        val s = sample(i)
        report("cycle=${s.cycle},gpu=${s.gpuBytes},graphicsKb=${s.graphicsKb},pssKb=${s.pssKb},frames=${s.frames},janky=${s.janky},p90=${s.p90},p99=${s.p99}")
        return s
    }

    private fun UiAutomatorTestScope.sample(i: Int): Sample {
        val gfx = device.executeShellCommand("dumpsys gfxinfo $TARGET")
        val mem = device.executeShellCommand("dumpsys meminfo $TARGET")
        fun num(text: String, re: String) = Regex(re).find(text)?.groupValues?.get(1)?.toLongOrNull() ?: -1L
        return Sample(
            cycle = i,
            gpuBytes = num(gfx, """Total GPU memory usage:\s+(\d+) bytes"""),
            graphicsKb = num(mem, """\n\s*Graphics:\s+(\d+)""").toInt(),
            pssKb = num(mem, """TOTAL PSS:\s+(\d+)""").toInt(),
            frames = num(gfx, """Total frames rendered: (\d+)""").toInt(),
            janky = num(gfx, """Janky frames: (\d+)""").toInt(),
            p90 = num(gfx, """\n90th percentile: (\d+)ms""").toInt(),
            p99 = num(gfx, """\n99th percentile: (\d+)ms""").toInt(),
        )
    }
}
