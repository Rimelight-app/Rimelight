package com.tonihk00.clearplay.benchmark

import android.os.SystemClock
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Direction
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until

/** Only isolated emulators may use the standard rules, which can change system state. */
val TARGET: String get() {
    check(JourneyGuard.emulator) { "Use guarded instrumentation on physical hardware" }
    return arg("target", "com.tonihk00.clearplay")
}

internal fun arg(name: String, default: String) =
    InstrumentationRegistry.getArguments().getString(name) ?: default

/**
 * The three journeys shared by the benchmarks and the Baseline Profile generator:
 * cold start to the Albums grid, flinging Albums, and full player → lyrics → back.
 */
object Journeys {
    /** Signs in through the login screen if the app shows it (first run on a device). */
    fun UiAutomatorTestScope.signInIfNeeded() {
        val d = device
        // A cold start on a slow emulator can take a while: wait for either screen.
        val end = SystemClock.uptimeMillis() + 30_000
        while (SystemClock.uptimeMillis() < end) {
            if (d.findObject(By.text("Library")) != null) return
            if (d.findObject(By.text("Connect")) != null) break
            SystemClock.sleep(300)
        }
        if (d.findObject(By.text("Connect")) == null) fail("Neither Library nor the login screen showed")
        check(JourneyGuard.emulator) { "No automatic phone login" }
        val values = listOf(arg("cpServer", "10.0.2.2:4544"), arg("cpUser", "admin"), arg("cpPassword", "test1234"))
        values.forEachIndexed { i, value ->
            // Compose text fields show up as EditText, in screen order: server, user, password.
            val field = d.findObjects(By.clazz("android.widget.EditText")).sortedBy { it.visibleBounds.top }[i]
            field.checkedClick()
            field.checkedText(value)
        }
        // Close the keyboard only if it covers the button (a back press would otherwise leave the app).
        if (d.findObject(By.text("Connect")) == null) d.checkedBack()
        (d.findObject(By.text("Connect")) ?: fail("No Connect button")).checkedClick()
        if (d.wait(Until.hasObject(By.text("Library")), 30_000) != true) fail("Sign-in failed")
    }

    /** Never dump a full window, even on failure. */
    fun UiAutomatorTestScope.fail(message: String): Nothing = error(message)

    /** Waits until the Albums grid shows (its first covers report "fully drawn"). */
    fun UiAutomatorTestScope.awaitAlbums() {
        if (device.wait(Until.hasObject(By.text("Albums")), 30_000) != true) fail("Library didn't open")
        device.wait(Until.hasObject(By.scrollable(true)), 20_000)
        // reportFullyDrawn fires once the visible covers are loaded; give it a moment to land.
        SystemClock.sleep(1_500)
    }

    /** The horizontal tab strip is also scrollable and appears before the album grid. */
    private fun UiDevice.albumGrid() = findObjects(By.scrollable(true))
        .filter { it.visibleBounds.height() > displayHeight / 3 }
        .maxByOrNull { it.visibleBounds.height() }?.also { clearOfBars(it) } ?: error("No album grid")

    /** A page reaches under the mini player and the tab bar, and a swipe that starts on those moves nothing: start above them. */
    fun UiDevice.clearOfBars(page: UiObject2) = page.setGestureMargins(displayWidth / 6, displayHeight / 20, displayWidth / 6, displayHeight / 4)

    /** Five flings down the Albums grid, then back up. */
    fun UiAutomatorTestScope.flingAlbums() {
        val grid = device.albumGrid()
        fun visibleCells() = grid.children.map { it.visibleBounds to it.childCount }
        val start = visibleCells()
        val first = grid.children.firstOrNull()
        repeat(5) {
            grid.checkedFling(Direction.DOWN, 6_000)
            device.waitForIdle()
        }
        check(start != visibleCells() || first != grid.children.firstOrNull()) { "Album grid did not move" }
        grid.checkedFling(Direction.UP, 6_000)
        device.waitForIdle()
    }

