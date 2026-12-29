package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import coil3.SingletonImageLoader
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.api.Playlist
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The app as it looks: plain, with 200 % text, right to left, held sideways and on a small phone, in both themes.
 * [step] takes a picture for review and looks at what TalkBack gets: a name for everything that can be tapped, 48 dp of room.
 */
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
abstract class V180Look(protected val theme: AppTheme, protected val how: String, nd: V180Server = V180Server(V180Server.big(40))) : V180App(nd) {
    companion object {
        fun all() = AppTheme.entries.flatMap { t -> listOf("plain", "large", "rtl", "land", "small").map { arrayOf<Any>(t, it) } }
    }

    protected fun shot(name: String) = rule.activity.window.decorView.captureRoboImage("build/screens/v180-$name-${if (theme == AppTheme.Glass) "glass" else "liquid"}${if (how == "plain") "" else "-$how"}.png")

    protected open fun lists(): List<Playlist> = emptyList()

    @OptIn(coil3.annotation.DelicateCoilApi::class)
    @Before fun covers() {
        if (how == "large") org.robolectric.RuntimeEnvironment.setFontScale(2f)
        if (how == "land") org.robolectric.RuntimeEnvironment.setQualifiers("w880dp-h400dp-land-xhdpi")
        if (how == "small") { org.robolectric.RuntimeEnvironment.setQualifiers("w360dp-h640dp-xhdpi"); org.robolectric.RuntimeEnvironment.setFontScale(1.3f) }
        if (how == "rtl") org.robolectric.RuntimeEnvironment.setQualifiers("+ar-ldrtl")
        SingletonImageLoader.setUnsafe(app.newImageLoader(app))
        SingletonImageLoader.get(app).diskCache!!.clear()
        nd.pictures = { id, size ->
            val s = size ?: 700
            val h = (id.hashCode() and 0xffff) % 360f
            val b = Bitmap.createBitmap(s, s, Bitmap.Config.ARGB_8888)
            Canvas(b).drawPaint(Paint().apply { shader = LinearGradient(0f, 0f, s.toFloat(), s.toFloat(), Color.HSVToColor(floatArrayOf(h, .6f, .8f)), Color.HSVToColor(floatArrayOf((h + 50) % 360, .8f, .35f)), Shader.TileMode.CLAMP) })
            java.io.ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        }
        nd.playlists = lists()
        signIn()
        run { app.settings.update { it.copy(theme = theme) } }
        show()
        plays(nd.songs, 3)
        settle()
    }

    private fun name(n: SemanticsNode): String =
        (n.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty() + n.config.getOrNull(SemanticsProperties.Text).orEmpty().map { it.text } +
            listOfNotNull(n.config.getOrNull(SemanticsProperties.EditableText)?.text) + n.children.map(::name)).filter { it.isNotBlank() }.joinToString(" ")

    /** What can be tapped on screen without a name, and what gives a finger less than 48 dp. */
    protected fun talkBack(what: String) {
        val root = rule.onRoot().fetchSemanticsNode().boundsInRoot
        val px = rule.density.density
        val taps = rule.onAllNodes(hasClickAction()).fetchSemanticsNodes(atLeastOneRootRequired = false)
            .filter { it.boundsInRoot.width > 0f && it.boundsInRoot.height > 0f }
        assertEquals("$what: without a name", emptyList<String>(), taps.filter { name(it).isBlank() }.map { "${it.boundsInRoot}" })
        // A round button that had to give way to its neighbours is no longer round.
        assertEquals("$what: squeezed", emptyList<String>(), taps.filter { it.config.getOrNull(SemanticsProperties.ContentDescription) != null && it.size.height in 1..(60 * px).toInt() && it.size.width < it.size.height - 1 }.map { "${name(it)} ${it.size}" })
        // (What is partly off the screen or under a bar shows only a part of itself.)
        val whole = taps.filter { it.touchBoundsInRoot.let { b -> b.left > root.left && b.top > root.top && b.right < root.right && b.bottom < root.bottom } && it.size.height <= it.boundsInRoot.height + 1 }
        assertEquals("$what: too small for a finger", emptyList<String>(), whole.filter { it.touchBoundsInRoot.run { minOf(width, height) } < 48 * px - 1 }.map { "${name(it)} ${it.touchBoundsInRoot.size / px}" })
    }

