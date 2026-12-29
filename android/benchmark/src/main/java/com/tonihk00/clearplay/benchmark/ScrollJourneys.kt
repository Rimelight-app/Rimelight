package com.tonihk00.clearplay.benchmark

import android.graphics.Rect
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Direction
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.Until
import com.tonihk00.clearplay.benchmark.Journeys.fail
import com.tonihk00.clearplay.benchmark.Smooth.openAlbum
import com.tonihk00.clearplay.benchmark.Smooth.openQueue
import com.tonihk00.clearplay.benchmark.Smooth.toLibrary

/**
 * 1.7.0 scrolling journeys: the same scripted finger on every scrollable surface, so 1.6.7 Glass,
 * 1.7.0 Glass and 1.7.0 Liquid Glass are measured with identical input (texts and descriptions
 * only, as in [Smooth]). Each measurement sends a host marker at every phase boundary:
 *  - idle: 2 s still, then one drag that starts the first frame after idle
 *  - slow: slow continuous drags (1.5 s each), down then up, no fling
 *  - normal: four 220 ms swipes that fling a little (two down, two up)
 *  - fling: four fast 70 ms flings, each left to settle (two down, two up)
 *  - reverse: eight short swipes in alternating directions, 150 ms apart
 *  - settle: the last fling settling
 * 1.7.3 adds what the Albums report named and the list above misses, on the Albums grid only:
 *  - Zigzag: one finger that never lifts, up and down for 12 s (every change of direction is under it)
 *  - Catch: a fling stopped by a new finger, which then drags the other way
 *  - Hold: a finger that rests before it drags (shorter than a long press, longer than the page's own hold)
 *  - Dock: a drag right after a tap on the tab bar
 *  - Cold: rows not seen before, then the same rows again
 *  - Long: three minutes of swipes, one marker a minute
 * The loop journeys swipe for 30 s instead. Each finger goes down and moves at once (no hold),
 * so no row sees a long press.
 */
internal object Scroll {
    /** journey to where it scrolls; "Loop" journeys swipe for 30 s. */
    val names = setOf(
        "scrollSettings", "scrollSettingsLoop", "scrollSettingsPlaying", "scrollLiveCovers", "scrollAppIcon",
        "scrollAlbums", "scrollAlbumsLoop", "scrollArtists", "scrollSongs", "scrollPlaylists",
        "scrollFavorites", "scrollGenres", "scrollAlbumDetail", "scrollArtistDetail", "scrollPlaylistDetail",
        "scrollSearch", "scrollStats", "scrollQueue", "scrollTabsLoop",
        "scrollAlbumsZigzag", "scrollAlbumsCatch", "scrollAlbumsHold", "scrollAlbumsDock", "scrollAlbumsCold",
        "scrollAlbumsLong",
    )

    private val density get() = InstrumentationRegistry.getInstrumentation().targetContext.resources.displayMetrics.density

    fun UiAutomatorTestScope.setup(test: String) {
        when (test) {
            "scrollSettings", "scrollSettingsLoop", "scrollSettingsPlaying" -> {
                settingsTop()
                // Since 1.8.1 the longest of its pages is Appearance.
                device.findObject(By.pkg(JourneyGuard.APP).text("Appearance"))?.let { it.checkedClick(); SystemClock.sleep(1_200) }
            }
            "scrollLiveCovers" -> settingsRow("Live covers")
            "scrollAppIcon" -> settingsRow("App icon")
            "scrollAlbums", "scrollAlbumsLoop", "scrollTabsLoop", "scrollAlbumsZigzag", "scrollAlbumsCatch",
            "scrollAlbumsHold", "scrollAlbumsDock", "scrollAlbumsCold", "scrollAlbumsLong" -> libraryTab("Albums")
            "scrollArtists" -> libraryTab("Artists")
            "scrollSongs" -> libraryTab("Songs")
            "scrollPlaylists" -> libraryTab("Playlists")
            "scrollFavorites" -> libraryTab("Favourites")
            "scrollGenres" -> libraryTab("Genres")
            "scrollAlbumDetail" -> openAlbum("Big Album")
            "scrollArtistDetail" -> searchHit("Long Player", "ARTISTS")
            "scrollPlaylistDetail" -> searchHit("Playlist 300", "PLAYLISTS")
            "scrollSearch" -> searchResults("Cold")
            "scrollStats" -> tabTop("Stats")
            "scrollQueue" -> openQueue()
            else -> error("Unknown scroll setup")
        }
        device.waitForIdle()
        SystemClock.sleep(1_000)
    }

