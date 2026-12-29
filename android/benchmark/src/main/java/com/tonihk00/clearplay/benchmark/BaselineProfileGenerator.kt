package com.tonihk00.clearplay.benchmark

import android.os.SystemClock
import androidx.benchmark.macro.junit4.BaselineProfileRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Direction
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.Until
import com.tonihk00.clearplay.benchmark.Journeys.awaitAlbums
import com.tonihk00.clearplay.benchmark.Journeys.clearOfBars
import com.tonihk00.clearplay.benchmark.Journeys.flingAlbums
import com.tonihk00.clearplay.benchmark.Journeys.playerLyricsBack
import com.tonihk00.clearplay.benchmark.Journeys.setLiveBlur
import com.tonihk00.clearplay.benchmark.Journeys.signInIfNeeded
import com.tonihk00.clearplay.benchmark.Journeys.startSomething
import com.tonihk00.clearplay.benchmark.Smooth.dragQueueOnce
import com.tonihk00.clearplay.benchmark.Smooth.openAlbum
import com.tonihk00.clearplay.benchmark.Smooth.settingsToEnd
import com.tonihk00.clearplay.benchmark.Smooth.songMenuOnAlbum
import com.tonihk00.clearplay.benchmark.Smooth.songMenuOverPlayer
import com.tonihk00.clearplay.benchmark.Smooth.startBenchQueue
import com.tonihk00.clearplay.benchmark.Smooth.toLibrary
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Generates the Baseline Profile and startup profile (app/src/main/baseline-prof.txt) from the
 * same journeys the benchmarks measure. Run by hand before a release:
 *   ./gradlew :app:generateBaselineProfile   (device or emulator connected, rig server reachable)
 * [smooth] needs the big rig's albums (Big Album, White Cover): pass its address, e.g.
 *   -Pandroid.testInstrumentationRunnerArguments.cpServer=10.0.2.2:4534 (and pauseQueue=true there).
 * [liquid] runs last. Of its rules only the start-up ones (flag S, and their classes) belong in startup-prof.txt.
 */
@RunWith(AndroidJUnit4::class)
class BaselineProfileGenerator {
    @get:Rule val rule = BaselineProfileRule()

    /** Cold start to the Albums grid: also the startup profile (dex layout for start-up). */
    @Test fun startup() = rule.collect(packageName = TARGET, includeInStartupProfile = true) {
        pressHome()
        startActivityAndWait()
        signInIfNeeded()
        awaitAlbums()
    }

    /** Scrolling Albums, the full player and lyrics: Baseline Profile only. */
    @Test fun journeys() = rule.collect(packageName = TARGET, includeInStartupProfile = false) {
        pressHome()
        startActivityAndWait()
        signInIfNeeded()
        awaitAlbums()
        startSomething()
        flingAlbums()
        playerLyricsBack()
    }

    /**
     * 1.6.7: Settings scrolled to its end, the song menu (on an album and over the full player), and
     * holding and dragging a queue row to the top and the bottom. Baseline Profile only.
     */
    @Test fun smooth() = rule.collect(packageName = TARGET, includeInStartupProfile = false) {
        pressHome()
        startActivityAndWait()
        signInIfNeeded()
        awaitAlbums()
        settingsToEnd()
        openAlbum(arg("menuAlbumA", "White Cover"))
        songMenuOnAlbum()
        startBenchQueue()
        dragQueueOnce(edgeHoldMs = 1_500)
        songMenuOverPlayer()
    }

    /**
     * 1.8.0: pages from the library on the phone: albums, artists and playlists opened, and a search. After
     * [journeys] on the big rig, which leaves time for the library's first full read. Needs a playlist there.
     */
    @Test fun pages() = rule.collect(packageName = TARGET, maxIterations = 6, includeInStartupProfile = false) {
        pressHome()
        startActivityAndWait()
        signInIfNeeded()
        awaitAlbums()
        with(Open) {
            for (page in listOf("openAlbum", "openArtist", "openPlaylist", "searchType")) {
                setup(page)
                measure(page, {}, {})
            }
        }
    }

    /** 1.8.1: Settings' pages, the small menus and the albums in another order, over the song [startSomething] leaves in the player. */
    @Test fun menus() = rule.collect(packageName = TARGET, maxIterations = 5, includeInStartupProfile = false) {
        pressHome()
        startActivityAndWait()
        signInIfNeeded()
        awaitAlbums()
        startSomething()
        with(Menus) { everything() }
    }

    /** 1.8.0: a playlist made, filled, edited (a row dragged, one removed and back) and deleted. Needs a server that may be written to. */
    @Test fun playlists() = rule.collect(packageName = TARGET, maxIterations = 4, includeInStartupProfile = false) {
        pressHome()
        startActivityAndWait()
        signInIfNeeded()
        awaitAlbums()
        with(Lists) { playlistMadeEditedDeleted() }
    }

    /**
     * 1.7.3: the same screens in Liquid Glass with live blur, whose code no journey above runs: a cold start
     * in it (also in the startup profile), Albums, the player and its lyrics, an album's song menu, every tab.
     * The queue comes from [startSomething]. The app stays in Liquid Glass afterwards: run this one last.
     */
    @Test fun liquid() = rule.collect(packageName = TARGET, maxIterations = 6, includeInStartupProfile = true) {
        if (!liquidChosen) {
            pressHome()
            startActivityAndWait()
            signInIfNeeded()
            awaitAlbums()
            theme("Liquid Glass")
            setLiveBlur(true)
            killProcess()
            liquidChosen = true
        }
        pressHome()
        startActivityAndWait()
        awaitAlbums()
        startSomething()
        flingAlbums()
        playerLyricsBack()
        openAlbum(arg("menuAlbumA", "White Cover"))
        songMenuOnAlbum()
        toLibrary()
        for (tab in listOf("Search", "Stats", "Settings", "Library")) {
            tab(tab).checkedClick()
            device.waitForIdle()
            SystemClock.sleep(1_000)
        }
    }

    private var liquidChosen = false

    private fun UiAutomatorTestScope.tab(name: String) =
        fresh { device.findObjects(By.text(name)).maxByOrNull { it.visibleBounds.top } } ?: error("No $name tab")

    private fun UiAutomatorTestScope.theme(name: String) {
        tab("Settings").checkedClick()
        check(device.wait(Until.hasObject(By.text("Appearance")), 10_000)) { "Settings didn't open" }
        fresh { device.findObject(By.text("Appearance")) }.checkedClick()
        check(device.wait(Until.hasObject(By.text("Live glass blur")), 10_000)) { "Appearance didn't open" }
        var tries = 0
        while (!device.hasObject(By.text("Liquid Glass")) && tries++ < 15) {
            val page = device.findObject(By.scrollable(true)) ?: error("Settings doesn't scroll")
            device.clearOfBars(page)
            page.checkedScroll(Direction.DOWN, 0.5f)
        }
        check(device.hasObject(By.text("Liquid Glass"))) { "Settings didn't show the themes" }
        SystemClock.sleep(1_000)
        fresh { device.findObject(By.text(name)) }.checkedClick()
        SystemClock.sleep(2_000)
        tab("Library").checkedClick()
        check(device.wait(Until.hasObject(By.text("Albums")), 10_000))
    }
}
