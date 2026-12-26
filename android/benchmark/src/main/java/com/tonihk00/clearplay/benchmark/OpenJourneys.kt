package com.tonihk00.clearplay.benchmark

import android.os.Build
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.Until
import com.tonihk00.clearplay.benchmark.Journeys.fail
import com.tonihk00.clearplay.benchmark.Scroll.bottomTab
import com.tonihk00.clearplay.benchmark.Scroll.gestures
import com.tonihk00.clearplay.benchmark.Scroll.libraryTab
import com.tonihk00.clearplay.benchmark.Scroll.strokes
import com.tonihk00.clearplay.benchmark.Scroll.target
import com.tonihk00.clearplay.benchmark.Smooth.openAlbum
import com.tonihk00.clearplay.benchmark.Smooth.toLibrary

/**
 * 1.8.0 journeys: how long a page takes to have its content, and what a song change, a lost connection
 * and a download cost. Texts and descriptions only, so the same APK measures 1.7.3 and 1.8.0.
 *  - openAlbum / openArtist / openPlaylist: five pages opened from their list. "tap" is sent just before
 *    the tap, "content" when the page's songs (an artist: the page) can be read on screen.
 *  - searchType: "cold harbour" (or the argument query) typed one letter at a time; "letter" before each, "shown" when the results changed
 *  - songChange12 / 600 / 10000: ten times Next in the mini player ("change"), on a paused queue of that length
 *  - connectionDrop: the host takes the server away at "drop" and gives it back at "restore", 10 s later.
 *    An album is opened in between; then 30 s are watched. Reports whether Albums kept its place.
 *  - downloadWhileScrolling: a 500-song album is downloaded while its page scrolls; removed again at "cleanup"
 *  - playInBackground: ten minutes of the 600-song queue (muted) behind the launcher; the app's CPU time per minute
 * Every wait reads the accessibility tree directly: UiDevice's own waits for a quiet screen first, which
 * would hide the time a page needs behind its slide.
 */
internal object Open {
    val names = setOf(
        "openAlbum", "openArtist", "openPlaylist", "searchType", "songChange12", "songChange600", "songChange10000",
        "connectionDrop", "downloadWhileScrolling", "playInBackground",
    )

    private val query get() = arg("query", "cold harbour").also { check(Regex("[a-z ]{1,20}").matches(it)) }
    private const val APP = JourneyGuard.APP
    private val ANY_TEXT = java.util.regex.Pattern.compile(".+")

    fun UiAutomatorTestScope.setup(test: String) {
        when (test) {
            "openAlbum" -> libraryTab("Albums")
            "openArtist" -> libraryTab("Artists")
            "openPlaylist" -> libraryTab("Playlists")
            "searchType" -> {
                toLibrary()
                // A second tap leaves an album that an earlier journey opened there.
                for (attempt in 0 until 3) {
                    bottomTab("Search").checkedClick()
                    if (device.wait(Until.hasObject(By.clazz("android.widget.EditText")), 6_000) == true) break
                }
                field().checkedText("")
            }
            "songChange12", "songChange600", "songChange10000", "playInBackground" -> {
                libraryTab("Playlists")
                val name = "A Queue ${if (test == "playInBackground") "600" else test.removePrefix("songChange")}"
                (device.wait(Until.findObject(By.pkg(APP).text(name)), 10_000) ?: fail("No $name")).checkedClick()
                (device.wait(Until.findObject(By.pkg(APP).text("Play")), 30_000) ?: fail("$name didn't open")).checkedClick()
                if (device.wait(Until.hasObject(By.pkg(APP).desc("Next")), 30_000) != true) fail("Nothing plays")
                device.wait(Until.findObject(By.pkg(APP).desc("Pause")), 5_000)?.checkedClick()
                toLibrary()
            }
            "connectionDrop" -> {
                libraryTab("Albums")
                strokes(2)
            }
            "downloadWhileScrolling" -> {
                openAlbum("Big Album")
                if (!device.hasObject(By.pkg(APP).desc("Download"))) fail("Big Album can't be downloaded now")
            }
            else -> error("Unknown open setup")
        }
        device.waitForIdle()
        SystemClock.sleep(1_000)
    }

