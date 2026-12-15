package com.tonihk00.clearplay

import android.content.ComponentName
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.test.core.app.ApplicationProvider
import com.tonihk00.clearplay.data.api.Song
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 1.6.7: the launcher shortcuts are written in order, one write at a time. Two writes back to
 * back (the startup publish and the app icon switch's republish) used to run at once on
 * Dispatchers.IO, so the first could land last: the shortcuts then pointed at the old icon's
 * launcher entry (on Robolectric's ShortcutManager they could also vanish:
 * V166AppIconTest.shortcutsArePublishedForTheNewAlias's flake). The last write wins.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V167ShortcutsOrderTest {
    private val app = ApplicationProvider.getApplicationContext<android.app.Application>()
    private val old = ComponentName(app, "com.tonihk00.clearplay.icon.Original")
    private val new = ComponentName(app, "com.tonihk00.clearplay.icon.Ocean")

    @Test fun twoWritesBackToBackTheLastOneWins() {
        val song = Song("s1", "Way Bigger", artist = "A")
        repeat(100) { round ->
            val job = SupervisorJob()
            val scope = CoroutineScope(job)
            val entry = java.util.concurrent.atomic.AtomicReference(old)
            val shortcuts = Shortcuts(app, scope) { entry.get() }
            shortcuts.publish(song) // the startup publish (old icon)
            entry.set(new) // the icon switch
            shortcuts.republish() // its republish: this one must be what stays
            runBlocking { job.children.toList().joinAll() }
            val list = runCatching { ShortcutManagerCompat.getDynamicShortcuts(app) }.getOrDefault(emptyList())
            assertEquals("round $round: ${list.map { it.id to it.activity?.className }}", listOf(new.className, new.className, new.className), list.map { it.activity?.className })
            scope.cancel()
        }
    }
}
