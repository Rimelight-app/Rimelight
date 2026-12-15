package com.tonihk00.clearplay.benchmark

import android.os.SystemClock
import androidx.benchmark.macro.BaselineProfileMode
import androidx.benchmark.macro.CompilationMode
import androidx.benchmark.macro.ExperimentalMetricApi
import androidx.benchmark.macro.FrameTimingMetric
import androidx.benchmark.macro.TraceSectionMetric
import androidx.benchmark.macro.junit4.MacrobenchmarkRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.By
import com.tonihk00.clearplay.benchmark.Journeys.signInIfNeeded
import com.tonihk00.clearplay.benchmark.Smooth.dragQueueOnce
import com.tonihk00.clearplay.benchmark.Smooth.gfxFrames
import com.tonihk00.clearplay.benchmark.Smooth.openAlbum
import com.tonihk00.clearplay.benchmark.Smooth.openQueue
import com.tonihk00.clearplay.benchmark.Smooth.songMenuOnAlbum
import com.tonihk00.clearplay.benchmark.Smooth.songMenuOverPlayer
import com.tonihk00.clearplay.benchmark.Smooth.startBenchQueue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * 1.6.7's smoothness benchmarks (FrameTimingMetric: frameDurationCpuMs, frameOverrunMs), written
 * so they run on 1.6.6 and 1.6.7 alike. On the owner's phone they run with `am instrument` only
 * (never Gradle: its connected tasks install the real app's package), with the arguments
 *   target=com.tonihk00.clearplay.rtest  compilation=ignore (the build is speed-profile compiled by hand)
 *   menuAlbumA / menuAlbumB  (the album pages the song menu opens over; rig defaults White / Red Cover)
 *   queuePlaylist or queueAlbums  (the queue for the drag; rig default the album "Big Album"; pauseQueue=true on the rig (6-second songs))
 *   loopSeconds  (dragQueueLoop's length, default 180: one iteration per minute)
 * Haze work is counted from its own trace sections (HazeSource.record, HazeBackdrop.draw,
 * HazeSurfaces.portable): queueIdle must show none while nothing is held.
 */
@OptIn(ExperimentalMetricApi::class, androidx.benchmark.macro.ExperimentalMacrobenchmarkApi::class)
@RunWith(AndroidJUnit4::class)
class SmoothBenchmarks {
    @get:Rule val rule = MacrobenchmarkRule()

    private val compilation: CompilationMode
        get() = if (arg("compilation", "partial") == "ignore") CompilationMode.Ignore()
        else CompilationMode.Partial(BaselineProfileMode.UseIfAvailable)

    private val iterations get() = arg("iterations", "5").toInt()

    private fun hazeMetrics() = listOf(
        TraceSectionMetric("HazeSource.record", TraceSectionMetric.Mode.Count, label = "hazeSourceRecord"),
        TraceSectionMetric("HazeBackdrop.draw", TraceSectionMetric.Mode.Count, label = "hazeBackdropDraw"),
        TraceSectionMetric("HazeSurfaces.portable", TraceSectionMetric.Mode.Count, label = "hazeSurfaces"),
        TraceSectionMetric("HazeBlur-createRenderEffect", TraceSectionMetric.Mode.Count, label = "hazeCreateRenderEffect"),
    )

    private fun androidx.benchmark.macro.MacrobenchmarkScope.launch() {
        startActivityAndWait()
        // The full player or a sheet hides the tab bar from accessibility: nothing to sign in then.
        if (device.findObject(By.desc("Lyrics")) == null && device.findObject(By.text("Go to album")) == null) signInIfNeeded()
    }

    private val androidx.benchmark.macro.MacrobenchmarkScope.somethingLoaded
        get() = device.findObject(By.desc("Next")) != null || device.findObject(By.desc("Lyrics")) != null

    private fun songMenu(albumArg: String, default: String) = rule.measureRepeated(
        packageName = TARGET,
        metrics = listOf(FrameTimingMetric()) + hazeMetrics(),
        compilationMode = compilation,
        startupMode = null,
        iterations = iterations,
        setupBlock = {
            launch()
            openAlbum(arg(albumArg, default))
        },
    ) {
        songMenuOnAlbum()
    }

    /** The song menu over an album page (the owner's NITROUS on the phone). */
    @Test fun songMenuA() = songMenu("menuAlbumA", "White Cover")

    /** The song menu over a second album page (HEROES & VILLAINS on the phone). */
    @Test fun songMenuB() = songMenu("menuAlbumB", "Red Cover")

    /** The song menu over the full player (opened from its queue: hold a row still, let go). */
    @Test fun songMenuPlayer() = rule.measureRepeated(
        packageName = TARGET,
        metrics = listOf(FrameTimingMetric()) + hazeMetrics(),
        compilationMode = compilation,
        startupMode = null,
        iterations = iterations,
        setupBlock = {
            launch()
            if (!somethingLoaded) startBenchQueue()
            openQueue()
            // Paused: the rig's songs are seconds long, and a song ending while the row is held moves
            // the queue under the finger (no menu opens; 1.6.7 run 2, twice in eight runs).
            device.findObject(By.desc("Pause"))?.click()
            SystemClock.sleep(500)
        },
    ) {
        songMenuOverPlayer()
    }

    /** Hold a queue row in the middle, drag it to the top edge (3 s), then the bottom edge (3 s), drop. */
    @Test fun dragQueue() = rule.measureRepeated(
        packageName = TARGET,
        metrics = listOf(FrameTimingMetric()) + hazeMetrics(),
        compilationMode = compilation,
        startupMode = null,
        iterations = iterations,
        setupBlock = {
            launch()
            // The same queue, from the same song, every iteration (the last drop reordered it).
            startBenchQueue()
        },
    ) {
        dragQueueOnce()
    }

    /** The queue open, nothing held, 30 s: frames drawn and any Haze work (there must be none). */
    @Test fun queueIdle() = rule.measureRepeated(
        packageName = TARGET,
        metrics = listOf(FrameTimingMetric()) + hazeMetrics(),
        compilationMode = compilation,
        startupMode = null,
        iterations = arg("idleIterations", "3").toInt(),
        setupBlock = {
            launch()
            if (!somethingLoaded) startBenchQueue()
            openQueue()
            SystemClock.sleep(1_500)
        },
    ) {
        gfxFrames(reset = true)
        SystemClock.sleep(30_000)
        Smooth.log("queueIdle frames=${gfxFrames(reset = false)}")
    }

    /**
     * The heat check: dragQueue over and over for `loopSeconds` (default 180), one iteration per
     * minute, so the last iteration is the loop's last minute.
     */
    @Test fun dragQueueLoop() {
        val seconds = arg("loopSeconds", "180").toInt()
        rule.measureRepeated(
            packageName = TARGET,
            metrics = listOf(FrameTimingMetric()) + hazeMetrics(),
            compilationMode = compilation,
            startupMode = null,
            iterations = maxOf(1, (seconds + 59) / 60),
            setupBlock = {
                if (device.findObject(By.textStartsWith("Queue ·")) == null) {
                    launch()
                    startBenchQueue()
                }
            },
        ) {
            val end = SystemClock.uptimeMillis() + minOf(60, seconds) * 1_000L
            var n = 0
            while (SystemClock.uptimeMillis() < end) {
                dragQueueOnce()
                n++
                // 1.6.6 loses the drag at the top: put the queue panel back if it closed.
                if (device.findObject(By.textStartsWith("Queue ·")) == null) openQueue()
            }
            Smooth.log("dragQueueLoop minute: $n drags")
        }
    }
}
