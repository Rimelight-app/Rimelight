package com.tonihk00.clearplay

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.data.VersionEntry
import com.tonihk00.clearplay.data.VersionHistory
import com.tonihk00.clearplay.ui.settings.CHANGELOG_URL
import com.tonihk00.clearplay.ui.settings.CLEARPLAY_NOTE
import com.tonihk00.clearplay.ui.settings.LAST_CLEARPLAY
import com.tonihk00.clearplay.ui.settings.VersionHistoryScreen
import com.tonihk00.clearplay.ui.settings.dateText
import com.tonihk00.clearplay.ui.theme.ClearPlayTheme
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** What Settings → Version history says must keep up with CHANGELOG.md (Gradle runs this again when either file changes). */
class V181HistoryFileTest {
    private data class Section(val version: String, val date: String?)

    /** Every "## [x.y.z] - date" in order; "Unreleased" is no date. Any other "## " heading that starts like a version is an error, not skipped. */
    private fun sections(changelog: String): List<Section> = changelog.lines().filter { it.startsWith("## ") }.map { line ->
        val m = requireNotNull(Regex("""## \[(\d+\.\d+\.\d+)] - (\d{4}-\d{2}-\d{2}|unreleased)\s*""", RegexOption.IGNORE_CASE).matchEntire(line)) { "a heading this test can't read: $line" }
        Section(m.groupValues[1], m.groupValues[2].takeUnless { it.equals("unreleased", ignoreCase = true) })
    }

    /** Everything wrong between the two, in words. */
    private fun problems(changelog: String, history: List<VersionEntry>): List<String> = buildList {
        val want = sections(changelog)
        val versions = history.map { it.version }
        (want.map { it.version } - versions.toSet()).forEach { add("$it has no entry in ${VersionHistory.FILE}") }
        (versions - want.map { it.version }.toSet()).forEach { add("$it has no section in CHANGELOG.md") }
        if (isEmpty() && versions != want.map { it.version }) add("another order or a version twice: $versions")
        val dates = want.associate { it.version to it.date }
        for (v in history) {
            if (v.version in dates && v.date != dates[v.version]) add("${v.version} is dated ${v.date}, in CHANGELOG.md ${dates[v.version] ?: "unreleased"}")
            if (v.points.size !in 1..3) add("${v.version} has ${v.points.size} points")
            v.points.filter { it.length > 70 }.forEach { add("${v.version}: ${it.length} characters: $it") }
            v.points.filter { it.isBlank() || it != it.trim() }.forEach { add("${v.version}: an empty point or spaces around it") }
        }
    }

    private val changelog = File("../CHANGELOG.md").readText()
    private val history = VersionHistory.parse(File("src/main/assets/${VersionHistory.FILE}").readText())

    @Test fun everyVersionOfTheChangelogHasItsEntry() {
        assertEquals(emptyList<String>(), problems(changelog, history))
        assertTrue("all of them were read", history.size >= 23 && history.last().version == "0.1.0")
        assertTrue("the line about the old name has its place", history.any { it.version == LAST_CLEARPLAY })
        history.mapNotNull { it.credit }.forEach { assertTrue("a GitHub name: $it", Regex("[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}").matches(it)) }
    }

    /** The comparison finds what it is there for. */
    @Test fun itFindsWhatIsWrong() {
        val log = "# x\n## [2.0.0] - Unreleased\n### New\n- a\n## [1.0.0] - 2026-01-02\n"
        val a = VersionEntry("2.0.0", null, listOf("a")); val b = VersionEntry("1.0.0", "2026-01-02", listOf("b"))
        fun wrong(vararg h: VersionEntry) = problems(log, h.toList())
        assertEquals(emptyList<String>(), wrong(a, b))
        assertEquals(listOf("2.0.0 has no entry in version-history.json"), wrong(b))
        assertEquals(listOf("1.5.0 has no section in CHANGELOG.md"), wrong(a, VersionEntry("1.5.0", null, listOf("x")), b))
        assertEquals(1, wrong(b, a).size); assertEquals(1, wrong(a, a, b).size)
        assertEquals(listOf("2.0.0 is dated 2026-02-02, in CHANGELOG.md unreleased"), wrong(a.copy(date = "2026-02-02"), b))
        assertEquals(listOf("1.0.0 is dated null, in CHANGELOG.md 2026-01-02"), wrong(a, b.copy(date = null)))
        assertEquals(listOf("1.0.0 has 0 points"), wrong(a, b.copy(points = emptyList())))
        assertEquals(listOf("1.0.0 has 4 points"), wrong(a, b.copy(points = List(4) { "p" })))
        assertEquals(1, wrong(a, b.copy(points = listOf("x".repeat(71)))).size); assertEquals(0, wrong(a, b.copy(points = listOf("x".repeat(70)))).size)
        assertTrue(runCatching { problems("## [1.0.0]\n", listOf(b)) }.isFailure)
    }
}