    /** Makes sure something plays (so the mini player shows): an album of the rig library, from the top. */
    fun UiAutomatorTestScope.startSomething() {
        val d = device
        if (d.findObject(By.desc("Next")) != null) return
        val name = arg("cpAlbum", "Neon Tides")
        val grid = d.albumGrid()
        var album = d.findObject(By.text(name))
        var tries = 0
        while (album == null && tries++ < 6) { grid.checkedScroll(Direction.DOWN, 0.6f); album = d.findObject(By.text(name)) }
        album ?: fail("Album $name not in the grid")
        // Keep clear of the tab bar at the bottom of the screen.
        if (album.visibleBounds.bottom > d.displayHeight * 0.7) { grid.checkedScroll(Direction.DOWN, 0.3f); album = d.findObject(By.text(name)) ?: fail("Album $name moved away") }
        // The grid may still be settling (covers, layout): find the album afresh for each try.
        var opened = false
        for (attempt in 0 until 4) {
            d.waitForIdle()
            d.wait(Until.findObject(By.text(name)), 5_000)?.checkedClick()
            if (d.wait(Until.hasObject(By.text("ALBUM")), 8_000) == true) { opened = true; break }
        }
        if (!opened) fail("Album didn't open")
        (d.findObject(By.text("Play")) ?: fail("No Play button")).checkedClick()
        if (d.wait(Until.hasObject(By.desc("Next")), 15_000) != true) fail("Nothing plays")
        d.checkedBack()
        d.wait(Until.hasObject(By.text("Albums")), 5_000)
        d.waitForIdle()
    }

    /** Settings → Appearance → Live glass blur, on or off; back on Library afterwards. */
    fun UiAutomatorTestScope.setLiveBlur(on: Boolean) {
        val d = device
        // The tab bar's "Settings" (the lowest one); tap again if the page didn't switch.
        var opened = false
        for (attempt in 0 until 3) {
            val tab = fresh { d.findObjects(By.text("Settings")).maxByOrNull { it.visibleBounds.top } } ?: fail("No Settings tab")
            tab.checkedClick()
            if (d.hasObject(By.text("Live glass blur")) || d.hasObject(By.text("APPEARANCE")) || d.hasObject(By.text("Appearance")) ||
                d.wait(Until.hasObject(By.textContains("Sign out")), 8_000) == true) { opened = true; break }
        }
        if (!opened) fail("Settings didn't open")
        SystemClock.sleep(1_000)
        // Since 1.8.1 the tab comes back on the page it was left on: to the first one.
        if (d.findObject(By.text("Appearance")) == null && d.hasObject(By.desc("Back"))) { d.checkedBack(); d.wait(Until.hasObject(By.text("Appearance")), 5_000); SystemClock.sleep(1_000) }
        // Since 1.8.1 on a page of its own (before: further down on the one page).
        d.findObject(By.text("Appearance"))?.let { it.checkedClick(); d.wait(Until.hasObject(By.text("Live glass blur")), 8_000); SystemClock.sleep(500) }
        var row = d.findObject(By.text("Live glass blur"))
        var tries = 0
        while (row == null && tries++ < 15) {
            val page = d.findObject(By.scrollable(true)) ?: fail("Settings doesn't scroll")
            d.clearOfBars(page)
            page.checkedScroll(Direction.DOWN, 0.6f)
            row = d.findObject(By.text("Live glass blur"))
        }
        row ?: fail("No Live glass blur switch")
        val toggle = d.findObject(By.checkable(true).hasDescendant(By.text("Live glass blur"))) ?: row.parent
        check(toggle.isCheckable)
        if (toggle.isChecked != on) toggle.checkedClick()
        SystemClock.sleep(500)
        check(toggle.isChecked == on) { "Blur setting did not settle" }
        for (attempt in 0 until 3) {
            (fresh { d.findObjects(By.text("Library")).maxByOrNull { it.visibleBounds.top } } ?: fail("No Library tab")).checkedClick()
            if (d.wait(Until.hasObject(By.text("Albums")), 8_000) == true) break
        }
        d.waitForIdle()
    }

