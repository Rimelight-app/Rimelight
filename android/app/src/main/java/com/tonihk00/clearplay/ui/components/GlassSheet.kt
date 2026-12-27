package com.tonihk00.clearplay.ui.components

import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imeAnimationTarget
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.collectLatest
import androidx.compose.runtime.snapshotFlow
import androidx.compose.animation.core.LinearEasing
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.graphics.graphicsLayer
import com.tonihk00.clearplay.ui.liquid.*
import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.produceState
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.unit.IntSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.*
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.dialog
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.traversalIndex
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.ui.theme.Cp
import com.tonihk00.clearplay.ui.theme.LocalReduceMotion
import dev.chrisbanes.haze.HazeState
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * Where the app's bottom sheets (song menu, sleep timer) are drawn: one place in the activity's
 * own window, above the page, the dock and the full player, which are all Haze sources
 * (AppRoot). A Material ModalBottomSheet draws in a window of its own, where Haze can't see
 * them, so these sheets are an overlay instead.
 */
@Stable
class SheetHost {
    internal var content by mutableStateOf<(@Composable () -> Unit)?>(null)
        private set
    private var owner by mutableStateOf<Any?>(null)
    /** When the last sheet went, on the system's clock (ns). */
    private var goneAt = 0L

    /** Live blur source, or null (blur off): the sheet then uses liveGlass's solid fallback. */
    var haze by mutableStateOf<HazeState?>(null)

    /** The full player is open under the sheet (AppRoot): the sheet's glass blurs only what is under the player. */
    var overFullPlayer by mutableStateOf(false)

    /** The pages' blurred cover (AppRoot): what the song menu's glass ([SheetGlass.Menu]) is worked out from. */
    var backdrop by mutableStateOf<ImageBitmap?>(null)

    /** A sheet is showing: everything under it is hidden from TalkBack (AppRoot). */
    val showing: Boolean get() = content != null

    /** Returns whether it takes the place of another sheet: the page is dark already and stays it. */
    internal fun show(key: Any, sheet: @Composable () -> Unit): Boolean {
        val next = content != null || System.nanoTime() - goneAt < NEXT_NS
        owner = key
        content = sheet
        return next
    }

    internal fun hide(key: Any) {
        if (owner === key) {
            owner = null
            content = null
            goneAt = System.nanoTime()
        }
    }

    /** Draws the sheet that is showing, if any. Put this above everything it should cover. */
    @Composable
    fun Overlay() {
        // Each sheet comes up by itself, also when it follows another one at once.
        androidx.compose.runtime.key(owner) { content?.invoke() }
    }

    private companion object { const val NEXT_NS = 50_000_000L }
}

/** The app's sheet host (AppRoot). Null in tests and previews: sheets then draw in place. */
val LocalSheetHost = staticCompositionLocalOf<SheetHost?> { null }

val SheetShape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)

/** Black under the sheet's glass tint (blur on or off). */
const val SheetDim = 0.6f

/** A sheet's glass: [Standard] (liveGlass, [SheetDim]) or [Menu] (the song menu's lighter glass, [MenuGlass]). */
enum class SheetGlass { Standard, Menu }

/** The colour of a sheet's faint line: TextFaint, or TextSoft where the song menu's glass needs it ([MenuGlass]). */
val LocalSheetFaint = staticCompositionLocalOf { Cp.TextFaint }

/**
 * A modal bottom sheet of frosted glass (liveGlass: the app's blur, tint, fill and border).
 * Slides up when shown; the dim scrim (tap), dragging it down and Back close it (sliding down,
 * then [onDismiss]). [onDismiss] called by the content itself closes it at once, like the
 * Material sheet it replaces. TalkBack reads it as a dialog named [paneTitle]. [keyboard]: it has a text field,
 * so it stands on the keyboard, and Back puts the keyboard away before it closes the sheet.
 */
