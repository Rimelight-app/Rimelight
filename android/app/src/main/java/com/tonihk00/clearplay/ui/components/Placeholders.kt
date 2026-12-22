package com.tonihk00.clearplay.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.layout
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.theme.Cp
import kotlinx.coroutines.delay

/**
 * What a page will look like while its first answer is on the way (1.7.3 U4): the covers and lines of its
 * tiles or rows, in their places, as still shapes. Only after a real wait: what is quick, or comes from
 * the phone, just shows. For TalkBack all of it is one thing, "Loading".
 */
private const val WAIT_MS = 150L

@Composable
fun Waiting(modifier: Modifier = Modifier, shapes: @Composable () -> Unit) {
    var show by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(WAIT_MS); show = true }
    if (show) Box(
        modifier.clearAndSetSemantics {
            contentDescription = "Loading"
            progressBarRangeInfo = ProgressBarRangeInfo.Indeterminate
            testTag = "waiting"
        },
    ) { shapes() }
}

/** As many album tiles as fit, laid out like the Library's and the artist page's grid (at least 150 dp wide, 8 and 10 dp apart). */
@Composable
fun WaitingTiles(pad: PaddingValues = PaddingValues()) = BoxWithConstraints(Modifier.fillMaxSize().clipToBounds().padding(pad)) {
    val columns = ((maxWidth + 8.dp) / (150.dp + 8.dp)).toInt().coerceAtLeast(1)
    val rows = (maxHeight.coerceAtMost(4000.dp) / 190.dp).toInt() + 1
    Column(Modifier.unbounded(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        repeat(rows) { r ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                repeat(columns) { c ->
                    Column(Modifier.weight(1f).padding(4.dp)) {
                        Box(Modifier.fillMaxWidth().aspectRatio(1f).background(Cp.Card, Cp.Shape))
                        Spacer(Modifier.height(8.dp))
                        Line(MaterialTheme.typography.titleSmall, Lengths[(r * columns + c) % Lengths.size])
                        Line(MaterialTheme.typography.bodySmall, Lengths[(r * columns + c + 2) % Lengths.size] * .7f)
                    }
                }
            }
        }
    }
}

/** As many rows as fit, like SongRow, ArtistRow and SimpleRow: a 48 dp cover ([cover]) and two lines. */
@Composable
fun WaitingRows(pad: PaddingValues = PaddingValues(), cover: Shape? = RoundedCornerShape(10.dp)) = BoxWithConstraints(Modifier.fillMaxSize().clipToBounds().padding(pad)) {
    val rows = (maxHeight.coerceAtMost(4000.dp) / 56.dp).toInt() + 1
    Column(Modifier.unbounded()) {
        repeat(rows) { r ->
            Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(width = if (cover != null) 48.dp else 28.dp, height = if (cover != null) 48.dp else 0.dp).then(if (cover != null) Modifier.background(Cp.Card, cover) else Modifier))
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Line(MaterialTheme.typography.titleMedium, Lengths[r % Lengths.size] * .8f)
                    Line(MaterialTheme.typography.bodyMedium, Lengths[(r + 2) % Lengths.size] * .5f)
                }
            }
        }
    }
}

/** An album's, playlist's, genre's or artist's page: the cover ([round] for an artist) and title in the middle, [below] what follows. */
@Composable
fun WaitingPage(round: Boolean = false, below: @Composable () -> Unit) = Column(Modifier.fillMaxSize().clipToBounds()) {
    Column(Modifier.fillMaxWidth().statusBarsPadding().padding(start = 20.dp, end = 20.dp, top = 56.dp, bottom = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(232.dp).background(Cp.Card, if (round) CircleShape else Cp.BigCoverShape))
        Spacer(Modifier.height(46.dp))
        Line(MaterialTheme.typography.displaySmall, .6f, middle = true)
        Spacer(Modifier.height(6.dp))
        Line(MaterialTheme.typography.titleMedium, .35f, middle = true)
        Spacer(Modifier.height(24.dp))
    }
    below()
}

private val Lengths = floatArrayOf(.9f, .62f, .78f, .5f, .7f)

/** A line of text in [style] as a bar as high as its small letters, [part] of the width long; it takes the line's own height. */
@Composable
private fun Line(style: TextStyle, part: Float, middle: Boolean = false) = Text(
    "", Modifier.fillMaxWidth().drawBehind {
        val h = size.height * .5f; val w = size.width * part
        val x = if (middle) (size.width - w) / 2 else if (layoutDirection == androidx.compose.ui.unit.LayoutDirection.Rtl) size.width - w else 0f
        drawRoundRect(Cp.Card, Offset(x, (size.height - h) / 2), Size(w, h), CornerRadius(h / 2))
    },
    style = style,
)

/** As high as it wants to be, from the top: what doesn't fit is cut at the page's end. */
private fun Modifier.unbounded() = layout { m, room ->
    val inner = m.measure(room.copy(minHeight = 0, maxHeight = Constraints.Infinity))
    layout(inner.width, minOf(inner.height, room.maxHeight)) { inner.place(0, 0) }
}