/** 1.8.1: the page Settings → Version history. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
class V181HistoryTest {
    @get:Rule val rule = createComposeRule()

    private var history by mutableStateOf<List<VersionEntry>?>(null)
    private val links = ArrayList<String>()
    private var back = 0

    private fun show(h: List<VersionEntry>?, installed: String = "1.8.0") {
        history = h
        rule.setContent { ClearPlayTheme(reduceMotion = true) { Box(Modifier.fillMaxSize()) { VersionHistoryScreen(history, installed, { links += it }, 0.dp) { back++ } } } }
        rule.waitForIdle()
    }

    private fun to(text: String) = rule.onNode(hasScrollAction()).performScrollToNode(hasText(text, substring = true))
    private fun count(text: String) = rule.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().size

    @Test fun eachVersionWithItsDateAndPoints() {
        val all = VersionHistory.read(RuntimeEnvironment.getApplication())
        assertTrue("from the app's own assets", all.size >= 23)
        show(all)
        for (v in all) {
            to(v.points[0])
            // One thing for TalkBack: the version, its date, whether it is installed, and the points.
            val said = rule.onNodeWithText(v.points[0]).fetchSemanticsNode().config.getOrNull(SemanticsProperties.Text).orEmpty().map { it.text }
            assertEquals(listOfNotNull(v.version, v.date?.let(::dateText), "Installed".takeIf { v.version == "1.8.0" }) + v.points, said)
        }
        to(CLEARPLAY_NOTE)
        val note = rule.onNodeWithText(CLEARPLAY_NOTE).fetchSemanticsNode().boundsInRoot
        val under = rule.onNodeWithText(all.first { it.version == LAST_CLEARPLAY }.points[0]).fetchSemanticsNode().boundsInRoot
        assertTrue("right above 1.6.0", under.top >= note.bottom && under.top - note.bottom < 12 * rule.density.density)
        assertEquals("said once", 1, count("was called ClearPlay"))
    }

    @Test fun theTwoLinksAndBack() {
        show(VersionHistory.read(RuntimeEnvironment.getApplication()))
        rule.onNodeWithText("Idea by @dimovvv1").performClick()
        to("Full changelog on GitHub"); rule.onNodeWithText("Full changelog on GitHub").performClick()
        assertEquals(listOf("https://github.com/dimovvv1", "https://github.com/Rimelight-app/Rimelight/blob/android/android/CHANGELOG.md"), links)
        assertEquals(CHANGELOG_URL, links[1])
        rule.onNodeWithContentDescription("Back").performClick(); assertEquals(1, back)
    }

    @Test fun aTestBuildIsItsVersion() {
        show(VersionHistory.read(RuntimeEnvironment.getApplication()), installed = "1.8.1-test2")
        assertEquals(1, count("Installed"))
        rule.onNodeWithText("This page: what changed in every version").assertTextContains("Installed")
    }

    @Test fun aDevelopmentBuildIsNoneOfThem() {
        show(VersionHistory.read(RuntimeEnvironment.getApplication()), installed = "0.1.0-dev")
        to("First release"); assertEquals(0, count("Installed"))
    }

    @Test fun withoutTheFileOnlyTheChangelogIsThere() {
        show(null)
        assertEquals("nothing while it is read", 0, count("Full changelog on GitHub")); assertEquals(1, count("Version history"))
        rule.runOnIdle { history = emptyList() }; rule.waitForIdle()
        assertEquals(1, count("Full changelog on GitHub")); assertEquals(1, count("Version history")); assertEquals(0, count("Idea by"))
    }

    @Test fun aFileThatCantBeReadIsAnEmptyHistory() {
        val app = RuntimeEnvironment.getApplication()
        fun reading(assets: () -> android.content.res.AssetManager) = VersionHistory.read(object : android.content.ContextWrapper(app) { override fun getAssets() = assets() })
        assertEquals(emptyList<VersionEntry>(), reading { throw java.io.IOException("no file") })
        assertTrue(runCatching { VersionHistory.parse("not json") }.isFailure)
        assertEquals("27 Dec 2026", dateText("2026-12-27")); assertEquals("soon", dateText("soon"))
    }
}
