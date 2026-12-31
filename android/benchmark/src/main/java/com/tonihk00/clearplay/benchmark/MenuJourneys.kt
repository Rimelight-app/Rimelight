package com.tonihk00.clearplay.benchmark

import android.os.SystemClock
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Direction
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.Until
import com.tonihk00.clearplay.benchmark.Journeys.fail
import com.tonihk00.clearplay.benchmark.Scroll.libraryTab
import com.tonihk00.clearplay.benchmark.Scroll.settingsTop
import com.tonihk00.clearplay.benchmark.Scroll.target
import java.util.regex.Pattern

/**
 * 1.8.1: Settings' pages and the small menus, each opened and closed five times over a song in the mini player.
 *  - menuPage: the "Live covers" page and Back (in 1.8.0 it opened from the one long page)
 *  - menuDoor: Settings, its "Appearance" page and Back (since 1.8.1)
 *  - menuSleep: the sleep timer from Settings
 *  - menuValue: the quality sheet (since 1.8.1; before, its values stood on the page)
 *  - menuSort: the Albums tab's order: the sheet, another order, and back to the first one (since 1.8.1)
 * Marks: "open" and "back" before each tap; nothing reads the screen until the motion is over.
 */
internal object Menus {
    val names = setOf("menuPage", "menuDoor", "menuSleep", "menuValue", "menuSort")

    private const val MOVE_MS = 900L
    private fun name(text: String) = By.pkg(JourneyGuard.APP).text(text)

    fun UiAutomatorTestScope.setup(test: String) {
        if (test == "menuSort") libraryTab("Albums") else {
            settingsHome()
            val page = when (test) { "menuPage" -> "Appearance"; "menuSleep" -> "Playback"; "menuValue" -> "Streaming and downloads"; else -> null }
            // (1.8.0 has no such rows: everything is on this page.)
            if (page != null) device.findObject(name(page))?.let { it.checkedClick(); SystemClock.sleep(1_200) }
            val row = row(test)
            var tries = 0
            while (device.findObject(name(row)).let { it == null || it.visibleBounds.bottom > device.displayHeight * .7 } && tries++ < 20) target().checkedStepDown(device.displayHeight)
        }
        device.waitForIdle()
        SystemClock.sleep(1_000)
    }

    private fun row(test: String) = when (test) { "menuPage" -> "Live covers"; "menuDoor" -> "Appearance"; "menuSleep" -> "Sleep timer"; else -> "On Wi-Fi" }

    fun UiAutomatorTestScope.measure(test: String, mark: (String) -> Unit) {
        SystemClock.sleep(1_000)
        if (test == "menuSort") return sort(mark)
        val at = fresh { (device.findObject(name(row(test))) ?: fail("No ${row(test)}")).visibleCenter }
        // What only shows while it is open.
        val open = By.pkg(JourneyGuard.APP).text(when (test) {
            "menuPage" -> Pattern.compile("Album page"); "menuDoor" -> Pattern.compile("Live glass blur")
            // (1.8.0; since 1.8.1 its buttons only have TalkBack's names.)
            "menuSleep" -> Pattern.compile("End of this song|Pauses the music by itself")
            else -> Pattern.compile("320 kbps")
        })
        repeat(5) { i ->
            mark("open")
            device.checkedClick(at.x, at.y)
            SystemClock.sleep(MOVE_MS)
            if (device.wait(Until.hasObject(open), 3_000) != true) fail("$test $i didn't open")
            mark("back")
            device.checkedBack()
            SystemClock.sleep(MOVE_MS)
            if (device.wait(Until.gone(open), 3_000) != true) fail("$test $i didn't close")
        }
    }

    /** Settings' first page: the tab comes back to the page it was left on. */
    private fun UiAutomatorTestScope.settingsHome() {
        settingsTop()
        var tries = 0
        while (device.hasObject(By.pkg(JourneyGuard.APP).desc("Back")) && tries++ < 3) { device.checkedBack(); SystemClock.sleep(1_000) }
    }

    /** For the Baseline Profile: every page of Settings, every small menu and the albums in another order. Needs a song in the player. */
    fun UiAutomatorTestScope.everything() {
        settingsTop()
        for (page in listOf("Server", "Playback", "Streaming and downloads", "Appearance", "Storage and backup")) {
            (device.wait(Until.findObject(name(page)), 5_000) ?: fail("No $page")).checkedClick()
            SystemClock.sleep(1_200)
            device.checkedBack()
            SystemClock.sleep(1_000)
        }
        history()
        for (test in listOf("menuSleep", "menuValue")) { setup(test); measure(test) {} }
        setup("menuSort")
        measure("menuSort") {}
        with(Smooth) { openQueue() }
        (device.findObject(By.pkg(JourneyGuard.APP).desc("Queue menu")) ?: fail("No queue menu")).checkedClick()
        SystemClock.sleep(1_200)
        repeat(3) { device.checkedBack(); SystemClock.sleep(1_000) }
    }

    /** The version history: down and up again. */
    private fun UiAutomatorTestScope.history() {
        settingsHome()
        var tries = 0
        while (device.findObject(name("Version history")).let { it == null || it.visibleBounds.bottom > device.displayHeight * .77 } && tries++ < 8) target().checkedStepDown(device.displayHeight)
        fresh { device.findObject(name("Version history")) ?: fail("No Version history") }.checkedClick()
        SystemClock.sleep(1_200)
        for (d in listOf(Direction.DOWN, Direction.DOWN, Direction.UP)) { target().checkedScroll(d, 0.8f); SystemClock.sleep(600) }
        device.checkedBack()
        SystemClock.sleep(1_000)
    }

    private fun UiAutomatorTestScope.sort(mark: (String) -> Unit) {
        val button = fresh { (device.findObject(By.pkg(JourneyGuard.APP).desc("Sort albums")) ?: fail("No order button")).visibleCenter }
        for (order in listOf("Year, newest first", "Most played", "Name")) {
            mark("open")
            device.checkedClick(button.x, button.y)
            SystemClock.sleep(MOVE_MS)
            val row = device.wait(Until.findObject(name(order)), 3_000) ?: fail("No $order")
            mark("order")
            row.checkedClick()
            SystemClock.sleep(1_500)
        }
    }
}