    fun UiAutomatorTestScope.measure(test: String, mark: (String) -> Unit, report: (String) -> Unit) {
        when (test) {
            "openAlbum" -> pages(mark, report) { songsShow("ALBUM") }
            "openArtist" -> pages(mark, report) { shows("ARTIST") }
            "openPlaylist" -> pages(mark, report) { songsShow("PLAYLIST") }
            "searchType" -> type(mark, report)
            "songChange12", "songChange600", "songChange10000" -> repeat(10) {
                val next = fresh { device.findObject(By.pkg(APP).desc("Next")) ?: fail("No mini player") }
                mark("change")
                next.checkedClick()
                SystemClock.sleep(1_200)
            }
            "connectionDrop" -> drop(mark, report)
            "playInBackground" -> background(mark, report)
            "downloadWhileScrolling" -> {
                mark("download")
                (device.findObject(By.pkg(APP).desc("Download")) ?: fail("No Download")).checkedClick()
                gestures(mark)
                mark("cleanup")
                // Opened again, not flung up: a pull down on a page that is at its top closes it.
                openAlbum("Big Album")
                (device.wait(Until.findObject(By.pkg(APP).desc("Remove download")), 120_000) ?: fail("Download didn't finish")).checkedClick()
                if (device.wait(Until.hasObject(By.pkg(APP).desc("Download")), 20_000) != true) fail("Download not removed")
            }
            else -> error("Unknown open measurement")
        }
    }

    private fun UiAutomatorTestScope.field() = device.findObject(By.pkg(APP).clazz("android.widget.EditText")) ?: fail("No search field")

    // ---------------------------------------------------------------- reading the screen

    /** The app's nodes as they are now; UiAutomation's cache lags behind a page that is still sliding in. */
    private fun nodes(): List<Pair<String, String>> {
        val ui = InstrumentationRegistry.getInstrumentation().uiAutomation
        if (Build.VERSION.SDK_INT >= 34) ui.clearCache()
        val root = ui.rootInActiveWindow ?: return emptyList()
        if (root.packageName != APP) return emptyList()
        val out = ArrayList<Pair<String, String>>()
        fun walk(n: AccessibilityNodeInfo, depth: Int) {
            if (n.isVisibleToUser && n.className != "android.widget.EditText") {
                val text = n.text ?: ""
                val desc = n.contentDescription ?: ""
                if (text.isNotEmpty() || desc.isNotEmpty()) out += text.toString() to desc.toString()
            }
            if (depth < 60) for (i in 0 until n.childCount) n.getChild(i)?.let { walk(it, depth + 1) }
        }
        walk(root, 0)
        return out
    }

    private fun shows(label: String) = nodes().any { it.first == label }

    /** The page's label and at least one of its song rows (each has a More button). */
    private fun songsShow(label: String) = nodes().let { ns -> ns.any { it.first == label } && ns.any { it.second == "More" } }

    /** Waits for [ready] as finely as reading the screen allows; milliseconds, or -1. */
    private fun until(timeoutMs: Long, ready: () -> Boolean): Long {
        val start = SystemClock.elapsedRealtime()
        while (SystemClock.elapsedRealtime() - start < timeoutMs) {
            if (ready()) return SystemClock.elapsedRealtime() - start
            SystemClock.sleep(4)
        }
        return -1
    }

    // ---------------------------------------------------------------- journeys

    /** Opens five entries of the list on screen, one after the other (from the first again if fewer show), each until [ready]. */
    private fun UiAutomatorTestScope.pages(mark: (String) -> Unit, report: (String) -> Unit, ready: () -> Boolean) {
        SystemClock.sleep(1_000)
        repeat(5) { i ->
            val b = fresh {
                val list = target().visibleBounds
                // ("New playlist" stands above the playlists since 1.8.0 and opens a sheet, no page.)
                device.findObjects(By.pkg(APP).clickable(true))
                    .filter { !it.hasObject(By.text("New playlist")) && it.text != "New playlist" }
                    .map { it.visibleBounds }
                    .filter { it.top >= list.top && it.centerY() < device.displayHeight * .72 && it.width() > list.width() / 3 && it.height() > 80 }
                    .sortedWith(compareBy({ it.top }, { it.left }))
                    .let { if (it.isEmpty()) fail("No entries") else it[i % it.size] }
            }
            mark("tap")
            device.checkedClick(b.centerX(), b.centerY())
            val ms = until(20_000, ready)
            if (ms < 0) fail("Page $i has no content")
            mark("content")
            report("page=$i,contentMs=$ms")
            device.waitForIdle()
            SystemClock.sleep(700)
            device.checkedBack()
            device.waitForIdle()
            SystemClock.sleep(900)
        }
    }