    /** Opens the full player from the mini player, shows the lyrics, goes back twice. */
    fun UiAutomatorTestScope.playerLyricsBack() {
        val d = device
        val next = d.findObject(By.desc("Next")) ?: fail("No mini player")
        // The mini player's title sits left of its buttons, on the same row.
        val b = next.visibleBounds
        d.checkedClick(d.displayWidth / 3, b.centerY())
        if (d.wait(Until.hasObject(By.desc("Lyrics")), 10_000) != true) fail("Full player didn't open")
        d.waitForIdle()
        d.findObject(By.desc("Lyrics")).checkedClick()
        SystemClock.sleep(1_500)
        d.checkedBack()
        d.waitForIdle()
        SystemClock.sleep(500)
        d.checkedBack()
        d.wait(Until.gone(By.desc("Lyrics")), 5_000)
        d.waitForIdle()
    }
}

val UiAutomatorTestScope.uiDevice: UiDevice get() = device

/**
 * 1.6.7 journeys: the song menu, the queue drag, the idle queue. Written against 1.6.6's UI so
 * the same benchmark APK measures 1.6.6 and 1.6.7 (selectors: texts and content descriptions only).
 */
object Smooth {
    private const val TAG = "RLBench"
    private val LIBRARY_PILLS = java.util.regex.Pattern.compile("Albums|Artists|Songs|Playlists|Favou?rites|Genres|Downloads")

    private val density get() = InstrumentationRegistry.getInstrumentation().targetContext.resources.displayMetrics.density
    private fun dp(v: Float) = (v * density).toInt()

    /** Closes the song menu and the full player if they show, then the Library tab (Albums). */
    fun UiAutomatorTestScope.toLibrary() {
        val d = device
        for (i in 0 until 4) {
            val overlay = d.findObject(By.text("Go to album")) != null || d.findObject(By.desc("Lyrics")) != null
            if (!overlay) break
            d.checkedBack(); d.waitForIdle(); SystemClock.sleep(500)
        }
        for (attempt in 0 until 3) {
            (fresh { d.findObjects(By.text("Library")).maxByOrNull { it.visibleBounds.top } } ?: Journeys.run { fail("No Library tab") }).checkedClick()
            // Any of its pills: with Playlists or Genres chosen the strip has scrolled Albums away.
            if (d.wait(Until.hasObject(By.text(LIBRARY_PILLS)), 6_000) == true) break
            d.checkedBack(); d.waitForIdle()
        }
        d.waitForIdle()
    }

    /** The Settings tab, scrolled to its last row (About Rimelight), then back to the Library tab. */
    fun UiAutomatorTestScope.settingsToEnd() {
        val d = device
        (fresh { d.findObjects(By.text("Settings")).maxByOrNull { it.visibleBounds.top } } ?: Journeys.run { fail("No Settings tab") }).checkedClick()
        d.wait(Until.hasObject(By.text("APPEARANCE")), 6_000)
        var tries = 0
        while (d.findObject(By.text("About Rimelight")) == null && tries++ < 12) {
            val list = fresh { d.findObjects(By.scrollable(true)).maxByOrNull { it.visibleBounds.height() } } ?: break
            list.setGestureMargin(d.displayWidth / 6)
            list.checkedFling(Direction.DOWN)
            d.waitForIdle()
        }
        SystemClock.sleep(500)
        toLibrary()
    }

    /** Opens the Library pill tab [tab] ("Albums", "Playlists", …). */
    private fun UiAutomatorTestScope.libraryTab(tab: String) {
        val d = device
        val pill = d.wait(Until.findObject(By.text(tab)), 8_000) ?: Journeys.run { fail("No $tab tab") }
        pill.checkedClick()
        d.waitForIdle()
        SystemClock.sleep(800)
    }

