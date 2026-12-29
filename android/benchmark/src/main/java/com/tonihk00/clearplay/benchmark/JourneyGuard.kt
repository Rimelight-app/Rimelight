package com.tonihk00.clearplay.benchmark

import android.app.KeyguardManager
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.PowerManager
import android.view.MotionEvent
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Direction
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2

/** Physical tests enter only through the dedicated, host-paired rule-free test. */
internal object JourneyGuard {
    const val APP = "com.tonihk00.clearplay.rtest"
    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()
    private val device get() = UiDevice.getInstance(instrumentation)
    private fun shell(command: String) = device.executeShellCommand(command).trim()
    val emulator by lazy {
        Build.HARDWARE in setOf("ranchu", "goldfish") &&
            (shell("getprop ro.kernel.qemu") == "1" || shell("getprop ro.boot.qemu") == "1")
    }
    private var armed = false
    private var gestureWindow: Int? = null

    fun arm() {
        check(!emulator && !armed)
        val serial = arg("serial", "")
        JourneyPolicy.session(serial, shell("getprop ro.serialno"), arg("target", ""), arg("fixture", ""), arg("journey", ""))
        check(arg("class", "") == PhoneBenchmarks::class.java.name + "#journey")
        check(arg("queueAlbums", "") == "" && arg("queuePlaylist", "") == "")
        check(arg("pauseQueue", "") == "true")
        check(Regex("""\bvolume is 0\b""").containsMatchIn(shell("cmd media_session volume --stream 3 --get")))
        armed = true
        before()
    }

    fun disarm() {
        gestureWindow = null
        armed = false
    }

    /** Fresh UIAutomator root for each injected event, including while a finger is down. */
    private fun active(): Int {
        check(armed)
        val ctx = instrumentation.context
        val root = checkNotNull(instrumentation.uiAutomation.rootInActiveWindow)
        JourneyPolicy.screen(
            ctx.getSystemService(PowerManager::class.java)?.isInteractive == true,
            ctx.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked != false,
            device.displayRotation, device.displayWidth, device.displayHeight,
            root.packageName?.toString(), root.isVisibleToUser,
        )
        return root.windowId
    }

    fun before(node: UiObject2? = null): Int {
        if (emulator) return -1
        check(armed)
        if (node != null) check(node.applicationPackage == APP)
        if (arg("journey", "") != "continueTen") {
            check(!device.hasObject(By.pkg(APP).text(java.util.regex.Pattern.compile("Continue here|Continue|Pause here"))))
        }
        JourneyPolicy.top(script("dumpsys activity activities | grep topResumedActivity"))
        return active()
    }

    /** The launcher is in front and nothing else: only then may the app come back by itself. */
    fun launcherShows(): Boolean {
        check(armed || emulator)
        return script("dumpsys activity activities | grep topResumedActivity | grep -cE 'com.motorola.launcher3/|com.android.launcher3/|nexuslauncher/'") == "1"
    }

    /**
     * UiDevice.executeShellCommand passes a pipe as a literal argument. Filter
     * inside a fixed shell script so other activity records never enter the test.
     */
    private fun script(line: String): String {
        check(Build.VERSION.SDK_INT >= 31)
        val pipes = instrumentation.uiAutomation.executeShellCommandRw("sh")
        return ParcelFileDescriptor.AutoCloseInputStream(pipes[0]).use { output ->
            ParcelFileDescriptor.AutoCloseOutputStream(pipes[1]).use { it.write("$line\nexit\n".toByteArray()) }
            output.bufferedReader().readText().trim()
        }
    }

    fun touch(action: Int) {
        if (emulator) return
        if (action == MotionEvent.ACTION_DOWN) gestureWindow = before()
        check(active() == gestureWindow)
        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) gestureWindow = null
    }
}

internal fun UiObject2.checkedClick() {
    JourneyGuard.before(this)
    click()
}

internal fun UiObject2.checkedLongClick() {
    JourneyGuard.before(this)
    longClick()
}

internal fun UiObject2.checkedScroll(direction: Direction, amount: Float) {
    JourneyGuard.before(this)
    scroll(direction, amount)
}

/**
 * One step down a page. The finger stays clear of the mini player and the tab bar: a plain scroll() starts at 90 % of the
 * screen's height, on a tall phone that is the tab bar, and the page doesn't move.
 */
internal fun UiObject2.checkedStepDown(screenHeight: Int) {
    JourneyGuard.before(this)
    val b = visibleBounds
    setGestureMargins(0, maxOf(0, (screenHeight * .22).toInt() - b.top), 0, maxOf(0, b.bottom - (screenHeight * .70).toInt()))
    scroll(Direction.DOWN, 0.8f)
}

internal fun UiObject2.checkedFling(direction: Direction, speed: Int? = null) {
    JourneyGuard.before(this)
    if (speed == null) fling(direction) else fling(direction, speed)
}

internal fun UiDevice.checkedClick(x: Int, y: Int) {
    JourneyGuard.before()
    check(click(x, y))
}

internal fun UiDevice.checkedBack() {
    JourneyGuard.before()
    // pressBack also waits a second for the page to change, which a busy emulator can miss; the journeys check the page themselves.
    check(pressBack() || JourneyGuard.emulator)
}

internal fun UiObject2.checkedText(value: String) {
    JourneyGuard.before(this)
    text = value
}


/** Pure predicates shared by the device guard and offline failure simulations. */
internal object JourneyPolicy {
    private const val BASE = "com.tonihk00.clearplay"
    private val permitted = setOf("$BASE.MainActivity", "$BASE.icon.Original", "$BASE.icon.Inverted")

    /** What may run on the owner's own server: pages are opened and searched, nothing is played, liked or saved. */
    private val readOnly = setOf("openAlbum", "openArtist", "searchType")

    fun session(expected: String, actual: String, target: String, fixture: String, journey: String = "") {
        check(expected.isNotBlank() && expected == actual && !actual.startsWith("emulator-"))
        check(target == JourneyGuard.APP)
        check(fixture == "loopback-4534" || (fixture == "own-readonly" && journey in readOnly))
    }

    fun screen(on: Boolean, locked: Boolean, rotation: Int, width: Int, height: Int, pkg: String?, visible: Boolean) {
        check(on && !locked && rotation == 0 && width > 0 && width < height)
        check(pkg == JourneyGuard.APP && visible)
    }

    fun top(line: String) {
        check(line.lines().size == 1 && "topResumedActivity=" in line)
        val component = line.split(Regex("""\s+""")).single { '/' in it }
        check(component.substringBefore('/') == JourneyGuard.APP)
        val name = component.substringAfter('/')
        check((if (name.startsWith('.')) BASE + name else name) in permitted)
    }
}

/**
 * A lookup that reads the bounds of nodes it found: retried when a node went stale in between
 * (the page was still animating), up to five times, 200 ms apart.
 */
internal inline fun <T> fresh(block: () -> T): T {
    repeat(5) {
        try {
            return block()
        } catch (e: androidx.test.uiautomator.StaleObjectException) {
            android.os.SystemClock.sleep(200)
        }
    }
    return block()
}
