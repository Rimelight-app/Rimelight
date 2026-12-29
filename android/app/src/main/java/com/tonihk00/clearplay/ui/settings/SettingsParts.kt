package com.tonihk00.clearplay.ui.settings

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.SectionLabel
import com.tonihk00.clearplay.ui.components.glassPanel
import com.tonihk00.clearplay.ui.theme.Cp

/*
 * What every settings page is made of (1.8.1). One row height for a title (56 dp) and one for a title with a line
 * under it (64 dp); they grow only with the text size. The line under a title says what is set now, in one line;
 * explanations stand under the card. An arrow at the end: the row opens something. No arrow: it acts at once.
 */

private val RowHeight = 56.dp
private val RowHeightTwoLines = 64.dp

/** A page under Settings: its title, a scrolling column of cards, and the round Back button. */
@Composable
internal fun SettingsFrame(title: String, bottomPadding: Dp, onBack: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState())
                .statusBarsPadding().padding(start = 16.dp, end = 16.dp, top = 64.dp, bottom = bottomPadding + 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            FrameTitle(title)
            content()
        }
        com.tonihk00.clearplay.ui.library.BackButton(onBack)
    }
}

@Composable
private fun FrameTitle(title: String) =
    Text(title, style = MaterialTheme.typography.headlineMedium, modifier = Modifier.padding(start = 4.dp, bottom = 6.dp).semantics { heading() })

/** [SettingsFrame] for a long page: only what is on screen is made. */
@Composable
internal fun SettingsListFrame(title: String, bottomPadding: Dp, onBack: () -> Unit, content: LazyListScope.() -> Unit) {
    Box(Modifier.fillMaxSize()) {
        val top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
        LazyColumn(
            Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = top + 64.dp, bottom = bottomPadding + 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            item(key = "title") { FrameTitle(title) }
            content()
        }
        com.tonihk00.clearplay.ui.library.BackButton(onBack)
    }
}

/** A glass card with its rows. [title]: its label above (none on a page with one card); [note]: what needs explaining, under it. */
@Composable
internal fun Group(title: String?, note: String? = null, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.padding(top = if (title != null) 8.dp else 0.dp)) {
        if (title != null) {
            SectionLabel(title, Modifier.padding(start = 4.dp).semantics { heading() })
            Spacer(Modifier.height(8.dp))
        }
        Column(Modifier.fillMaxWidth().glassPanel(), content = content)
        if (note != null) Note(note)
    }
}

@Composable
internal fun Note(text: String) =
    Text(text, style = MaterialTheme.typography.bodySmall, color = Cp.TextSoft, modifier = Modifier.padding(start = 4.dp, top = 8.dp, end = 4.dp))

/** Between two rows, from where their text starts. [icon]: the rows have icons. */
@Composable
internal fun Divider(icon: Boolean = false) = HorizontalDivider(color = Cp.Border, modifier = Modifier.padding(start = if (icon) 50.dp else 16.dp))

private fun Modifier.row(line: String?) = fillMaxWidth().heightIn(min = if (line == null) RowHeight else RowHeightTwoLines)

@Composable
private fun RowText(title: String, line: String?, modifier: Modifier, danger: Boolean = false) = Column(modifier) {
    Text(title, style = MaterialTheme.typography.titleMedium, color = if (danger) com.tonihk00.clearplay.ui.components.Danger else Cp.TextStrong)
    if (line != null) Text(line, style = MaterialTheme.typography.bodyMedium, color = Cp.TextSoft, maxLines = if (LocalDensity.current.fontScale > 1.3f) 2 else 1, overflow = TextOverflow.Ellipsis)
}

/** A row that does something when tapped. [opens]: a page or a menu, shown by an arrow at its end. */
@Composable
internal fun ActionRow(icon: Int?, title: String, line: String?, danger: Boolean = false, opens: Boolean = false, trailing: (@Composable () -> Unit)? = null, onClick: () -> Unit) {
    Row(
        Modifier.clickable(role = Role.Button, onClick = onClick).row(line).padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) CpIcon(icon, size = 20.dp, tint = Cp.TextSoft)
        RowText(title, line, Modifier.weight(1f).padding(start = if (icon != null) 14.dp else 0.dp), danger)
        if (trailing != null) Box(Modifier.padding(start = 10.dp)) { trailing() }
        if (opens) CpIcon(R.drawable.ic_chevron_right, Modifier.padding(start = 10.dp), size = 18.dp, tint = Cp.TextFaint)
    }
}