    /** Scrolls the current grid/list until [name] shows, and opens it (an album or a playlist). */
    private fun UiAutomatorTestScope.openByName(name: String, pageText: String?) {
        val d = device
        var item = d.findObject(By.text(name))
        var tries = 0
        while (item == null && tries++ < 60) {
            val list = fresh { d.findObjects(By.scrollable(true)).maxByOrNull { it.visibleBounds.height() } } ?: Journeys.run { fail("Nothing scrolls") }
            list.setGestureMargin(d.displayWidth / 6)
            list.checkedScroll(Direction.DOWN, 0.6f)
            item = d.findObject(By.text(name))
        }
        item ?: Journeys.run { fail("$name not found") }
        if (item.visibleBounds.bottom > d.displayHeight * 0.7) {
            fresh { d.findObjects(By.scrollable(true)).maxByOrNull { it.visibleBounds.height() } }?.checkedScroll(Direction.DOWN, 0.3f)
        }
        for (attempt in 0 until 4) {
            d.waitForIdle()
            d.wait(Until.findObject(By.text(name)), 5_000)?.checkedClick()
            SystemClock.sleep(600)
            if (pageText == null || d.wait(Until.hasObject(By.text(pageText)), 6_000) == true) return
        }
        Journeys.run { fail("$name didn't open") }
    }

    /** From anywhere: Search → the album called [name] (any library size) → its page. */
    fun UiAutomatorTestScope.openAlbum(name: String) {
        val d = device
        toLibrary()
        for (attempt in 0 until 3) {
            (fresh { d.findObjects(By.text("Search")).maxByOrNull { it.visibleBounds.top } } ?: Journeys.run { fail("No Search tab") }).checkedClick()
            if (d.wait(Until.hasObject(By.clazz("android.widget.EditText")), 6_000) == true) break
        }
        val field = d.findObject(By.clazz("android.widget.EditText")) ?: Journeys.run { fail("No search field") }
        field.checkedClick()
        field.checkedText(name)
        // The album among the results: under the ALBUMS label (and above SONGS, if songs show).
        var opened = false
        var keyboardClosed = false
        val end = SystemClock.uptimeMillis() + 20_000
        while (!opened && SystemClock.uptimeMillis() < end) {
            SystemClock.sleep(700)
            val albumsTop = d.findObject(By.text("ALBUMS"))?.visibleBounds?.bottom ?: continue
            val songsTop = d.findObject(By.text("SONGS"))?.visibleBounds?.top ?: Int.MAX_VALUE
            val hit = fresh { d.findObjects(By.text(name)).firstOrNull { it.visibleBounds.top > albumsTop && it.visibleBounds.bottom < songsTop } } ?: continue
            // Back once only, for the keyboard: the field stays focused after it closes, and a second Back
            // would leave Search (in landscape the hit is always in the lower half; 1.6.7 run 3).
            if (!keyboardClosed && d.findObject(By.clazz("android.widget.EditText"))?.isFocused == true && hit.visibleBounds.bottom > d.displayHeight * 0.55) {
                d.checkedBack() // the keyboard
                keyboardClosed = true
                continue
            }
            hit.checkedClick()
            opened = d.wait(Until.hasObject(By.text("ALBUM")), 8_000) == true
        }
        if (!opened) Journeys.run { fail("Album $name didn't open from Search") }
        d.waitForIdle()
        SystemClock.sleep(1_000)
    }

