package com.tonihk00.clearplay

import android.graphics.Bitmap
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.testing.unit.GlanceAppWidgetUnitTest
import androidx.glance.appwidget.testing.unit.runGlanceAppWidgetUnitTest
import androidx.glance.testing.unit.assertHasClickAction
import androidx.glance.testing.unit.hasContentDescriptionEqualTo
import androidx.glance.testing.unit.hasText
import androidx.glance.testing.unit.hasTextEqualTo
import com.tonihk00.clearplay.widget.WidgetBackground
import com.tonihk00.clearplay.widget.WidgetButtonColour
import com.tonihk00.clearplay.widget.WidgetContent
import com.tonihk00.clearplay.widget.WidgetModel
import com.tonihk00.clearplay.widget.WidgetOptions
import com.tonihk00.clearplay.widget.WidgetPlayColour
import com.tonihk00.clearplay.widget.WidgetRules
import com.tonihk00.clearplay.widget.WidgetSnapshot
import com.tonihk00.clearplay.widget.WidgetTextSize
import com.tonihk00.clearplay.widget.WidgetView
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

/** 1.6.6 §7: every widget option in every size (what each face shows and offers). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V166WidgetLookTest {
    private val key = "toni@http://192.168.1.10:4533"
    private val songs = FakeServer.album("al1").song
    private val now = songs[1]
    private val nextSong = songs[2]

    private val small = DpSize(150.dp, 150.dp)
    private val wide = DpSize(320.dp, 80.dp)
    private val large = DpSize(320.dp, 190.dp)
    private val sizes = listOf(small, wide, large)

    private fun cover(): Bitmap = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888).apply { eraseColor(0xFFE8873A.toInt()) }

    private fun view(playing: Boolean = true, shuffle: Boolean = false) = WidgetRules.view(
        WidgetRules.Account.Server, key,
        WidgetSnapshot(key, now, nextSong, playing, positionMs = 61_000, durationMs = 200_000, shuffle = shuffle),
        null, online = true, serviceRunning = true,
    ) as WidgetView.Song

    private fun model(playing: Boolean = true, shuffle: Boolean = false) = WidgetModel(view(playing, shuffle), cover(), 0xFF8A4B2A.toInt())

    private fun face(size: DpSize, o: WidgetOptions, m: WidgetModel = model(), check: GlanceAppWidgetUnitTest.() -> Unit) = runGlanceAppWidgetUnitTest {
        setAppWidgetSize(size)
        setContext(RuntimeEnvironment.getApplication())
        provideComposable { WidgetContent(m, o, 0xFF3B82F6.toInt()) }
        check()
    }

    private fun GlanceAppWidgetUnitTest.has(text: String) = onNode(hasText(text)).assertExists()
    private fun GlanceAppWidgetUnitTest.hasNot(text: String) = onAllNodes(hasText(text)).assertCountEquals(0)
    private fun GlanceAppWidgetUnitTest.button(label: String) = onNode(hasContentDescriptionEqualTo(label))
    private fun GlanceAppWidgetUnitTest.noButton(label: String) = onAllNodes(hasContentDescriptionEqualTo(label)).assertCountEquals(0)

    @Test fun defaultsShowWhat165Showed() {
        face(small, WidgetOptions()) { has(now.title); button("Pause").assertHasClickAction(); noButton("Shuffle on"); noButton("Shuffle off") }
        face(wide, WidgetOptions()) { has(now.title); button("Unlike").assertExists(); noButton("Shuffle off") }
        face(large, WidgetOptions()) { has(now.album!!); has("Up next: ${nextSong.title}"); onNode(hasTextEqualTo("3:20")).assertExists(); noButton("Shuffle off") }
    }

    @Test fun heartOff() {
        face(wide, WidgetOptions(heart = false)) { noButton("Unlike"); noButton("Like"); button("Next").assertExists() }
        face(large, WidgetOptions(heart = false)) { noButton("Unlike"); noButton("Like") }
        face(small, WidgetOptions(heart = false)) { noButton("Unlike"); button("Pause").assertExists() }
    }

    @Test fun timeAndProgressOffInLarge() {
        face(large, WidgetOptions(time = false)) { onAllNodes(hasTextEqualTo("3:20")).assertCountEquals(0); button("Pause").assertExists(); has(now.album!!) }
        face(large, WidgetOptions(time = false), model(playing = false)) { onAllNodes(hasTextEqualTo("1:01")).assertCountEquals(0) }
        // Other sizes never had them.
        face(wide, WidgetOptions(time = false)) { has(now.title); button("Pause").assertExists() }
    }

    @Test fun upNextAndAlbumOffInLarge() {
        face(large, WidgetOptions(upNext = false)) { hasNot("Up next"); hasNot(now.album!!); has(now.title); has(now.artist!!) }
    }

    @Test fun titleOffInSmall() {
        face(small, WidgetOptions(title = false)) { hasNot(now.title); button("Pause").assertHasClickAction() }
        // Only the Small size has this option.
        face(wide, WidgetOptions(title = false)) { has(now.title) }
        face(large, WidgetOptions(title = false)) { has(now.title) }
    }

    @Test fun shuffleButtonInWideAndLargeShowsThePlayersState() {
        for (size in listOf(wide, large)) {
            face(size, WidgetOptions(shuffle = true)) { button("Shuffle off").assertHasClickAction(); noButton("Shuffle on") }
            face(size, WidgetOptions(shuffle = true), model(shuffle = true)) { button("Shuffle on").assertHasClickAction(); noButton("Shuffle off") }
        }
        face(small, WidgetOptions(shuffle = true)) { noButton("Shuffle off"); noButton("Shuffle on") }
    }

    @Test fun everyStyleOpacityColourAndTextSizeDrawsEveryFace() {
        // Each combination composes in each size with the song and the controls (the pixels: WidgetFaceShotTest).
        val looks = WidgetBackground.entries.flatMap { b ->
            listOf(
                WidgetOptions(background = b),
                WidgetOptions(background = b, opacity = if (b == WidgetBackground.Transparent) 0 else WidgetOptions.MIN_OPACITY),
                WidgetOptions(background = b, opacity = 100, textSize = WidgetTextSize.Large, playColour = WidgetPlayColour.Cover, buttonColour = WidgetButtonColour.AppIcon),
                WidgetOptions(background = b, textSize = WidgetTextSize.Small, playColour = WidgetPlayColour.AppIcon),
            )
        }
        for (o in looks) for (size in sizes) {
            face(size, o) { has(now.title); button("Pause").assertExists() }
            face(size, o, WidgetModel(view(), null)) { has(now.title) }
        }
    }

    @Test fun drawingSkipsOnlyThePositionWhenTheTimeIsOff() {
        val a = model()
        val moved = a.copy(view = (a.view as WidgetView.Song).copy(positionMs = 76_000), seq = 9)
        assertTrue(WidgetRules.sameDrawing(a, moved, showsTime = false))
        assertFalse(WidgetRules.sameDrawing(a, moved, showsTime = true))
        val paused = a.copy(view = (a.view as WidgetView.Song).copy(playing = false))
        assertFalse(WidgetRules.sameDrawing(a, paused, showsTime = false))
        val shuffled = a.copy(view = (a.view as WidgetView.Song).copy(shuffle = true))
        assertFalse(WidgetRules.sameDrawing(a, shuffled, showsTime = false))
        // Each draw loads the cover into a new Bitmap (a copy or a scaled copy): the same pixels are the same
        // drawing (rl-normal: every 15 s tick still redrew a widget with the time off); other pixels are not.
        assertTrue(WidgetRules.sameDrawing(a, moved.copy(cover = cover()), showsTime = false))
        val other = cover().apply { eraseColor(0xFF2050C0.toInt()) }
        assertFalse(WidgetRules.sameDrawing(a, a.copy(cover = other), showsTime = false))
        assertFalse(WidgetRules.sameDrawing(a, a.copy(cover = null), showsTime = false))
    }

    @Test fun aSessionMissedTheDrawOnlyWhenItDrewSomethingElse() {
        val a = model()
        val moved = a.copy(view = (a.view as WidgetView.Song).copy(positionMs = 76_000), seq = 9)
        assertFalse(WidgetRules.missedDraw(moved, moved, showsTime = true))
        assertTrue(WidgetRules.missedDraw(a, moved, showsTime = true))
        // Without the time: a session that skipped a position-only model drew the same thing.
        assertFalse(WidgetRules.missedDraw(a, moved, showsTime = false))
        val paused = moved.copy(view = (moved.view as WidgetView.Song).copy(playing = false), seq = 10)
        assertTrue(WidgetRules.missedDraw(moved, paused, showsTime = false))
        assertTrue(WidgetRules.missedDraw(null, paused, showsTime = true))
    }

    @Test fun theBlurredCoverIsMadeOncePerCover() {
        val first = com.tonihk00.clearplay.widget.BlurredCover.of(cover())
        // The next draw's copy of the same cover: the blur made before.
        assertTrue(first === com.tonihk00.clearplay.widget.BlurredCover.of(cover()))
        val other = com.tonihk00.clearplay.widget.BlurredCover.of(cover().apply { eraseColor(0xFF2050C0.toInt()) })
        assertFalse(first === other)
    }
}
