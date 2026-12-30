package com.tonihk00.clearplay.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.ui.liquid.LiquidGeometry
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LiquidTokens
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.liquid.liquidMenuItem
import com.tonihk00.clearplay.ui.liquid.playerText
import com.tonihk00.clearplay.ui.theme.Cp

/** What the app's menus are made of (1.8.1): buttons and rows that lie on a [GlassSheet]'s glass and have none of their own. */

/** The space beside a sheet's title and buttons. */
internal val SheetSide = 22.dp

@Composable
private fun onLiquid() = LocalLiquidMode.current != LiquidMode.Off

private val ButtonShape = RoundedCornerShape(16.dp)

/**
 * A button on a sheet: [icon] over [label], or the label alone. [says]: its whole name for TalkBack, where the label is
 * a short one. [on]: what it stands for is on. No blur of its own: a light fill and an edge, in Liquid Glass the rim.
 */
@Composable
fun SheetButton(label: String, onClick: () -> Unit, modifier: Modifier = Modifier, icon: Int? = null, says: String = label, enabled: Boolean = true, on: Boolean = false) {
    val liquid = onLiquid()
    val source = remember { MutableInteractionSource() }
    val down by source.collectIsPressedAsState()
    val fill = when {
        liquid && (down || on) -> LiquidTokens.active.copy(alpha = .26f)
        liquid -> LiquidTokens.active
        on -> Color.White.copy(alpha = .24f)
        else -> Cp.GlassFillStrong
    }
    val click = if (liquid) Modifier.clickable(source, null, enabled = enabled, role = Role.Button, onClick = onClick)
        else Modifier.clickable(enabled = enabled, role = Role.Button, onClick = onClick)
    Column(
        modifier.clip(ButtonShape).background(fill)
            .then(if (liquid) Modifier.border(LiquidTokens.rimWidth, LiquidTokens.rim, ButtonShape) else Modifier.border(1.dp, Cp.GlassStroke, ButtonShape))
            .then(click)
            .then(if (says != label) Modifier.semantics { contentDescription = says } else Modifier)
            .heightIn(min = if (icon != null) 72.dp else 52.dp).padding(horizontal = 4.dp, vertical = 8.dp).greyUnless(enabled),
        verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (icon != null) CpIcon(icon, size = 22.dp, tint = Cp.TextStrong)
        Text(
            label, (if (icon != null) Modifier.padding(top = 6.dp) else Modifier).then(if (says != label) Modifier.clearAndSetSemantics { } else Modifier),
            style = (if (icon != null) MaterialTheme.typography.labelMedium else MaterialTheme.typography.labelLarge).playerText(liquid),
            color = Cp.TextStrong, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis,
        )
    }
}

/** One [SheetButton] of a [SheetButtons] grid. */
class SheetAction(val label: String, val icon: Int? = null, val says: String = label, val enabled: Boolean = true, val on: Boolean = false, val onClick: () -> Unit)

/** Buttons of one size, [perRow] beside each other; two with large text, where four words don't fit in a row. */
@Composable
fun SheetButtons(actions: List<SheetAction>, perRow: Int, modifier: Modifier = Modifier) {
    val columns = if (LocalDensity.current.fontScale > 1.3f) minOf(2, perRow) else perRow
    Column(modifier.fillMaxWidth().padding(horizontal = if (onLiquid()) 14.dp else 18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (row in actions.chunked(columns)) Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (a in row) SheetButton(a.label, a.onClick, Modifier.weight(1f).fillMaxHeight(), a.icon, a.says, a.enabled, a.on)
            // A last row that isn't full keeps the width of the others.
            if (actions.size > columns) repeat(columns - row.size) { Spacer(Modifier.weight(1f)) }
        }
    }
}

/** A row on a sheet: icon and name, at least 52 dp high. */
@Composable
fun SheetRow(icon: Int, label: String, enabled: Boolean = true, onClick: () -> Unit) {
    val liquid = onLiquid()
    Row(
        (if (liquid) Modifier.fillMaxWidth().liquidMenuItem(onClick, enabled)
        else Modifier.fillMaxWidth().clickable(enabled = enabled, onClick = onClick).padding(horizontal = SheetSide, vertical = 14.dp)).heightIn(min = 24.dp).greyUnless(enabled),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CpIcon(icon, size = 20.dp, tint = Cp.TextSoft)
        Text(label, style = MaterialTheme.typography.titleMedium.playerText(liquid), modifier = Modifier.padding(start = 16.dp))
    }
}

/** A sheet's title (a heading for TalkBack) and, under it, one line. */
@Composable
fun SheetTitle(title: String, below: String? = null, modifier: Modifier = Modifier) {
    Column(modifier.padding(start = SheetSide, end = SheetSide, top = 18.dp, bottom = 10.dp)) {
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge.playerText(onLiquid()))
        if (below != null) Text(below, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, modifier = Modifier.padding(top = 2.dp))
    }
}

/** The space under a sheet's last row. */
val sheetEnd: Dp @Composable get() = if (onLiquid()) LiquidGeometry.sheetRowInset else 12.dp