    /**
     * Starts the benchmark queue (always the same for both builds): the playlist `queuePlaylist`
     * from its first song, or `queueAlbums` ("A|B|C": album A played, the others added to the
     * queue; default "Big Album", the rig's 500 songs). Then the full player's queue
     * opens and the song in the middle of the queue (`queueStart`, default 21st) becomes current.
     */
    /**
     * Plays the open album from its first song. Its button reads "Pause" when that album is already
     * playing (an earlier journey left it on, e.g. queueIdle before dragQueue): then its first song
     * is tapped instead, which also starts the album over, in its own order.
     */
    private fun UiAutomatorTestScope.playAlbumFromStart() {
        val d = device
        val start = SystemClock.uptimeMillis()
        val end = start + 15_000
        var scrolls = 0
        while (SystemClock.uptimeMillis() < end) {
            d.findObject(By.text("Play"))?.let { it.checkedClick(); return }
            val first = fresh { d.findObjects(By.desc("More")).minByOrNull { it.visibleBounds.top } }
            // Landscape (the moto lying sideways, 1.6.7 run 3): the header fills the screen and its buttons
            // and first songs are below it: scroll the page a little, twice at most.
            if (first == null && d.findObject(By.text("Pause")) == null && scrolls < 2) {
                fresh { d.findObjects(By.scrollable(true)).maxByOrNull { it.visibleBounds.height() } }?.checkedScroll(Direction.DOWN, 0.4f)
                scrolls++
                SystemClock.sleep(500)
                continue
            }
            // Already playing: the button reads "Pause", or (1.6.6 in landscape, run 3) shows no label at all:
            // tap the album's first song instead (also starts it over, in its own order).
            if (first != null && (d.findObject(By.text("Pause")) != null || SystemClock.uptimeMillis() - start > 3_000)) {
                d.checkedClick(d.displayWidth / 2, first.visibleBounds.centerY())
                return
            }
            SystemClock.sleep(300)
        }
        Journeys.run { fail("No Play") }
    }

    fun UiAutomatorTestScope.startBenchQueue() {
        val d = device
        // Rig default: "Big Album" (500 songs; the app lists playlists in creation order, and the
        // rig has 200 of them). The phone passes its own queue.
        val playlist = arg("queuePlaylist", "")
        val albums = arg("queueAlbums", if (playlist.isEmpty()) "Big Album" else "").split("|").filter { it.isNotBlank() }
        if (albums.isEmpty()) {
            toLibrary()
            libraryTab("Playlists")
            openByName(playlist, "Play")
            (d.findObject(By.text("Play")) ?: Journeys.run { fail("No Play button") }).checkedClick()
        } else {
            albums.forEachIndexed { i, a ->
                openAlbum(a)
                if (i == 0) playAlbumFromStart()
                else (d.findObject(By.desc("Add to queue")) ?: Journeys.run { fail("No Add to queue") }).checkedClick()
                SystemClock.sleep(800)
            }
        }
        if (d.wait(Until.hasObject(By.desc("Next")), 15_000) != true) Journeys.run { fail("Nothing plays") }
        openQueue()
        // Make the middle of the queue current: scroll its list down, tap the row in its middle.
        repeat(arg("queueScrolls", "3").toInt()) {
            queueList().checkedScroll(Direction.DOWN, 0.9f)
            SystemClock.sleep(300)
        }
        val mid = middleRowBounds()
        d.checkedClick(mid.centerX(), mid.centerY())
        SystemClock.sleep(1_500)
        // The rig's songs are seconds long: pause there, or the current song moves on mid-drag.
        if (arg("pauseQueue", "false") == "true") d.findObject(By.desc("Pause"))?.checkedClick()
        d.waitForIdle()
    }

    /** The mini player → the full player (if it isn't open) → its queue panel (if it isn't open). */
    fun UiAutomatorTestScope.openQueue() {
        val d = device
        if (d.findObject(By.desc("Lyrics")) == null) {
            val y = fresh { (d.findObject(By.desc("Next")) ?: Journeys.run { fail("No mini player") }).visibleBounds.centerY() }
            d.checkedClick(d.displayWidth / 3, y)
            if (d.wait(Until.hasObject(By.desc("Lyrics")), 10_000) != true) Journeys.run { fail("Full player didn't open") }
            SystemClock.sleep(600)
        }
        if (d.findObject(By.textStartsWith("Queue ·")) == null) {
            (d.findObject(By.desc("Queue")) ?: Journeys.run { fail("No Queue button") }).checkedClick()
            if (d.wait(Until.hasObject(By.textStartsWith("Queue ·")), 8_000) != true) Journeys.run { fail("Queue didn't open") }
        }
        d.waitForIdle()
        SystemClock.sleep(800)
    }

    private fun UiAutomatorTestScope.queueList() =
        fresh { device.findObjects(By.scrollable(true)).maxByOrNull { it.visibleBounds.height() } } ?: Journeys.run { fail("No queue list") }