    fun UiAutomatorTestScope.measure(test: String, mark: (String) -> Unit) {
        when (test) {
            "scrollSettingsLoop", "scrollAlbumsLoop" -> loop(mark)
            "scrollTabsLoop" -> tabsLoop(mark)
            "scrollAlbumsZigzag" -> zigzag(mark)
            "scrollAlbumsCatch" -> catches(mark)
            "scrollAlbumsHold" -> held(mark)
            "scrollAlbumsDock" -> afterDock(mark)
            "scrollAlbumsCold" -> cold(mark)
            "scrollAlbumsLong" -> long(mark)
            "scrollSettingsPlaying" -> {
                miniPlayer("Play")
                SystemClock.sleep(1_000)
                try { gestures(mark) } finally { miniPlayer("Pause") }
            }
            else -> gestures(mark)
        }
    }

    // ---------------------------------------------------------------- navigation

    fun UiAutomatorTestScope.bottomTab(label: String) =
        fresh { device.findObjects(By.pkg(JourneyGuard.APP).text(label)).maxByOrNull { it.visibleBounds.top } }
            ?.takeIf { it.visibleBounds.top > device.displayHeight * .8 } ?: fail("No $label tab")

    /** A bottom tab, its page scrolled back to the top (a second tap on the tab is not relied on). */
    fun UiAutomatorTestScope.tabTop(label: String, page: String? = null) {
        toLibrary()
        for (attempt in 0 until 3) {
            bottomTab(label).checkedClick()
            SystemClock.sleep(800)
            if (page == null || device.wait(Until.hasObject(By.pkg(JourneyGuard.APP).text(page)), 6_000) == true) break
        }
        // (Since 1.8.1 the first Settings page may fit on the screen: then nothing scrolls.)
        repeat(3) {
            if (!device.hasObject(By.pkg(JourneyGuard.APP).scrollable(true))) return
            target().checkedFling(Direction.UP, 8_000)
            device.waitForIdle()
        }
    }

    fun UiAutomatorTestScope.settingsTop() = tabTop("Settings", "Settings")

    /** Settings, scrolled until [row] shows, then that row's page or sheet. */
    private fun UiAutomatorTestScope.settingsRow(row: String) {
        settingsTop()
        // Since 1.8.1 these rows stand on the Appearance page.
        device.findObject(By.pkg(JourneyGuard.APP).text("Appearance"))?.let { it.checkedClick(); SystemClock.sleep(1_200) }
        var hit = device.findObject(By.pkg(JourneyGuard.APP).text(row))
        var tries = 0
        while ((hit == null || hit.visibleBounds.bottom > device.displayHeight * .7) && tries++ < 20) {
            target().checkedStepDown(device.displayHeight)
            hit = device.findObject(By.pkg(JourneyGuard.APP).text(row))
        }
        (hit ?: fail("No $row")).checkedClick()
        SystemClock.sleep(1_200)
        // The page covers Settings: its rows are gone (the page may repeat the row's name as its title).
        check(!device.hasObject(By.pkg(JourneyGuard.APP).text("STREAMING")) && !device.hasObject(By.pkg(JourneyGuard.APP).text("Live glass blur"))) { "$row didn't open" }
    }

    /** Library → the pill tab [tab], swiping the tab strip until it shows, grid at its top. */
    fun UiAutomatorTestScope.libraryTab(tab: String) {
        val d = device
        toLibrary()
        fun find() = fresh { d.findObjects(By.pkg(JourneyGuard.APP).text(libraryName(tab))).firstOrNull {
            it.visibleCenter.y < d.displayHeight * .25 && it.visibleBounds.width() > 80
        } }
        // Back to the strip's start first (Albums is its first pill), then forward to the tab.
        var tries = 0
        while (tries++ < 8) {
            if (find() != null) break
            val row = fresh { d.findObjects(By.scrollable(true)).first { it.visibleBounds.height() < d.displayHeight / 5 } }
            val b = row.visibleBounds
            JourneyGuard.before(row)
            val back = d.findObject(By.pkg(JourneyGuard.APP).text("Albums")) == null && tries < 4
            val left = b.left + b.width() / 4
            val right = b.right - b.width() / 4
            check(d.swipe(if (back) left else right, b.centerY(), if (back) right else left, b.centerY(), 36))
            SystemClock.sleep(400)
        }
        (find() ?: fail("No $tab pill")).checkedClick()
        SystemClock.sleep(1_000)
        repeat(3) {
            target().checkedFling(Direction.UP, 8_000)
            d.waitForIdle()
        }
    }

