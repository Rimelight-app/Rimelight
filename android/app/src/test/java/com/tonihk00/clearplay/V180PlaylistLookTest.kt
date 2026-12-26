package com.tonihk00.clearplay

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import coil3.SingletonImageLoader
import com.github.takahirom.roborazzi.captureRoboImage
import com.tonihk00.clearplay.data.AppTheme
import com.tonihk00.clearplay.data.api.Playlist
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** 1.8.0 (F2, F3): a picture of each playlist screen, in both themes, with large text and right to left, for review. */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w400dp-h880dp-xhdpi")
class V180PlaylistLookTest(private val theme: AppTheme, private val how: String) : V180App(V180Server(V180Server.big(40))) {
    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0} {1}")
        fun cases() = AppTheme.entries.flatMap { t -> listOf("plain", "large", "rtl", "land", "small").map { arrayOf<Any>(t, it) } }
    }

    private fun shot(name: String) = rule.activity.window.decorView.captureRoboImage("build/screens/v180-$name-${if (theme == AppTheme.Glass) "glass" else "liquid"}${if (how == "plain") "" else "-$how"}.png")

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
        fun list(id: String, name: String, from: Int, n: Int, day: Int, readonly: Boolean = false) =
            Playlist(id, name, songCount = n, duration = n * 180, owner = "toni", changed = "2026-12-%02dT10:00:00Z".format(day), coverArt = "pl-$id", readonly = readonly, entry = nd.songs.drop(from).take(n))
        nd.playlists = listOf(list("a", "Evening walk", 0, 12, 20), list("b", "For the long drive to the sea and back again", 5, 30, 22), list("c", "Kitchen", 2, 7, 10), list("d", "Smart: most played", 0, 9, 23, readonly = true))
        signIn()
        run { app.settings.update { it.copy(theme = theme) } }
        show()
        plays(nd.songs, 3)
        settle()
    }

    private fun hold(title: String) = rule.runOnUiThread {
        rule.onAllNodes(hasText(title) and hasClickAction()).fetchSemanticsNodes().first().config[SemanticsActions.OnLongClick].action!!()
    }

    @Test fun look() {
        libraryTab("Playlists")
        await("the lists") { sees("Evening walk") }
        settle(); shot("lists")
        tap("New playlist"); settle(); shot("new-empty")
        rule.onNode(hasSetTextAction()).performTextInput("Road trip"); settle(); shot("new-named")
        tap("Cancel")
        libraryTab("Songs")
        val t = texts().entries.filter { (n, _) -> nd.songs.any { it.title == n } }.minBy { it.value }.key
        hold(t); await("menu") { sees("Go to album") }; settle(); shot("song-menu")
        tap("Add to playlist"); await("the sheet") { sees("Kitchen") }; settle(); shot("add")
        scrollTo(3) // (in the sheet)
        tap("Kitchen"); await("said") { texts().keys.any { it.startsWith("Added to") } }
        repeat(20) { rule.mainClock.advanceTimeByFrame() }; shot("added")
        await("gone") { texts().keys.none { it.startsWith("Added to") } }; settle()
        rule.runOnUiThread { app.playbackMessages.tryEmit(com.tonihk00.clearplay.ui.library.addedText("For the long drive to the sea and back again", 30, com.tonihk00.clearplay.data.library.PlaylistEdits.Added(30, 30))) }
        await("said") { texts().keys.any { it.startsWith("Added to") } }; repeat(20) { rule.mainClock.advanceTimeByFrame() }; shot("toast")
        settle()
        libraryTab("Playlists"); tap("Evening walk"); await("page") { seesIcon("Edit playlist") }; settle(); shot("page")
        tapIcon("Edit playlist"); settle(); shot("edit")
        if (how == "land" || how == "small") scrollTo(1)
        rule.onAllNodes(hasContentDescription("Remove ${nd.songs[1].title}")).fetchSemanticsNodes().first().let { n -> rule.runOnUiThread { n.config[SemanticsActions.OnClick].action!!() } }
        settle(400); shot("removed")
        settle(1500)
        scrollTo(0)
        tap("Rename"); settle(); shot("rename"); tap("Cancel")
        tap("Delete"); settle(); shot("delete"); tap("Cancel")
        if (how == "land" || how == "small") scrollTo(1)
        val at = rule.onAllNodes(hasText(nd.songs[if (how == "land") 2 else 3].title)).onFirst().fetchSemanticsNode().boundsInRoot.center
        rule.onRoot().performTouchInput { down(at) }
        settle(700)
        rule.onRoot().performTouchInput { moveBy(androidx.compose.ui.geometry.Offset(0f, 60f)) }
        rule.onRoot().performTouchInput { moveBy(androidx.compose.ui.geometry.Offset(0f, 60f)) }
        settle(300); shot("held")
        rule.onRoot().performTouchInput { up() }
        settle()
        libraryAlbum()
    }

    private fun libraryAlbum() {
        tap("Done"); settle(); tapIcon("Back"); settle()
        libraryTab("Albums"); settle()
        if (how != "land") select()
        tap("Album 00000"); settle(); shot("album"); tapIcon("Back")
        libraryTab("Playlists"); tap("For the long drive to the sea and back again"); settle(); tapIcon("Edit playlist"); settle(); if (how == "land" || how == "small") scrollTo(1)
        nd.missing = nd.songs.subList(14, 16).mapTo(HashSet()) { it.id }
        rule.onAllNodes(hasContentDescription("Remove ${nd.songs[5].title}")).fetchSemanticsNodes().firstOrNull()?.let { n -> rule.runOnUiThread { n.config[SemanticsActions.OnClick].action!!() } }
        await("asked") { texts().keys.any { it.endsWith("Saving removes them.") } }; settle(); shot("missing")
    }

    private fun select() {
        val tile = rule.onAllNodes(hasText("Album 00001"), useUnmergedTree = true).onFirst().fetchSemanticsNode().boundsInRoot.center
        rule.onRoot().performTouchInput { down(tile) }; settle(700); rule.onRoot().performTouchInput { up() }; settle()
        downloads(mapOf(nd.songs[0].id to com.tonihk00.clearplay.data.DownloadState(androidx.media3.exoplayer.offline.Download.STATE_COMPLETED, 100f)), nd.songs.take(1)); settle(); shot("selected")
        tapIcon("Cancel"); settle()
    }
}