    private fun UiAutomatorTestScope.type(mark: (String) -> Unit, report: (String) -> Unit) {
        SystemClock.sleep(1_000)
        val field = field()
        val query = query
        for (n in 1..query.length) {
            if (query[n - 1] == ' ') continue
            val before = nodes()
            mark("letter")
            field.checkedText(query.take(n))
            // The same results for a longer word are no news: that letter counts as "same".
            val ms = until(3_000) { nodes().let { it.isNotEmpty() && it != before } }
            mark("shown")
            report("letters=$n,resultMs=${if (ms < 0) "same" else ms.toString()}")
            SystemClock.sleep(600)
        }
        field.checkedText("")
        SystemClock.sleep(500)
        // The keyboard hides the tab bar, also from the next journey.
        if (device.findObject(By.text("Library")) == null) device.checkedBack()
        if (device.wait(Until.hasObject(By.text("Library")), 5_000) != true) fail("The keyboard didn't close")
    }

    /** Milliseconds of CPU the app has used so far, all threads (the kernel counts in steps of 10). */
    private fun UiAutomatorTestScope.cpuMs(pid: String): Long {
        val stat = device.executeShellCommand("cat /proc/$pid/stat").substringAfterLast(')').trim().split(' ')
        return (stat[11].toLong() + stat[12].toLong()) * 10
    }

    /** Nothing is touched while the launcher shows, and the app only comes back if it still does. */
    private fun UiAutomatorTestScope.background(mark: (String) -> Unit, report: (String) -> Unit) {
        (device.findObject(By.pkg(APP).desc("Play")) ?: fail("Nothing to play")).checkedClick()
        if (device.wait(Until.hasObject(By.pkg(APP).desc("Pause")), 10_000) != true) fail("It doesn't play")
        val pid = device.executeShellCommand("pidof $APP").trim()
        check(Regex("[0-9]+").matches(pid)) { "No process" }
        JourneyGuard.before()
        device.pressHome()
        mark("background")
        SystemClock.sleep(60_000) // what the way out of the app still does isn't meant
        var at = SystemClock.elapsedRealtime()
        var last = cpuMs(pid)
        repeat(10) { minute ->
            at += 60_000
            SystemClock.sleep(at - SystemClock.elapsedRealtime())
            val now = cpuMs(pid)
            report("minute=${minute + 1},cpuMs=${now - last}")
            last = now
        }
        check(JourneyGuard.launcherShows()) { "Another app is in front" }
        device.executeShellCommand("am start -n $APP/com.tonihk00.clearplay.MainActivity")
        val pause = device.wait(Until.findObject(By.pkg(APP).desc("Pause")), 10_000) ?: fail("It stopped playing")
        mark("foreground")
        pause.checkedClick()
        if (device.wait(Until.hasObject(By.pkg(APP).desc("Play")), 5_000) != true) fail("It doesn't pause")
    }

    /** The album names on screen, top to bottom. */
    private fun UiAutomatorTestScope.tiles() = fresh {
        val h = device.displayHeight
        device.findObjects(By.pkg(APP).clickable(true)).filter { it.visibleBounds.top > h * .2 && it.visibleBounds.bottom < h * .8 && it.childCount > 0 }
            .mapNotNull { t -> t.findObjects(By.text(ANY_TEXT)).firstOrNull()?.text }.take(4)
    }

    private fun UiAutomatorTestScope.drop(mark: (String) -> Unit, report: (String) -> Unit) {
        SystemClock.sleep(1_000)
        val before = tiles()
        check(before.isNotEmpty()) { "No albums on screen" }
        val tile = fresh { device.findObject(By.pkg(APP).text(before.last())) ?: fail("No album to open") }
        mark("drop")
        val dropped = SystemClock.elapsedRealtime()
        SystemClock.sleep(1_500)
        tile.checkedClick()
        SystemClock.sleep(4_000)
        report("albumWithoutServer=${if (songsShow("ALBUM")) "shown" else "not shown"}")
        device.checkedBack()
        SystemClock.sleep((10_000 - (SystemClock.elapsedRealtime() - dropped)).coerceAtLeast(0))
        report("whileAway=${if (tiles() == before) "same place" else "changed"}")
        mark("restore")
        // 1.7.3 asks the server again every 20 s while offline.
        var changes = 0
        var last = tiles()
        val end = SystemClock.elapsedRealtime() + 30_000
        while (SystemClock.elapsedRealtime() < end) {
            val now = tiles()
            if (now != last) { changes++; last = now }
            SystemClock.sleep(500)
        }
        report("after=${if (last == before) "same place" else "changed"},changes=$changes")
    }
}