    /** Search [query], keyboard closed, results at the top. */
    private fun UiAutomatorTestScope.searchResults(query: String) {
        val d = device
        toLibrary()
        for (attempt in 0 until 3) {
            bottomTab("Search").checkedClick()
            if (d.wait(Until.hasObject(By.clazz("android.widget.EditText")), 6_000) == true) break
        }
        val field = d.findObject(By.clazz("android.widget.EditText")) ?: fail("No search field")
        field.checkedClick()
        field.checkedText(query)
        if (d.wait(Until.hasObject(By.pkg(JourneyGuard.APP).text("SONGS")), 15_000) != true) fail("No results")
        SystemClock.sleep(1_500)
        // Back once, for the keyboard only (the field stays focused after it closes).
        if (d.findObject(By.clazz("android.widget.EditText"))?.isFocused == true &&
            d.findObject(By.pkg(JourneyGuard.APP).text("Stats")) == null) {
            d.checkedBack()
            SystemClock.sleep(800)
        }
        check(d.hasObject(By.clazz("android.widget.EditText"))) { "Search closed" }
    }

    /** Search [query], then the hit under the [section] label (an artist or a playlist page). */
    private fun UiAutomatorTestScope.searchHit(query: String, section: String) {
        val d = device
        searchResults(query)
        var opened = false
        for (attempt in 0 until 4) {
            val top = d.findObject(By.pkg(JourneyGuard.APP).text(section))?.visibleBounds?.bottom
            val hit = top?.let { t -> fresh { d.findObjects(By.pkg(JourneyGuard.APP).text(query)).firstOrNull { it.visibleBounds.top > t } } }
            if (hit == null) {
                target().checkedScroll(Direction.DOWN, 0.3f)
                continue
            }
            hit.checkedClick()
            SystemClock.sleep(1_200)
            opened = !d.hasObject(By.clazz("android.widget.EditText"))
            if (opened) break
        }
        if (!opened) fail("$query didn't open from Search")
    }

    private fun UiAutomatorTestScope.miniPlayer(desc: String) {
        val button = fresh {
            val next = device.findObject(By.pkg(JourneyGuard.APP).desc("Next")) ?: fail("No mini player")
            device.findObjects(By.pkg(JourneyGuard.APP).desc(desc))
                .singleOrNull { kotlin.math.abs(it.visibleCenter.y - next.visibleCenter.y) < 40 }
        } ?: fail("No mini $desc")
        button.checkedClick()
        val other = if (desc == "Play") "Pause" else "Play"
        check(device.wait(Until.hasObject(By.pkg(JourneyGuard.APP).desc(other)), 5_000)) { "Mini $desc failed" }
    }

    // ---------------------------------------------------------------- gestures

    /** The tallest scrollable node of the app: the page, the sheet or the queue under the finger. */
    fun UiAutomatorTestScope.target() =
        fresh { device.findObjects(By.pkg(JourneyGuard.APP).scrollable(true)).maxByOrNull { it.visibleBounds.height() } }
            ?: fail("Nothing scrolls")

    /** Where the finger works: inside the scrollable, clear of the status bar, mini player and tab bar. */
    private fun UiAutomatorTestScope.area(): Rect {
        val b = fresh { target().visibleBounds }
        val h = device.displayHeight
        val top = maxOf(b.top + (24 * density).toInt(), (h * .22).toInt())
        val bottom = minOf(b.bottom - (24 * density).toInt(), (h * .70).toInt())
        check(bottom - top > h / 4) { "Scroll area too small" }
        return Rect(b.left, top, b.right, bottom)
    }

    private class Finger(private val x: Int, startY: Int) {
        private val ui = InstrumentationRegistry.getInstrumentation().uiAutomation
        private val downAt = SystemClock.uptimeMillis()
        var y = startY.toFloat()
            private set

        init { send(MotionEvent.ACTION_DOWN) }

