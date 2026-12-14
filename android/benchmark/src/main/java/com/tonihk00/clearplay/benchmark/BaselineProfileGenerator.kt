package com.tonihk00.clearplay.benchmark

import androidx.benchmark.macro.junit4.BaselineProfileRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.tonihk00.clearplay.benchmark.Journeys.awaitAlbums
import com.tonihk00.clearplay.benchmark.Journeys.flingAlbums
import com.tonihk00.clearplay.benchmark.Journeys.playerLyricsBack
import com.tonihk00.clearplay.benchmark.Journeys.signInIfNeeded
import com.tonihk00.clearplay.benchmark.Journeys.startSomething
import com.tonihk00.clearplay.benchmark.Smooth.dragQueueOnce
import com.tonihk00.clearplay.benchmark.Smooth.openAlbum
import com.tonihk00.clearplay.benchmark.Smooth.settingsToEnd
import com.tonihk00.clearplay.benchmark.Smooth.songMenuOnAlbum
import com.tonihk00.clearplay.benchmark.Smooth.songMenuOverPlayer
import com.tonihk00.clearplay.benchmark.Smooth.startBenchQueue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Generates the Baseline Profile and startup profile (app/src/main/baseline-prof.txt) from the
 * same journeys the benchmarks measure. Run by hand before a release:
 *   ./gradlew :app:generateBaselineProfile   (device or emulator connected, rig server reachable)
 * [smooth] needs the big rig's albums (Big Album, White Cover): pass its address, e.g.
 *   -Pandroid.testInstrumentationRunnerArguments.cpServer=10.0.2.2:4534 (and pauseQueue=true there).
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
        flingAlbums()
        startSomething()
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
}
