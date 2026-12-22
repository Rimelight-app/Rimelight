package com.tonihk00.clearplay.ui.liquid

import android.os.SystemClock
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.changedToDown
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.Velocity
import dev.chrisbanes.haze.ExperimentalHazeApi
import dev.chrisbanes.haze.HazeInputSharing
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.hazeSource
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/** The page's motion, for glass that can rest while the page moves (the hidden tab lens). */
internal val LocalPageMotion = androidx.compose.runtime.staticCompositionLocalOf<PageMotion?> { null }

/** How long the page stays "moving" after its last scroll step, or after a tap lifts. */
internal const val PageSettleMs = 1_500L

/**
 * A finger on the page that hasn't scrolled for this much less than the phone's long-press time makes
 * the page share, so it is ready when the press opens its menu. Until 1.7.2 it shared after 200 ms: a
 * finger that rested a moment before it dragged, or that started slowly, then moved a page that was
 * just switching to a full-screen layer (Moto: up to 4 frames missed in a row at each such drag).
 */
internal const val PageHoldLeadMs = 60L

/** Never sooner than this, however short the long press. */
internal const val PageHoldLeastMs = 200L

/** A finger rests this long before the page wakes the GPU for it ([PageMotion.waking]). */
internal const val PageWakeMs = 50L

/** The page stops sharing this long after the last reason to share ended (it is still by then). */
internal const val PageUnshareMs = 600L

/**
 * The page's motion and whether it shares its Haze input.
 *
 * [moving]: from a finger down on the page, through any drag, fling or overscroll (nested scroll
 * from every list under the page), until [PageSettleMs] after the last step or after a tap lifts.
 *
 * [shared]: only while glass moves over a still page and samples it many times: a finger on the
 * tab bar (its lens), a finger held still on the page for [holdMs] (a long press opens a
 * menu), or a sheet over the page; and [PageUnshareMs] after the last of these ended. A finger
 * that scrolls after all is no reason any more. Scrolling itself never switches it: each switch
 * costs heavy GPU frames (the full-page layer rendered, or every glass's own input set up again),
 * and with a switch at each stroke they landed on the stroke's first frames.
 * Only the changes are state writes; the steps in between are plain fields.
 */
internal class PageMotion(
    private val scope: CoroutineScope,
    longPressMs: Long = 400,
    private val now: () -> Long = SystemClock::uptimeMillis,
) : NestedScrollConnection {
    /** How long a finger rests on the page before it counts as held (see [PageHoldLeadMs]). */
    val holdMs = maxOf(PageHoldLeastMs, longPressMs - PageHoldLeadMs)
    var moving by mutableStateOf(false)
        private set
    var shared by mutableStateOf(false)
        private set
    /**
     * A finger has rested on the page for [PageWakeMs] and may drag it any moment: the page and the
     * glass over it draw themselves over and over, the same picture. A phone's GPU idles at its lowest
     * clock and takes about ten heavy frames to speed up; those were the first frames of the drag,
     * each two to four screen refreshes late (Moto). A finger that drags or taps at once wakes nothing.
     */
    var waking by mutableStateOf(false)
        private set
    private var dockHeld = false
    private var pageHeld = false
    private var overlay = false
    private var holdJob: Job? = null
    private var unshareJob: Job? = null
    private var last = 0L
    private var downAt = 0L
    private var pressed = false
    private var selects = false
    private var scrolled = false
    private var running = false

    fun down() {
        downAt = now()
        last = downAt
        pressed = true
        selects = false
        scrolled = false
        waking = false
        start()
        holdJob?.cancel()
        holdJob = scope.launch {
            delay(PageWakeMs)
            waking = true
            delay(holdMs - PageWakeMs)
            waking = false
            if (pressed && !scrolled && !selects) {
                pageHeld = true
                reshare()
            }
        }
    }

    /**
     * The finger that just came down is on an album grid, where a long press selects and opens no
     * menu: nothing to get ready for. Sharing there only made the drag after it heavier (Moto: 11 ms
     * of GPU a frame instead of 9).
     */
    fun selects() {
        selects = pressed
    }

    fun up() {
        if (!pressed) return
        pressed = false
        waking = false
        // A long press already counts as still: keep it so (its menu opens over a still page).
        if (scrolled || moving) last = now()
        holdJob?.cancel()
        if (pageHeld) {
            pageHeld = false
            reshare()
        }
    }

    /** [along]: the page itself moved, not a row across it. */
    internal fun step(along: Boolean = true) {
        last = now()
        scrolled = true
        waking = false
        start()
        if (holdJob?.isActive == true) holdJob?.cancel()
        if (pageHeld && along) {
            pageHeld = false
            reshare()
        }
    }

    /** A finger is on the tab bar (its lens may move over the still page). */
    fun dock(down: Boolean) {
        if (dockHeld == down) return
        dockHeld = down
        reshare()
    }

    /** A sheet (the song menu, a dialog) is over the page. */
    fun overlay(showing: Boolean) {
        if (overlay == showing) return
        overlay = showing
        reshare()
    }

    private fun reshare() {
        if (dockHeld || pageHeld || overlay) {
            unshareJob?.cancel()
            unshareJob = null
            if (!shared) {
                shared = true
                pageMark("Rimelight.page.share")
            }
        } else if (shared && unshareJob == null) {
            unshareJob = scope.launch {
                delay(PageUnshareMs)
                unshareJob = null
                if (!dockHeld && !pageHeld && !overlay) {
                    shared = false
                    pageMark("Rimelight.page.unshare")
                }
            }
        }
    }

    private fun start() {
        if (!moving) {
            moving = true
            pageMark("Rimelight.page.move")
        }
        if (running) return
        running = true
        scope.launch {
            try {
                while (true) {
                    val t = now()
                    val left = when {
                        pressed && !scrolled -> holdMs - (t - downAt)
                        pressed -> PageSettleMs
                        else -> PageSettleMs - (t - last)
                    }
                    if (left <= 0) break
                    delay(minOf(left, PageHoldLeastMs))
                }
                moving = false
                pageMark("Rimelight.page.rest")
            } finally {
                running = false
            }
        }
    }

    override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
        step(along = available.y != 0f)
        return Offset.Zero
    }

    override suspend fun onPreFling(available: Velocity): Velocity {
        step(along = false)
        return Velocity.Zero
    }

    override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity {
        step(along = false)
        return Velocity.Zero
    }
}