    protected fun step(name: String) { shot(name); talkBack(name) }
}

/** 1.8.0 (F2, F3): each playlist screen, for review. */
@RunWith(ParameterizedRobolectricTestRunner::class)
class V180PlaylistLookTest(theme: AppTheme, how: String) : V180Look(theme, how) {
    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0} {1}") fun cases() = all()
    }

    override fun lists(): List<Playlist> {
        fun list(id: String, name: String, from: Int, n: Int, day: Int, readonly: Boolean = false) =
            Playlist(id, name, songCount = n, duration = n * 180, owner = "toni", changed = "2026-12-%02dT10:00:00Z".format(day), coverArt = "pl-$id", readonly = readonly, entry = nd.songs.drop(from).take(n))
        return listOf(list("a", "Evening walk", 0, 12, 20), list("b", "For the long drive to the sea and back again", 5, 30, 22), list("c", "Kitchen", 2, 7, 10), list("d", "Smart: most played", 0, 9, 23, readonly = true))
    }

    private fun hold(title: String) = rule.runOnUiThread {
        rule.onAllNodes(hasText(title) and hasClickAction()).fetchSemanticsNodes().first().config[SemanticsActions.OnLongClick].action!!()
    }

    @Test fun look() {
        libraryTab("Playlists")
        await("the lists") { sees("Evening walk") }
        settle(); step("lists")
        tap("New playlist"); settle(); step("new-empty")
        rule.onNode(hasSetTextAction()).performTextInput("Road trip"); settle(); step("new-named")
        tap("Cancel")
        libraryTab("Songs")
        val t = texts().entries.filter { (n, _) -> nd.songs.any { it.title == n } }.minBy { it.value }.key
        hold(t); await("menu") { sees("Go to album") }; settle(); step("song-menu")
        tapIcon("Add to playlist"); await("the sheet") { sees("Kitchen") }; settle(); step("add")
        scrollTo(3) // (in the sheet)
        tap("Kitchen"); await("said") { texts().keys.any { it.startsWith("Added to") } }
        repeat(20) { rule.mainClock.advanceTimeByFrame() }; step("added")
        await("gone") { texts().keys.none { it.startsWith("Added to") } }; settle()
        rule.runOnUiThread { app.playbackMessages.tryEmit(com.tonihk00.clearplay.ui.library.addedText("For the long drive to the sea and back again", 30, com.tonihk00.clearplay.data.library.PlaylistEdits.Added(30, 30))) }
        await("said") { texts().keys.any { it.startsWith("Added to") } }; repeat(20) { rule.mainClock.advanceTimeByFrame() }; step("toast")
        settle()
        libraryTab("Playlists"); tap("Evening walk"); await("page") { seesIcon("Edit playlist") }; settle(); step("page")
        tapIcon("Edit playlist"); settle(); step("edit")
        if (how == "land" || how == "small") scrollTo(1)
        rule.onAllNodes(hasContentDescription("Remove ${nd.songs[1].title}")).fetchSemanticsNodes().first().let { n -> rule.runOnUiThread { n.config[SemanticsActions.OnClick].action!!() } }
        settle(400); step("removed")
        settle(1500)
        scrollTo(0)
        tap("Rename"); settle(); step("rename"); tap("Cancel")
        tap("Delete"); settle(); step("delete"); tap("Cancel")
        if (how == "land" || how == "small") scrollTo(1)
        val at = rule.onAllNodes(hasText(nd.songs[if (how == "land") 2 else 3].title)).onFirst().fetchSemanticsNode().boundsInRoot.center
        rule.onRoot().performTouchInput { down(at) }
        settle(700)
        rule.onRoot().performTouchInput { moveBy(androidx.compose.ui.geometry.Offset(0f, 60f)) }
        rule.onRoot().performTouchInput { moveBy(androidx.compose.ui.geometry.Offset(0f, 60f)) }
        settle(300); step("held")
        rule.onRoot().performTouchInput { up() }
        settle()
        libraryAlbum()
    }

    private fun libraryAlbum() {
        tap("Done"); settle(); tapIcon("Back"); settle()
        libraryTab("Albums"); settle()
        if (how != "land") select()
        tap("Album 00000"); settle(); step("album"); tapIcon("Back")
        libraryTab("Playlists"); tap("For the long drive to the sea and back again"); settle(); tapIcon("Edit playlist"); settle(); if (how == "land" || how == "small") scrollTo(1)
        nd.missing = nd.songs.subList(14, 16).mapTo(HashSet()) { it.id }
        rule.onAllNodes(hasContentDescription("Remove ${nd.songs[5].title}")).fetchSemanticsNodes().firstOrNull()?.let { n -> rule.runOnUiThread { n.config[SemanticsActions.OnClick].action!!() } }
        await("asked") { texts().keys.any { it.endsWith("Saving removes them.") } }; settle(); step("missing")
    }

    private fun select() {
        val tile = rule.onAllNodes(hasText("Album 00001"), useUnmergedTree = true).onFirst().fetchSemanticsNode().boundsInRoot.center
        rule.onRoot().performTouchInput { down(tile) }; settle(700); rule.onRoot().performTouchInput { up() }; settle()
        downloads(mapOf(nd.songs[0].id to com.tonihk00.clearplay.data.DownloadState(androidx.media3.exoplayer.offline.Download.STATE_COMPLETED, 100f)), nd.songs.take(1)); settle(); step("selected")
        tapIcon("Cancel"); settle()
    }
}

