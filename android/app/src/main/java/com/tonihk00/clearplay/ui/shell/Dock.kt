package com.tonihk00.clearplay.ui.shell

import androidx.compose.animation.core.tween
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.State
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import com.tonihk00.clearplay.player.PlayerState
import com.tonihk00.clearplay.ui.components.CpIcon
import com.tonihk00.clearplay.ui.components.GlassTint
import com.tonihk00.clearplay.ui.components.liveGlass
import com.tonihk00.clearplay.ui.components.sideInsets
import com.tonihk00.clearplay.ui.liquid.LiquidMode
import com.tonihk00.clearplay.ui.liquid.LocalLiquidMode
import com.tonihk00.clearplay.ui.player.MiniPlayer
import com.tonihk00.clearplay.ui.player.PlayerControls
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.HazeState

/** Mini player and tab bar, both frosted glass floating over the page. */
@Composable
internal fun Dock(nav: NavHostController, state: State<PlayerState>, controls: PlayerControls, haze: HazeState?, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    // The active tab is the last tab in the history (an album opened from Search belongs to Search).
    // currentBackStack is @RestrictTo, used on purpose (see BackDuringTransition).
    @android.annotation.SuppressLint("RestrictedApi")
    val stack by nav.currentBackStack.collectAsState()
    val selected = stack.lastOrNull { e -> Tab.entries.any { it.route == e.destination.route } }
        ?.let { e -> Tab.entries.first { it.route == e.destination.route } }
    DockContent(
        { Bar(state, controls, onOpen, haze, it) }, haze,
        selected = selected,
        onTab = { t ->
            if (t == selected) {
                // Tapping the current tab goes back to its first page.
                nav.popBackStack(t.route, inclusive = false)
            } else {
                android.os.Trace.beginSection("Rimelight.tab.switch")
                android.os.Trace.endSection()
                nav.navigate(t.route) {
                    popUpTo(Tab.Library.route) { saveState = true }
                    launchSingleTop = true
                    restoreState = true
                }
            }
        },
        modifier = modifier,
    )
}

/** The mini player. It alone reads the state here: a pause redraws the bar and nothing around it. */
@Composable
internal fun Bar(state: State<PlayerState>, controls: PlayerControls, onOpen: () -> Unit, haze: HazeState?, modifier: Modifier = Modifier) =
    MiniPlayer(state.value, controls, onOpen, haze, modifier)

@Composable
private fun DockContent(
    miniPlayer: @Composable (Modifier) -> Unit,
    haze: HazeState?,
    selected: Tab?,
    onTab: (Tab) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier.fillMaxWidth().sideInsets().navigationBarsPadding().padding(horizontal = 10.dp).padding(bottom = 6.dp)) {
        if (LocalLiquidMode.current == LiquidMode.Off) miniPlayer(Modifier.padding(bottom = 8.dp))
        if (LocalLiquidMode.current != LiquidMode.Off) {
            val size = sharedLabelSize(cells = true)
            com.tonihk00.clearplay.ui.liquid.GlassTabBar(selected?.ordinal ?: 0, haze, { onTab(Tab.entries[it]) }) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    TabLabel(Tab.entries[it], Color.White, size)
                }
            }
        } else {
            Row(
                Modifier.fillMaxWidth().liveGlass(haze, RoundedCornerShape(22.dp), opaque = true, tint = GlassTint.Neutral, bar = true).padding(horizontal = 6.dp, vertical = 2.dp),
                horizontalArrangement = Arrangement.SpaceAround,
            ) {
                val size = sharedLabelSize()
                Tab.entries.forEach { t -> TabItem(t, t == selected, size) { onTab(t) } }
            }
        }
    }
}

@Composable
private fun TabItem(tab: Tab, selected: Boolean, labelSize: androidx.compose.ui.unit.TextUnit, onClick: () -> Unit) {
    val spec = tween<Color>(if (LocalReduceMotion.current) 0 else 150, easing = Cp.EaseOutSoft)
    val color by androidx.compose.animation.animateColorAsState(if (selected) Cp.TextStrong else Cp.TextFaint, spec, label = "tab")
    val fill by androidx.compose.animation.animateColorAsState(if (selected) Cp.Accent else Cp.Accent.copy(alpha = 0f), spec, label = "tab fill")
    Column(
        Modifier.padding(vertical = 6.dp)
            .clip(RoundedCornerShape(16.dp))
            .drawBehind { drawRect(fill) }
            .clickable(remember { MutableInteractionSource() }, null, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 6.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        TabLabel(tab, color, labelSize)
    }
}

/**
 * The size at which all four labels fit beside each other. At normal text sizes that is their own; at a very large one the
 * first three used to take the room and "Settings" was cut to "Sett". [cells]: Liquid Glass gives each a quarter of the bar,
 * so the longest one counts; it keeps clear of the bar's round ends.
 */
@Composable
private fun sharedLabelSize(cells: Boolean = false): androidx.compose.ui.unit.TextUnit {
    val style = MaterialTheme.typography.labelMedium
    val density = LocalDensity.current
    val measurer = androidx.compose.ui.text.rememberTextMeasurer()
    val window = androidx.compose.ui.platform.LocalWindowInfo.current.containerSize.width
    return remember(style, density, window, cells) {
        val widths = Tab.entries.map { measurer.measure(it.label, style, softWrap = false, maxLines = 1).size.width }
        val need = if (cells) widths.max() * widths.size else widths.sum()
        // The dock's own margins (10 dp), the bar's (6 dp) and each label's (16 dp; in a cell 8), both sides.
        val room = window - with(density) { (if (cells) 2 * 10 + 2 * 8 * widths.size else 2 * 10 + 2 * 6 + 2 * 16 * widths.size).dp.roundToPx() }
        if (need <= room || room <= 0) style.fontSize else with(density) { (style.fontSize.toPx() * room / need).toSp() }
    }
}

@Composable
private fun TabLabel(tab: Tab, color: Color, size: androidx.compose.ui.unit.TextUnit = MaterialTheme.typography.labelMedium.fontSize) {
    CpIcon(tab.icon, size = 22.dp, tint = color)
    // One line always: at a large font size "Settings" wrapped letter by letter (2.0×); the
    // label shrinks just enough to fit instead. At normal sizes it fits, so nothing changes.
    Text(
        tab.label, style = MaterialTheme.typography.labelMedium, color = color, modifier = Modifier.padding(top = 3.dp),
        maxLines = 1, softWrap = false,
        autoSize = androidx.compose.foundation.text.TextAutoSize.StepBased(
            minFontSize = 8.sp, maxFontSize = size, stepSize = 0.5.sp,
        ),
    )
}

/** For screenshot tests: the dock without navigation. */
@Composable
internal fun DockPreview(state: PlayerState, selectedIndex: Int) {
    DockContent({ MiniPlayer(state, object : PlayerControls {}, {}, null, it) }, null, Tab.entries[selectedIndex], {})
}