    /** The bounds of the queue row (it has a Remove button) nearest the middle of the queue list. */
    private fun UiAutomatorTestScope.middleRowBounds(): android.graphics.Rect {
        repeat(6) {
            // Rows move (a song change, a drop settling): a node read a moment ago can go stale.
            val r = runCatching {
                val list = queueList().visibleBounds
                // A row: clickable, as wide as the list, with its Remove button somewhere inside
                // (the current song has none: it is never picked).
                device.findObjects(By.clickable(true).hasDescendant(By.desc("Remove"), 3))
                    .map { it.visibleBounds }
                    .filter { it.width() > list.width() / 2 && it.top >= list.top && it.bottom <= list.bottom }
                    .minByOrNull { kotlin.math.abs(it.centerY() - list.centerY()) }
            }.getOrNull()
            if (r != null) return r
            SystemClock.sleep(300)
        }
        Journeys.run { fail("No queue rows") }
    }

    /** One finger, injected: down, moves, up, with real holds (uiautomator's drag can't hold). */
    internal class Finger(private val x: Int, startY: Int) {
        private val ui = InstrumentationRegistry.getInstrumentation().uiAutomation
        private val downAt = SystemClock.uptimeMillis()
        private var y = startY.toFloat()
        private var jitter = false

        init { send(android.view.MotionEvent.ACTION_DOWN, y) }

        private fun send(action: Int, py: Float) {
            JourneyGuard.touch(action)
            val e = android.view.MotionEvent.obtain(downAt, SystemClock.uptimeMillis(), action, x.toFloat(), py, 0)
            e.source = android.view.InputDevice.SOURCE_TOUCHSCREEN
            try { check(ui.injectInputEvent(e, true)) } finally { e.recycle() }
        }

        /** Stays put for [ms], reporting the position every 8 ms with a 1 px tremble (a real finger). */
        fun hold(ms: Long) {
            val end = SystemClock.uptimeMillis() + ms
            while (SystemClock.uptimeMillis() < end) {
                jitter = !jitter
                send(android.view.MotionEvent.ACTION_MOVE, y + if (jitter) 1f else 0f)
                SystemClock.sleep(8)
            }
        }

        /** Moves to [toY] in [ms], one event every 8 ms. */
        fun move(toY: Int, ms: Long) {
            val from = y
            val start = SystemClock.uptimeMillis()
            while (true) {
                val t = ((SystemClock.uptimeMillis() - start).toFloat() / ms).coerceAtMost(1f)
                y = from + (toY - from) * t
                send(android.view.MotionEvent.ACTION_MOVE, y)
                if (t >= 1f) break
                SystemClock.sleep(8)
            }
        }

        fun up() = send(android.view.MotionEvent.ACTION_UP, y)
    }

    /**
     * The queue drag: hold the row in the middle of the list, drag it to the top edge, hold 3 s
     * (the list scrolls by itself), drag it to the bottom edge, hold 3 s, drop. In 1.6.6 the drag
     * is lost at the top (the row leaves the list): that is the 1.6.6 measurement.
     */
    fun UiAutomatorTestScope.dragQueueOnce(edgeHoldMs: Long = 3_000) {
        val list = fresh { queueList().visibleBounds }
        val row = middleRowBounds()
        val f = Finger(row.left + row.width() / 3, row.centerY())
        f.hold(android.view.ViewConfiguration.getLongPressTimeout() + 250L)
        f.move(list.top + dp(20f), 700)
        f.hold(edgeHoldMs)
        f.move(list.bottom - dp(20f), 1_200)
        f.hold(edgeHoldMs)
        f.up()
        SystemClock.sleep(700)
        device.waitForIdle()
    }