@Composable
fun GlassSheet(paneTitle: String, onDismiss: () -> Unit, glass: SheetGlass = SheetGlass.Standard, keyboard: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
    val host = LocalSheetHost.current
    if (host == null) {
        GlassSheetLayout(null, paneTitle, onDismiss, glass = glass, backdrop = LocalPageBackdrop.current, keyboard = keyboard, content = content)
        return
    }
    val dismiss by rememberUpdatedState(onDismiss)
    val body by rememberUpdatedState(content)
    val title by rememberUpdatedState(paneTitle)
    val key = remember { Any() }
    val next = remember { booleanArrayOf(false) }
    DisposableEffect(host, key) {
        next[0] = host.show(key) { GlassSheetLayout(host.haze, title, { dismiss() }, overFullPlayer = host.overFullPlayer, glass = glass, backdrop = host.backdrop, keyboard = keyboard, dark = next[0]) { body() } }
        onDispose { host.hide(key) }
    }
}

/**
 * The sheet itself, drawn where it is called. [haze] null: solid dark glass.
 * [glass] [SheetGlass.Menu] with the blur on: the song menu's glass, worked out from [backdrop].
 * [dark]: another sheet was here just now, so the page doesn't light up between the two.
 */
@Composable
fun GlassSheetLayout(
    haze: HazeState?,
    paneTitle: String,
    onDismiss: () -> Unit,
    overFullPlayer: Boolean = false,
    glass: SheetGlass = SheetGlass.Standard,
    backdrop: ImageBitmap? = null,
    keyboard: Boolean = false,
    dark: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    val liquid = LocalLiquidMode.current != LiquidMode.Off
    val reduce = LocalReduceMotion.current
    val entrance = remember { Animatable(if (liquid && !reduce) 1f else 0f) }
    val scope = rememberCoroutineScope()
    // 1 = hidden below the screen edge, 0 = fully up.
    val hidden = remember { Animatable(1f) }
    var heightPx by remember { mutableIntStateOf(0) }
    var closing by remember { mutableStateOf(false) }
    var stayDark by remember { mutableStateOf(dark) }
    // A finger holds the sheet (drag or the list's pull at its top edge), until it settles.
    var dragging by remember { mutableStateOf(false) }
    val dismiss by rememberUpdatedState(onDismiss)
    val focus = remember { FocusRequester() }

    fun close(velocity: Float = 0f) {
        if (closing) return
        closing = true
        scope.launch {
            // Back, the scrim, a swipe down: BackMotion's timing (as before: 300 ms, EaseOutSoft).
            when {
                reduce -> hidden.snapTo(1f)
                liquid && velocity != 0f -> hidden.animateTo(1f, LiquidTokens.Motion.Sheet, velocity / heightPx)
                else -> hidden.animateTo(1f, com.tonihk00.clearplay.ui.BackMotion.spec())
            }
            dismiss()
        }
    }

    val keyboardAway = if (keyboard) rememberKeyboardAway() else null
    /** Back, as a button, key or gesture: from a text field it puts the keyboard away first, as everywhere on Android. */
    fun back() {
        if (closing || keyboardAway?.invoke() != true) close()
    }

    LaunchedEffect(heightPx > 0) {
        if (heightPx == 0) return@LaunchedEffect
        if (liquid) {
            hidden.snapTo(0f)
            if (!reduce) entrance.animateTo(0f, LiquidTokens.Motion.Sheet)
        } else if (reduce) hidden.snapTo(0f) else hidden.animateTo(0f, tween(Cp.ScreenMs, easing = Cp.EaseOutSoft))
        stayDark = false
    }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    // Overlay priority: the sheet is on top of everything, so it takes Back before the full player
    // and the page stack, whose handlers (normal priority) can register again after the sheet opened
    // and would then take Back first (1.6.1: the menu over the full player's queue ignored a Back).
    val dispatcher = androidx.navigationevent.compose.LocalNavigationEventDispatcherOwner.current?.navigationEventDispatcher
    if (dispatcher == null) {
        BackHandler { back() }
    } else {
        val onBack by rememberUpdatedState({ back() })
        val handler = remember { OverlayBackHandler { onBack() } }
        DisposableEffect(dispatcher, handler) {
            dispatcher.addHandler(handler, androidx.navigationevent.NavigationEventDispatcher.PRIORITY_OVERLAY)
            onDispose { handler.remove() }
        }
    }

    // The song menu's glass (blur on only; blur off keeps the solid fallback): its black is worked
    // out once the sheet's place is known, off the main thread, and eases in over ScreenMs.
    val menu = glass == SheetGlass.Menu && haze != null
    var window by remember { mutableStateOf(IntSize.Zero) }
    val mode = com.tonihk00.clearplay.ui.LocalBackdropMode.current
    val blurMarginPx = with(LocalDensity.current) { 28.dp.toPx() }
    val landscape = window.width > window.height
    val menuPick by produceState<MenuGlass.Pick?>(null, menu, backdrop, mode, window, heightPx) {
        if (!menu || heightPx == 0 || window == IntSize.Zero) return@produceState
        value = withContext(Dispatchers.Default) {
            val cover = backdrop?.let { MenuGlass.coverOf(it) }
            val top = (window.height - heightPx).coerceAtLeast(0).toFloat()
            MenuGlass.pick(MenuGlass.brightest(cover, mode, window.width.toFloat(), window.height.toFloat(), top, blurMarginPx), landscape)
        }
    }
    val menuDim = remember { Animatable(MenuGlass.MAX) }
    LaunchedEffect(menuPick) {
        val d = menuPick?.dim ?: return@LaunchedEffect
        if (reduce) menuDim.snapTo(d) else menuDim.animateTo(d, tween(Cp.ScreenMs, easing = Cp.EaseOutSoft))
    }

    // Liquid song menu (Full mode): the refracting glass is drawn live only while the sheet is
    // still. While it moves (opening, a drag, settling, closing) a matched live frost samples
    // instead, and the glass's last render fades out without sampling again; once the sheet has
    // rested it renders once more and fades back in (LiquidSheet: SheetGlassIn/Out/Rest).
    val hybrid = liquid && menu && LocalLiquidMode.current == LiquidMode.Full
    var glassLive by remember { mutableStateOf(false) }
    val glassMix = remember { Animatable(0f) }
    val glassCache = if (hybrid) rememberGraphicsLayer() else null
    // Read by the glass's draw: a flag, so the sheet is not re-recorded at every moving frame.
    val glassRecords by remember {
        derivedStateOf { glassLive && !closing && !dragging && hidden.value == 0f && entrance.value == 0f }
    }
    if (hybrid) {
        LaunchedEffect(Unit) {
            snapshotFlow {
                heightPx == 0 || closing || dragging || entrance.isRunning || hidden.isRunning ||
                    hidden.value != 0f || entrance.value != 0f
            }.distinctUntilChanged().collectLatest { moving ->
                if (moving) {
                    sheetMark("Rimelight.sheet.move")
                    glassLive = false
                    if (reduce) glassMix.snapTo(0f) else glassMix.animateTo(0f, tween(SheetGlassOutMs, easing = LinearEasing))
                } else {
                    delay(SheetGlassRestMs)
                    sheetMark("Rimelight.sheet.glass")
                    glassLive = true
                    if (reduce) glassMix.snapTo(1f) else glassMix.animateTo(1f, tween(SheetGlassInMs, easing = Cp.EaseOutSoft))
                }
            }
        }
    }

    Box(Modifier.fillMaxSize().then(if (glass == SheetGlass.Menu) Modifier.onSizeChanged { window = it } else Modifier)) {
        Box(
            Modifier
                .fillMaxSize()
                .testTag("sheetScrim")
                .drawBehind { drawRect(Color.Black.copy(alpha = 0.45f * if (stayDark && !closing && !dragging) 1f else (1f - hidden.value).coerceIn(0f, 1f) * (1f - entrance.value).coerceIn(0f, 1f))) }
                .pointerInput(Unit) { detectTapGestures { close() } }
                .semantics {
                    traversalIndex = 1f
                    contentDescription = "Close sheet"
                    onClick { close(); true }
                },
        )
        val drag = rememberDraggableState { dy ->
            dragging = true
            if (heightPx > 0 && !closing) scope.launch { hidden.snapTo((hidden.value + dy / heightPx).coerceIn(0f, 1f)) }
        }
        fun settle(velocity: Float) {
            dragging = false
            if (closing) return
            if (hidden.value > .25f || velocity > 1500f) close(velocity)
            else scope.launch {
                when {
                    !liquid -> hidden.animateTo(0f, tween(Cp.ControlMs, easing = Cp.EaseOutSoft))
                    reduce -> hidden.snapTo(0f)
                    else -> hidden.animateTo(0f, LiquidTokens.Motion.Sheet, velocity / heightPx.coerceAtLeast(1))
                }
            }
        }
        // A scrollable menu consumes the gesture first. Only take over at its top edge.
        val scroll = remember(drag, reduce) {
            object : NestedScrollConnection {
                override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                    if (source != NestedScrollSource.UserInput || available.y <= 0f) return Offset.Zero
                    drag.dispatchRawDelta(available.y)
                    return Offset(0f, available.y)
                }
                override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                    if (source != NestedScrollSource.UserInput || available.y >= 0f || hidden.value <= 0f) return Offset.Zero
                    val dy = maxOf(available.y, -hidden.value * heightPx)
                    drag.dispatchRawDelta(dy)
                    return Offset(0f, dy)
                }
                override suspend fun onPreFling(available: Velocity): Velocity {
                    if (hidden.value <= 0f) {
                        dragging = false
                        return Velocity.Zero
                    }
                    settle(available.y)
                    return Velocity(0f, available.y)
                }
            }
        }
        val frame = Modifier
                .align(Alignment.BottomCenter)
                .then(if (keyboard) Modifier.imePadding() else Modifier)
                // Below the clock, however much is in it; on its side also clear of the camera and the buttons.
                .windowInsetsPadding(WindowInsets.statusBars.union(WindowInsets.displayCutout).only(WindowInsetsSides.Top))
                .then(if (liquid) Modifier.sideInsets().navigationBarsPadding().padding(sheetGap) else Modifier)
                .fillMaxWidth()
                .onSizeChanged { heightPx = it.height }
                .offset { IntOffset(0, (hidden.value * heightPx).roundToInt()) }
                // Not drawn until measured, so it never flashes at the top before sliding up.
                .alpha(if (heightPx == 0) 0f else 1f)
                .then(if (liquid) Modifier.graphicsLayer {
                    val amount = entrance.value.coerceIn(0f, 1f)
                    translationY = 24.dp.toPx() * amount
                    scaleX = 1f - .04f * amount
                    scaleY = scaleX
                    alpha = (1f - amount) * (1f - hidden.value).coerceIn(0f, 1f)
                } else Modifier)
                .testTag("sheet")
                .semantics {
                    this.paneTitle = paneTitle
                    dialog()
                    isTraversalGroup = true
                    traversalIndex = 0f
                }
                .draggable(
                    drag, Orientation.Vertical,
                    onDragStopped = { velocity -> settle(velocity) },
                )
                .nestedScroll(scroll)
        val minFill = if (menu) maxOf(.34f, menuPick?.dim ?: MenuGlass.MAX) else .34f
        // The page behind is dimmed like the scrim and more: text over a white cover
        // stays readable (white 7:1, the faint line 3:1 over pure white).
        val material = if (liquid) {
                        Modifier.liquidGlass(menuPiece, haze, sheetShape,
                            belowFullPlayer = overFullPlayer, sigma = menuSigma, fill = menuFill,
                            minFill = minFill)
                    } else if (menu) {
                        Modifier.menuGlass(haze, { menuDim.value }, belowFullPlayer = overFullPlayer)
                    } else {
                        Modifier.liveGlass(haze, SheetShape, dim = SheetDim, belowFullPlayer = overFullPlayer)
                    }
        val keys = Modifier
                // Focus moves into the sheet (keyboard, D-pad, TalkBack). A focused node gets the
                // Back key before the back dispatcher (Compose would only clear the focus), so the
                // sheet takes it itself; the back gesture goes through BackHandler below.
                .onPreviewKeyEvent { e ->
                    if (e.key == Key.Back || e.key == Key.Escape) {
                        if (e.type == KeyEventType.KeyUp) back()
                        true
                    } else {
                        false
                    }
                }
                .focusRequester(focus)
                .focusable()
        val body: @Composable ColumnScope.() -> Unit = {
            if (menu) {
                val faint by animateColorAsState(
                    if (menuPick?.softFaint == true) Cp.TextSoft else Cp.TextFaint,
                    tween(if (reduce) 0 else Cp.ScreenMs, easing = Cp.EaseOutSoft), label = "sheetFaint",
                )
                CompositionLocalProvider(LocalSheetFaint provides faint) { content() }
            } else {
                content()
            }
        }
        if (hybrid && haze != null && glassCache != null) {
            val input = rememberLiquidInput(haze, overFullPlayer)
            Box(frame.then(keys)) {
                Box(Modifier.matchParentSize().liquidFrost(menuPiece, input, sheetShape, menuSigma))
                Box(
                    Modifier.matchParentSize()
                        // One recorded layer: modulated alpha needs no buffer of its own.
                        .graphicsLayer {
                            alpha = glassMix.value
                            compositingStrategy = androidx.compose.ui.graphics.CompositingStrategy.ModulateAlpha
                        }
                        .drawWithContent {
                            // Live only at rest; otherwise its last render, without sampling.
                            if (glassRecords) {
                                glassCache.record { this@drawWithContent.drawContent() }
                            }
                            drawLayer(glassCache)
                        }
                        .liquidRefraction(menuPiece, input, sheetShape, menuSigma),
                )
                Column(Modifier.liquidSurface(menuPiece, sheetShape, menuFill, minFill), content = body)
            }
        } else {
            Column(frame.then(material).then(keys).then(if (liquid) Modifier else Modifier.sideInsets()), content = body)
        }
    }
}