/** A row that only says something, and may have a button at its end. */
@Composable
internal fun InfoRow(title: String, line: String?, trailing: (@Composable () -> Unit)? = null) {
    Row(Modifier.row(line).padding(start = 16.dp, end = 14.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        RowText(title, line, Modifier.weight(1f))
        trailing?.invoke()
    }
}

@Composable
internal fun SwitchRow(title: String, line: String?, checked: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.toggleable(value = checked, enabled = enabled, role = Role.Switch) { onChange(it) }.row(line)
            .then(if (enabled) Modifier else Modifier.alpha(0.5f)).padding(start = 16.dp, end = 14.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RowText(title, line, Modifier.weight(1f).padding(end = 12.dp))
        GlassSwitch(checked)
    }
}

/** The desktop switch: white track when on, faint glass track with a white thumb when off. */
@Composable
fun GlassSwitch(checked: Boolean) {
    val track by animateColorAsState(if (checked) Cp.Primary else Color.White.copy(alpha = 0.14f), tween(Cp.ControlMs), label = "track")
    val thumb by animateColorAsState(if (checked) Cp.OnPrimary else Color.White, tween(Cp.ControlMs), label = "thumb")
    val x by animateDpAsState(if (checked) 20.dp else 0.dp, tween(Cp.ControlMs, easing = Cp.EaseOutSoft), label = "x")
    Box(Modifier.size(width = 46.dp, height = 26.dp).clip(CircleShape).background(track).border(1.dp, Cp.GlassStroke, CircleShape).padding(3.dp)) {
        Box(Modifier.offset(x = x).size(20.dp).clip(CircleShape).background(thumb))
    }
}

/** Title with a row of pill choices underneath (selected = white pill): the widget editor, where the preview above follows. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun <T> ChoiceRow(title: String, options: List<T>, selected: T, label: (T) -> String, onSelect: (T) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
        Text(title, style = MaterialTheme.typography.titleMedium)
        FlowRow(Modifier.padding(top = 10.dp).selectableGroup(), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            options.forEach { o ->
                val on = o == selected
                val bg by animateColorAsState(if (on) Cp.Primary else Cp.GlassFill, tween(Cp.ControlMs), label = "chip")
                Text(
                    label(o),
                    Modifier.clip(CircleShape).background(bg).border(1.dp, if (on) Color.Transparent else Cp.GlassStroke, CircleShape)
                        .selectable(selected = on, role = Role.RadioButton) { onSelect(o) }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    style = MaterialTheme.typography.labelMedium,
                    color = if (on) Cp.OnPrimary else Cp.TextSoft,
                    fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium,
                )
            }
        }
    }
}

/**
 * A few short options of which one is on, side by side over the row's width; with large text they become pills
 * ([ChoiceRow]). A plain glass bar: no live blur inside a scrolling page.
 */
@Composable
internal fun <T> SegmentRow(title: String, options: List<T>, selected: T, label: (T) -> String, onSelect: (T) -> Unit) {
    if (LocalDensity.current.fontScale > 1.3f) return ChoiceRow(title, options, selected, label, onSelect)
    val shape = RoundedCornerShape(12.dp)
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
        Text(title, style = MaterialTheme.typography.titleMedium)
        Row(Modifier.padding(top = 10.dp).fillMaxWidth().clip(shape).background(Cp.GlassFill).border(1.dp, Cp.GlassStroke, shape).padding(3.dp).selectableGroup()) {
            options.forEach { o ->
                val on = o == selected
                val bg by animateColorAsState(if (on) Color.White.copy(alpha = 0.18f) else Color.Transparent, tween(Cp.ControlMs), label = "segment")
                Box(
                    Modifier.weight(1f).clip(RoundedCornerShape(9.dp)).background(bg).selectable(selected = on, role = Role.RadioButton) { if (!on) onSelect(o) }
                        .heightIn(min = 42.dp).padding(horizontal = 2.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(label(o), style = MaterialTheme.typography.labelLarge, color = if (on) Cp.TextStrong else Cp.TextSoft, textAlign = TextAlign.Center, maxLines = 1)
                }
            }
        }
    }
}

/** The placing screen's "Done" (the settings pages' small glass button). */
@Composable
fun DoneButton(onClick: () -> Unit) = SmallButton("Done", onClick)

@Composable
internal fun SmallButton(text: String, onClick: () -> Unit) {
    Box(
        Modifier.clip(CircleShape).background(Cp.GlassFillStrong).border(1.dp, Cp.GlassStroke, CircleShape)
            .clickable(role = Role.Button, onClick = onClick).heightIn(min = 40.dp).padding(horizontal = 16.dp),
        contentAlignment = Alignment.Center,
    ) { Text(text, style = MaterialTheme.typography.labelLarge, color = Cp.TextStrong) }
}