    /** Song menu journey: open it (long-press [open]), drag it half down and back, let it settle, close it with Back. */
    private fun UiAutomatorTestScope.menuJourney(open: () -> Unit) {
        val d = device
        open()
        val play = d.wait(Until.findObject(By.text("Play next")), 8_000) ?: Journeys.run { fail("Song menu didn't open") }
        SystemClock.sleep(500)
        // The sheet's height: from its first menu row's top (minus the title block) to the bottom.
        val top = play.visibleBounds.top - dp(130f)
        val sheet = d.displayHeight - top
        val x = d.displayWidth / 2
        val y0 = play.visibleBounds.centerY()
        // Half down (held), then back up to 10 % (under the 25 % that closes it), let go: it settles back.
        val f = Finger(x, y0)
        f.hold(60)
        f.move(y0 + sheet / 2, 450)
        f.hold(400)
        f.move(y0 + sheet / 10, 450)
        f.hold(100)
        f.up()
        SystemClock.sleep(900)
        d.checkedBack()
        d.wait(Until.gone(By.text("Play next")), 5_000)
        d.waitForIdle()
        SystemClock.sleep(400)
    }

    /** Long-press a song on the open album page (the one nearest the middle of the screen). */
    fun UiAutomatorTestScope.songMenuOnAlbum() = menuJourney {
        val d = device
        fun rows() = fresh { d.findObjects(By.longClickable(true)).filter { it.visibleBounds.centerY() in (d.displayHeight * 0.25).toInt()..(d.displayHeight * 0.8).toInt() } }
        var tries = 0
        // A landscape screen (the moto) may need the page scrolled before any song row shows.
        while (rows().isEmpty() && tries++ < 3) {
            fresh { d.findObjects(By.scrollable(true)).maxByOrNull { it.visibleBounds.height() } }?.checkedScroll(Direction.DOWN, 0.5f)
            SystemClock.sleep(500)
        }
        val row = rows().minByOrNull { kotlin.math.abs(it.visibleBounds.centerY() - d.displayHeight / 2) } ?: Journeys.run { fail("No song rows") }
        row.checkedLongClick()
    }

    /**
     * Over the full player's queue: hold the middle row still and let go; the song menu opens. Then
     * "Go to album", which closes the player and the menu and opens that song's album page.
     */
    fun UiAutomatorTestScope.albumFromQueueMenu() {
        val d = device
        val r = middleRowBounds()
        val f = Finger(r.left + r.width() / 3, r.centerY())
        f.hold(android.view.ViewConfiguration.getLongPressTimeout() + 700L)
        f.up()
        val go = d.wait(Until.findObject(By.pkg(JourneyGuard.APP).text("Go to album")), 8_000)
            ?: Journeys.run { fail("Song menu didn't open over the queue") }
        SystemClock.sleep(500)
        go.checkedClick()
        if (d.wait(Until.hasObject(By.pkg(JourneyGuard.APP).text("ALBUM")), 8_000) != true) Journeys.run { fail("Go to album didn't open the album") }
        if (d.wait(Until.gone(By.desc("Lyrics")), 5_000) != true) Journeys.run { fail("Full player still open") }
        d.waitForIdle()
        SystemClock.sleep(800)
    }

    /** Over the full player: hold a queue row still and let go (the song menu opens). */
    fun UiAutomatorTestScope.songMenuOverPlayer() = menuJourney {
        val r = middleRowBounds()
        val f = Finger(r.left + r.width() / 3, r.centerY())
        // Well past the long-press timeout: on a busy phone (just after an install) the app saw the
        // finger lift within it and no menu opened (1.6.7 run 2, once in six runs).
        f.hold(android.view.ViewConfiguration.getLongPressTimeout() + 700L)
        f.up()
    }

    /** gfxinfo's frame count for the target since the last reset (shell; read only). */
    fun UiAutomatorTestScope.gfxFrames(reset: Boolean): Int {
        val out = device.executeShellCommand("dumpsys gfxinfo $TARGET" + if (reset) " reset" else "")
        val n = Regex("Total frames rendered: (\\d+)").find(out)?.groupValues?.get(1)?.toInt() ?: -1
        android.util.Log.i(TAG, "gfxinfo ${if (reset) "reset" else "read"}: frames=$n")
        return n
    }

    fun log(msg: String) = android.util.Log.i(TAG, msg)
}