        private fun send(action: Int) {
            JourneyGuard.touch(action)
            val e = MotionEvent.obtain(downAt, SystemClock.uptimeMillis(), action, x.toFloat(), y, 0)
            e.source = InputDevice.SOURCE_TOUCHSCREEN
            try { check(ui.injectInputEvent(e, true)) } finally { e.recycle() }
        }

        /** To [toY] in [ms], one event every 8 ms (ease-free: a steady finger). */
        fun move(toY: Int, ms: Long) {
            val from = y
            val start = SystemClock.uptimeMillis()
            while (true) {
                val t = ((SystemClock.uptimeMillis() - start).toFloat() / ms).coerceAtMost(1f)
                y = from + (toY - from) * t
                send(MotionEvent.ACTION_MOVE)
                if (t >= 1f) break
                SystemClock.sleep(8)
            }
        }

        /** Still for [ms] (kills the fling velocity). */
        fun hold(ms: Long) {
            val end = SystemClock.uptimeMillis() + ms
            while (SystemClock.uptimeMillis() < end) {
                send(MotionEvent.ACTION_MOVE)
                SystemClock.sleep(8)
            }
        }

        /**
         * Still for [ms] without an event, as a finger that rests sends none. [hold] asks the guard at every
         * event, and a slow answer made a rest of 260 ms last up to 500: a long press, not a drag.
         */
        fun rest(ms: Long) = SystemClock.sleep(ms)

        fun up() = send(MotionEvent.ACTION_UP)
    }

    /** One stroke over [fraction] of the area: [down] = content moves up (finger moves up). */
    private fun UiAutomatorTestScope.stroke(a: Rect, down: Boolean, fraction: Float, ms: Long, stop: Boolean) {
        val span = (a.height() * fraction).toInt()
        val x = a.left + a.width() / 3
        val from = if (down) a.bottom else a.top
        val f = Finger(x, from)
        f.move(if (down) from - span else from + span, ms)
        if (stop) f.hold(120)
        f.up()
    }

    fun UiAutomatorTestScope.gestures(mark: (String) -> Unit) {
        val a = area()
        SystemClock.sleep(2_000)
        mark("idle")
        stroke(a, down = true, fraction = .5f, ms = 600, stop = true)
        SystemClock.sleep(600)
        mark("slow")
        stroke(a, down = true, fraction = .6f, ms = 1_500, stop = true)
        SystemClock.sleep(300)
        stroke(a, down = false, fraction = .6f, ms = 1_500, stop = true)
        SystemClock.sleep(600)
        mark("normal")
        for (down in listOf(true, true, false, false)) {
            stroke(a, down, fraction = .5f, ms = 220, stop = false)
            SystemClock.sleep(1_200)
        }
        mark("fling")
        for (down in listOf(true, true, false, false)) {
            stroke(a, down, fraction = .7f, ms = 70, stop = false)
            SystemClock.sleep(1_700)
        }
        mark("reverse")
        repeat(8) { i ->
            stroke(a, down = i % 2 == 0, fraction = .3f, ms = 120, stop = false)
            SystemClock.sleep(150)
        }
        mark("settle")
        SystemClock.sleep(1_500)
    }

    /** [n] 220 ms swipes, alternating two down and two up, 500 ms apart (a short look at a page). */
    fun UiAutomatorTestScope.strokes(n: Int) {
        val a = area()
        repeat(n) { i ->
            stroke(a, down = i % 4 < 2, fraction = .5f, ms = 220, stop = false)
            SystemClock.sleep(500)
        }
        SystemClock.sleep(700)
    }

    /** 30 s of 220 ms swipes, two down then two up, 450 ms apart. */
    private fun UiAutomatorTestScope.loop(mark: (String) -> Unit) {
        val a = area()
        SystemClock.sleep(1_000)
        mark("loop")
        val end = SystemClock.elapsedRealtime() + 30_000
        var i = 0
        while (SystemClock.elapsedRealtime() < end) {
            stroke(a, down = i++ % 4 < 2, fraction = .5f, ms = 220, stop = false)
            SystemClock.sleep(450)
        }
        mark("settle")
        SystemClock.sleep(1_500)
    }

