package com.tonihk00.clearplay.benchmark

import android.os.Build
import android.os.SystemClock
import androidx.test.uiautomator.By
import androidx.test.uiautomator.BySelector
import androidx.test.uiautomator.Direction
import androidx.test.uiautomator.UiAutomatorTestScope
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import com.tonihk00.clearplay.benchmark.Journeys.fail
import com.tonihk00.clearplay.benchmark.Scroll.libraryTab
import com.tonihk00.clearplay.benchmark.Smooth.openAlbum
import com.tonihk00.clearplay.benchmark.Smooth.toLibrary

/** 1.8.0: a playlist is made, filled, edited and deleted again. It writes to the server: for the emulator and the rig only. */
internal object Lists {
    private const val NAME = "A Profile list" // (the tab is in the order of the names)
    private const val APP = JourneyGuard.APP

    private fun UiAutomatorTestScope.see(what: BySelector, name: String): UiObject2 = device.wait(Until.findObject(what.pkg(APP)), 10_000) ?: fail("No $name")
    private fun UiAutomatorTestScope.click(what: BySelector, name: String) {
        see(what, name).checkedClick()
        device.waitForIdle()
        SystemClock.sleep(900)
    }

    fun UiAutomatorTestScope.playlistMadeEditedDeleted() {
        check(Build.HARDWARE == "ranchu") { "Only on the emulator" }
        libraryTab("Playlists")
        click(By.text("New playlist"), "New playlist")
        see(By.clazz("android.widget.EditText"), "name field").checkedText(NAME)
        SystemClock.sleep(500)
        click(By.text("Save"), "Save")
        see(By.text(NAME), NAME)
        openAlbum(arg("menuAlbumA", "White Cover"))
        click(By.desc("Add to playlist"), "Add to playlist")
        click(By.text(NAME), "$NAME in the sheet")
        toLibrary()
        libraryTab("Playlists")
        click(By.text(NAME), NAME)
        click(By.desc("Edit playlist"), "Edit playlist")
        see(By.text("Done"), "Done")
        // The second row to the bottom edge, where the list scrolls by itself, and to the top.
        fun rows() = fresh { device.findObjects(By.pkg(APP).descStartsWith("Remove ")).map { it.visibleBounds }.sortedBy { it.top } }
        val row = rows().getOrNull(1) ?: fail("No rows")
        val f = Smooth.Finger(device.displayWidth / 3, row.centerY())
        f.hold(android.view.ViewConfiguration.getLongPressTimeout() + 250L)
        f.move((device.displayHeight * .76).toInt(), 900)
        f.hold(1_200)
        f.move((device.displayHeight * .15).toInt(), 1_200)
        f.hold(1_200)
        f.up()
        SystemClock.sleep(1_800)
        click(By.descStartsWith("Remove "), "Remove")
        click(By.text("Undo"), "Undo")
        SystemClock.sleep(1_500)
        click(By.text("Done"), "Done")
        click(By.desc("Edit playlist"), "Edit playlist")
        for (up in 0 until 4) { // the buttons are at the top of the page
            if (device.hasObject(By.pkg(APP).text("Delete"))) break
            fresh { device.findObjects(By.scrollable(true)).maxByOrNull { it.visibleBounds.height() } }?.checkedFling(Direction.UP)
            device.waitForIdle()
        }
        click(By.text("Delete"), "Delete")
        click(By.text("Delete"), "Delete in the question")
        if (device.wait(Until.gone(By.pkg(APP).text(NAME)), 10_000) != true) fail("$NAME is still there")
        toLibrary()
    }
}