/** 1.8.0 (D3, D5, C7): the library without the server, the phone's own music and the new row in Settings, for review. */
@RunWith(ParameterizedRobolectricTestRunner::class)
class V180LibraryLookTest(theme: AppTheme, how: String) : V180Look(theme, how) {
    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0} {1}") fun cases() = all()
    }

    private val DONE = com.tonihk00.clearplay.data.DownloadState(androidx.media3.exoplayer.offline.Download.STATE_COMPLETED, 100f)

    @Test fun look() {
        goTo("Settings"); step("settings"); tap("Library"); await("its page") { sees("Reload library") }; settle(); step("reload"); tapIcon("Back")
        goTo("Library")
        // Half of the first album is downloaded, and one album whole.
        val first = nd.songs.first().albumId; val third = nd.songs.map { it.albumId }.distinct()[2]
        val here = nd.songs.filter { it.albumId == first }.let { it.take((it.size + 1) / 2) } + nd.songs.filter { it.albumId == third }
        phoneMusic(listOf(
            com.tonihk00.clearplay.data.api.Song("local:1", "Voice memo from the rehearsal", album = "Recordings", artist = "Phone", albumId = "local-album:1", duration = 61),
            com.tonihk00.clearplay.data.api.Song("local:2", "Track 1 (demo)", album = "Demos", artist = "Phone", albumId = "local-album:2", duration = 95),
        ))
        connection(false)
        downloads(here.associate { it.id to DONE }, here)
        settle(); step("offline-albums")
        tap("Album 00000"); settle(); step("offline-album"); tapIcon("Back")
        libraryTab("Songs"); settle(); step("offline-songs")
        if (nd.songs.none { it !in here && sees(it.title) }) scrollTo(5)
        val grey = nd.songs.first { it !in here && sees(it.title) }.title
        rule.runOnUiThread { rule.onAllNodes(hasText(grey) and hasClickAction()).fetchSemanticsNodes().first().config[SemanticsActions.OnLongClick].action!!() }
        await("menu") { sees("Go to album") }; settle(); step("offline-menu")
        rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }; settle()
        tap(grey); repeat(20) { rule.mainClock.advanceTimeByFrame() }; step("offline-tap"); settle()
        libraryTab("Playlists"); settle(); step("offline-lists")
        libraryTab("Downloads"); settle(); step("downloads")
        goTo("Search")
        rule.onNode(hasSetTextAction()).performTextInput("track 1"); await("found") { sees("Track 1 (demo)") || texts().size > 6 }; settle(); step("offline-search")
        goTo("Stats"); settle(); step("offline-stats")
    }

    private fun reveal(text: String) {
        for (i in 0..12) { if (sees(text)) return; runCatching { scrollTo(i) } }
        rule.onNode(hasText(text)).performScrollTo(); settle()
    }
}