    /** One finger, down for 12 s, going up and down over half the area once a second. */
    private fun UiAutomatorTestScope.zigzag(mark: (String) -> Unit) {
        val a = area()
        repeat(2) {   // away from the top, so both directions scroll
            stroke(a, down = true, fraction = .6f, ms = 220, stop = false)
            SystemClock.sleep(900)
        }
        SystemClock.sleep(1_000)
        mark("zigzag")
        val f = Finger(a.left + a.width() / 3, a.bottom)
        repeat(12) {
            f.move(a.bottom - a.height() / 2, 500)
            f.move(a.bottom, 500)
        }
        f.hold(120)
        f.up()
        mark("settle")
        SystemClock.sleep(1_500)
    }

    /** Eight flings, each caught 250 ms later by a finger that drags it back. */
    private fun UiAutomatorTestScope.catches(mark: (String) -> Unit) {
        val a = area()
        SystemClock.sleep(1_000)
        mark("catch")
        repeat(8) { i ->
            stroke(a, down = i % 4 < 2, fraction = .7f, ms = 70, stop = false)
            SystemClock.sleep(250)
            stroke(a, down = i % 4 >= 2, fraction = .4f, ms = 500, stop = true)
            SystemClock.sleep(500)
        }
        mark("settle")
        SystemClock.sleep(1_500)
    }

    /** Eight drags of a finger that first rests about 200 ms (150 and the guard's check): well short of a long press. */
    private fun UiAutomatorTestScope.held(mark: (String) -> Unit) {
        val a = area()
        SystemClock.sleep(1_000)
        mark("held")
        repeat(8) { i ->
            val down = i % 4 < 2
            val from = if (down) a.bottom else a.top
            val f = Finger(a.left + a.width() / 3, from)
            f.rest(150)
            f.move(if (down) from - a.height() / 2 else from + a.height() / 2, 900)
            f.hold(120)
            f.up()
            SystemClock.sleep(900)
        }
        mark("settle")
        SystemClock.sleep(1_500)
    }

    /** Six drags, each 100 ms after a tap on the tab bar's own Library tab (which takes the page to its top). */
    private fun UiAutomatorTestScope.afterDock(mark: (String) -> Unit) {
        val a = area()
        SystemClock.sleep(1_000)
        mark("dock")
        repeat(6) {
            bottomTab("Library").checkedClick()
            SystemClock.sleep(100)
            stroke(a, down = true, fraction = .5f, ms = 700, stop = true)
            SystemClock.sleep(900)
        }
        mark("settle")
        SystemClock.sleep(1_500)
    }

    /** Fourteen swipes down through rows not shown since the app started, then back up over the same rows. */
    private fun UiAutomatorTestScope.cold(mark: (String) -> Unit) {
        val a = area()
        SystemClock.sleep(1_000)
        for ((name, down) in listOf("cold" to true, "warm" to false)) {
            mark(name)
            repeat(14) {
                stroke(a, down, fraction = .6f, ms = 220, stop = false)
                SystemClock.sleep(450)
            }
            SystemClock.sleep(1_000)
        }
        mark("settle")
        SystemClock.sleep(1_500)
    }

    /** Three minutes of [loop]'s swipes, a marker at each minute. */
    private fun UiAutomatorTestScope.long(mark: (String) -> Unit) {
        val a = area()
        SystemClock.sleep(1_000)
        var i = 0
        for (minute in 1..3) {
            mark("minute" + "ABC"[minute - 1])
            val end = SystemClock.elapsedRealtime() + 60_000
            while (SystemClock.elapsedRealtime() < end) {
                stroke(a, down = i++ % 4 < 2, fraction = .5f, ms = 220, stop = false)
                SystemClock.sleep(450)
            }
        }
        mark("settle")
        SystemClock.sleep(1_500)
    }

    /** Repeated tab switching with returns: Library ↔ Settings ↔ Stats ↔ Search, five times. */
    fun UiAutomatorTestScope.tabsLoop(mark: (String) -> Unit) {
        SystemClock.sleep(1_000)
        mark("tabs")
        repeat(5) {
            for (label in listOf("Settings", "Stats", "Library", "Settings", "Library")) {
                bottomTab(label).checkedClick()
                SystemClock.sleep(700)
            }
        }
        mark("settle")
        SystemClock.sleep(1_000)
    }
}

/** The Library's tab [label] as it is written: "Favorites" until 1.8.0. */
internal fun libraryName(label: String): java.util.regex.Pattern = java.util.regex.Pattern.compile(if (label == "Favourites") "Favou?rites" else java.util.regex.Pattern.quote(label))