/**
 * Asks for one of [options]: one row each, a tick at the one in use. A tap takes it and closes the sheet.
 * [detail]: a second line that says what the option does. [more]: what else the sheet offers, under a line.
 */
@Composable
fun <T> ChoiceSheet(title: String, options: List<T>, selected: T, label: (T) -> String, onDismiss: () -> Unit, below: String? = null, detail: (T) -> String? = { null }, more: SheetMore? = null, onSelect: (T) -> Unit) {
    GlassSheet(title, onDismiss) {
        val liquid = onLiquid()
        Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(bottom = sheetEnd)) {
            SheetTitle(title, below)
            Column(Modifier.selectableGroup()) {
                for (o in options) {
                    val on = o == selected
                    val shape = RoundedCornerShape(if (liquid) LiquidGeometry.sheetRowRadius else 0.dp)
                    val line = detail(o)
                    Row(
                        Modifier.fillMaxWidth().then(if (liquid) Modifier.padding(horizontal = LiquidGeometry.sheetRowInset) else Modifier).clip(shape)
                            .selectable(selected = on, role = Role.RadioButton) { if (!on) onSelect(o); onDismiss() }
                            .heightIn(min = 52.dp).padding(horizontal = if (liquid) 14.dp else SheetSide, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f).padding(end = 12.dp)) {
                            Text(label(o), style = MaterialTheme.typography.titleMedium.playerText(liquid), color = Cp.TextStrong)
                            if (line != null) Text(line, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft)
                        }
                        if (on) CpIcon(R.drawable.ic_check, size = 20.dp, tint = Cp.TextStrong)
                    }
                }
            }
            if (more != null) {
                androidx.compose.material3.HorizontalDivider(Modifier.padding(horizontal = SheetSide, vertical = 6.dp), color = Cp.Border)
                Row(
                    Modifier.fillMaxWidth().then(if (liquid) Modifier.padding(horizontal = LiquidGeometry.sheetRowInset) else Modifier)
                        .clip(RoundedCornerShape(if (liquid) LiquidGeometry.sheetRowRadius else 0.dp))
                        .clickable(role = Role.Button) { onDismiss(); more.onClick() }
                        .heightIn(min = 52.dp).padding(horizontal = if (liquid) 14.dp else SheetSide, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f).padding(end = 12.dp)) {
                        Text(more.title, style = MaterialTheme.typography.titleMedium.playerText(liquid), color = Cp.TextStrong)
                        Text(more.line, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft)
                    }
                    CpIcon(R.drawable.ic_chevron_right, size = 20.dp, tint = Cp.TextSoft)
                }
            }
        }
    }
}

/** Something a [ChoiceSheet] leads to that isn't one of its choices. */
class SheetMore(val title: String, val line: String, val onClick: () -> Unit)

/** Destructive, and what went wrong; light enough to be read on glass. */
internal val Danger = Color(0xFFF87171)

/** A question on a sheet: its title, a sentence and what follows (a field, [Answers]). */
@Composable
internal fun Question(title: String, text: String?, rest: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().navigationBarsPadding().verticalScroll(rememberScrollState()).padding(start = SheetSide, end = SheetSide, top = 18.dp, bottom = 14.dp)) {
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge, maxLines = 3, overflow = TextOverflow.Ellipsis)
        if (text != null) Text(text, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, modifier = Modifier.padding(top = 6.dp))
        rest()
    }
}

/** Asks before something that can't be undone. [yes] names what it does ("Sign out"), never just "OK". */
@Composable
fun QuestionSheet(pane: String, title: String, text: String?, yes: String, danger: Boolean = false, onDismiss: () -> Unit, onYes: () -> Unit) {
    GlassSheet(pane, onDismiss) {
        Question(title, text) { Answers(yes, onDismiss, danger = danger, onYes = onYes) }
    }
}

@Composable
internal fun Answers(yes: String, onNo: () -> Unit, enabled: Boolean = true, danger: Boolean = false, no: String = "Cancel", onYes: () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(top = 14.dp), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
        BothAnswers(yes, onNo, enabled, danger, no, onYes)
    }
}

@Composable
internal fun BothAnswers(yes: String, onNo: () -> Unit, enabled: Boolean, danger: Boolean = false, no: String = "Cancel", onYes: () -> Unit) {
    Answer(no, Cp.TextSoft, true, onNo)
    Spacer(Modifier.width(10.dp))
    Answer(yes, if (danger) Danger else Cp.TextStrong, enabled, onYes)
}

@Composable
private fun Answer(text: String, color: Color, enabled: Boolean, onClick: () -> Unit) {
    Box(
        Modifier.clip(CircleShape).background(Cp.GlassFillStrong).border(1.dp, Cp.GlassStroke, CircleShape)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick).heightIn(min = 48.dp).padding(horizontal = 20.dp),
        contentAlignment = Alignment.Center,
    ) { Text(text, Modifier.greyUnless(enabled), style = MaterialTheme.typography.labelLarge, color = color) }
}
