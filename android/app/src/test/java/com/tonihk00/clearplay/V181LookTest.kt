package com.tonihk00.clearplay

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performTextInput
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.ui.settings.SettingsPage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner

/** 1.8.1: the menus, the albums' orders and every page of Settings in the whole app, for review and for TalkBack. */
@RunWith(ParameterizedRobolectricTestRunner::class)
class V181LookTest(theme: AppTheme, how: String) : V180Look(theme, how) {
    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0} {1}") fun cases() = all()
    }

    private fun back() { rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }; settle() }
    private fun look(name: String) = step("181-$name")

    @Test fun menus() {
        look("albums")
        tapIcon("Sort albums"); await("the orders") { sees("Most played") }; settle(); look("sort"); back()
        libraryTab("Songs")
        val t = texts().entries.filter { (n, _) -> nd.songs.any { it.title == n } }.minBy { it.value }.key
        rule.runOnUiThread { rule.onAllNodes(hasText(t) and hasClickAction()).fetchSemanticsNodes().first().config[SemanticsActions.OnLongClick].action!!() }
        await("the menu") { sees("Go to album") }; settle(); look("song-menu"); back()
        rule.runOnUiThread { app.openPlayerRequests.tryEmit(Unit) }
        await("the full player") { seesIcon("Queue") }; settle()
        tapIcon("Sleep timer"); settle(); look("sleep"); back()
        if (!seesIcon("Queue menu")) tapIcon("Queue")
        settle(); tapIcon("Queue menu"); await("the menu") { sees("Save queue as a playlist") }; settle(); look("queue-menu")
        tap("Save queue as a playlist"); await("a name") { rule.onAllNodes(hasSetTextAction()).fetchSemanticsNodes().isNotEmpty() }
        rule.onNode(hasSetTextAction()).performTextInput("Tonight"); settle(); look("queue-name")
    }

    @Test fun settings() {
        goTo("Settings"); settle(2_400); look("settings")
        for (page in SettingsPage.entries) if (page != SettingsPage.BitPerfect) {
            open(page)
            if (page == SettingsPage.Streaming) { tap("On Wi-Fi"); settle(); look("quality"); back() }
            // (Its row is on the Playback page.)
            if (page == SettingsPage.Playback) { open(SettingsPage.BitPerfect); back() }
            back()
        }
    }

    private fun scroller() = rule.onAllNodes(androidx.compose.ui.test.hasScrollAction()).fetchSemanticsNodes().last()
    private fun scrolled() = scroller().config[androidx.compose.ui.semantics.SemanticsProperties.VerticalScrollAxisRange].value()
    private fun scroll(by: Float) { val n = scroller(); rule.runOnUiThread { n.config[SemanticsActions.ScrollBy].action!!(0f, by) }; settle() }

    /** The version history, and that Settings is where it was after both ways back. */
    @Test fun history() {
        goTo("Settings"); settle(2_400)
        if (how != "plain" && how != "rtl") scroll(5_000f)
        val at = scrolled()
        assertTrue("$how: scrolled $at", how == "plain" || how == "rtl" || at > 0f)
        look("settings-end")
        for (way in listOf<() -> Unit>({ back() }, { tapIcon("Back") })) {
            tap("Version history"); await("the list") { sees("1.8.0") || sees("1.8.1") }; settle(2_400); look("history")
            repeat(if (how == "plain") 2 else 4) { scroll(900f) }
            look("history-further")
            repeat(40) { if (!sees("Full changelog on GitHub")) scroll(900f) }
            scroll(5_000f); assertTrue(sees("Full changelog on GitHub")); look("history-end")
            way(); settle(2_400)
            assertTrue(sees("About Rimelight")); assertEquals("$how: Settings is where it was", at, scrolled(), 1f)
        }
    }

    private fun open(page: SettingsPage) {
        var i = 0
        // On a small screen the row may lie further down.
        while (page.title !in texts() && i++ < 8) {
            val n = rule.onAllNodes(androidx.compose.ui.test.hasScrollAction()).fetchSemanticsNodes().last()
            rule.runOnUiThread { n.config[SemanticsActions.ScrollBy].action!!(0f, 300f) }
            settle()
        }
        tap(page.title); await(page.title) { seesIcon("Back") }; settle(2_400); look("settings-${page.name.lowercase()}")
    }
}