/**
 * Puts the keyboard away, and returns whether there was one to put away. A sheet takes Back before the keyboard's own
 * handler (overlay priority), so it has to do this itself.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun rememberKeyboardAway(): () -> Boolean {
    val controller by rememberUpdatedState(LocalSoftwareKeyboardController.current)
    val density by rememberUpdatedState(LocalDensity.current)
    val visible by rememberUpdatedState(WindowInsets.isImeVisible)
    val now by rememberUpdatedState(WindowInsets.ime)
    val target by rememberUpdatedState(WindowInsets.imeAnimationTarget)
    return remember {
        {
            // One on its way out has a height but no target any more; a floating one never has a height.
            val up = target.getBottom(density) > 0 || visible && now.getBottom(density) == 0
            if (up) controller?.hide()
            up && controller != null
        }
    }
}

/**
 * The song menu's glass (1.6.7 §3): the app's blur, then only [dim] black (read while drawing, so
 * easing it redraws without recomposing), no navy layer, the white fill and the border.
 */
private fun Modifier.menuGlass(haze: HazeState, dim: () -> Float, belowFullPlayer: Boolean): Modifier =
    this.clip(SheetShape)
        .appBlur(haze, belowFullPlayer, GlassTint.Navy.base)
        .drawBehind { drawRect(Color.Black.copy(alpha = dim())) }
        .background(Cp.GlassFill)
        .border(1.dp, Cp.GlassStroke, SheetShape)

/** An overlay's Back (button, key and gesture), registered with overlay priority (sheets, the About window). */
internal class OverlayBackHandler(private val back: () -> Unit) :
    androidx.navigationevent.NavigationEventHandler<androidx.navigationevent.NavigationEventInfo>(
        androidx.navigationevent.NavigationEventInfo.None, true,
    ) {
    override fun onBackCompleted() { back() }
}

/** A zero-length trace marker at a material switch of the hybrid sheet (profiling only). */
private fun sheetMark(name: String) {
    android.os.Trace.beginSection(name)
    android.os.Trace.endSection()
}