@Composable
internal fun rememberPageMotion(): PageMotion {
    val scope = rememberCoroutineScope()
    val longPress = androidx.compose.ui.platform.LocalViewConfiguration.current.longPressTimeoutMillis
    return remember(scope, longPress) { PageMotion(scope, longPress) }
}

/**
 * The page as the bars' Haze source. Liquid Glass shares one full-page input between the
 * bars, the tab lens and the sheets only while glass moves over the still page
 * ([PageMotion.shared]: a moving lens or sheet then samples it without redrawing the page).
 * Otherwise each glass reads just the page under itself, as Glass does: a shared input is a
 * full-screen layer the page redraws into on every scrolled frame, which made scrolling
 * GPU-bound under the bars. Glass keeps Haze's default. Reads [PageMotion.shared] here only,
 * so a change recomposes this box, not the app.
 */
@OptIn(ExperimentalHazeApi::class)
@Composable
internal fun HazePage(
    haze: HazeState,
    liquid: Boolean,
    motion: PageMotion,
    modifier: Modifier,
    after: Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    val source = if (liquid) {
        val frames = remember { mutableIntStateOf(0) }
        LaunchedEffect(motion) {
            snapshotFlow { motion.waking }.collectLatest { if (it) while (true) withFrameNanos { frames.intValue++ } }
        }
        Modifier.hazeSource(haze, inputSharing = if (motion.shared) HazeInputSharing.Always else HazeInputSharing.Never)
            // Inside the source, in a layer of its own: redrawn, it makes every glass sample again, as a scroll does.
            .graphicsLayer {}.drawWithContent { frames.intValue; drawContent() }
            .nestedScroll(motion)
            .pointerInput(motion) {
                // Observe only (Initial pass, nothing consumed): the page's own gestures are untouched.
                awaitPointerEventScope {
                    while (true) {
                        val e = awaitPointerEvent(PointerEventPass.Initial)
                        when {
                            e.changes.any { it.changedToDown() } && e.changes.count { it.pressed } == 1 -> motion.down()
                            e.changes.none { it.pressed } -> motion.up()
                        }
                    }
                }
            }
    } else Modifier.hazeSource(haze)
    Box(modifier.then(source).then(after), content = content)
}

/** Tells [motion] while a finger is on the dock (observed on the Initial pass, nothing consumed). */
internal fun dockPresses(motion: PageMotion): Modifier = Modifier.pointerInput(motion) {
    awaitPointerEventScope {
        while (true) {
            val e = awaitPointerEvent(PointerEventPass.Initial)
            motion.dock(e.changes.any { it.pressed })
        }
    }
}

/** A zero-length trace section: when the page starts and stops moving (measurement aid). */
private fun pageMark(name: String) {
    android.os.Trace.beginSection(name)
    android.os.Trace.endSection()
}
