package com.tonihk00.clearplay.widget

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import java.io.File

/** 1.6.6 §7: the card behind a widget. [Cover] is 1.6.5's: the cover's colour fading to near-black. */
@Serializable
enum class WidgetBackground(val label: String) { Cover("Cover colour"), Blurred("Blurred cover"), Dark("Dark"), Black("Black"), Transparent("Transparent") }

@Serializable
enum class WidgetTextSize(val label: String, val scale: Float) { Small("Small", 0.9f), Normal("Normal", 1f), Large("Large", 1.15f) }

@Serializable
enum class WidgetPlayColour(val label: String) { White("White"), Cover("From the cover"), AppIcon("Match the app icon") }

@Serializable
enum class WidgetButtonColour(val label: String) { White("White"), AppIcon("Match the app icon") }

/**
 * How one placed widget looks (1.6.6 §7). Every default draws 1.6.5's widget exactly.
 * [opacity] 0–100: the card's strength; [DEFAULT_OPACITY] is 1.6.5's ≈55 → 82 % gradient.
 */
@Serializable
data class WidgetOptions(
    val background: WidgetBackground = WidgetBackground.Cover,
    val opacity: Int = DEFAULT_OPACITY,
    val heart: Boolean = true,
    /** Large: the time and the progress line (off also stops that widget's 15 s progress redraws). */
    val time: Boolean = true,
    /** Large: "Up next" and the album line. */
    val upNext: Boolean = true,
    /** Small: the title (off: the cover and the play button only). */
    val title: Boolean = true,
    /** Wide and Large: a shuffle button after the heart. */
    val shuffle: Boolean = false,
    val textSize: WidgetTextSize = WidgetTextSize.Normal,
    val playColour: WidgetPlayColour = WidgetPlayColour.White,
    val buttonColour: WidgetButtonColour = WidgetButtonColour.White,
) {
    val isDefault: Boolean get() = this == WidgetOptions()

    /** A colour follows the app icon: an icon change redraws this widget. */
    val matchesIcon: Boolean get() = playColour == WidgetPlayColour.AppIcon || buttonColour == WidgetButtonColour.AppIcon

    /** The slider's lowest value for [background]: 0 only with Transparent (a card always shows behind text otherwise). */
    val minOpacity: Int get() = if (background == WidgetBackground.Transparent) 0 else MIN_OPACITY

    companion object {
        /** 1.6.5's card ends at alpha 0xD1 (82 %); the slider is that end alpha in %. */
        const val DEFAULT_OPACITY = 82
        const val MIN_OPACITY = 20

        /**
         * The card's two alphas (top-left, bottom-right) for [opacity] %: the end alpha is [opacity] % and the start
         * keeps 1.6.5's ratio (0x8C : 0xD1), so the default gives exactly 1.6.5's 0x8C → 0xD1.
         */
        fun cardAlphas(opacity: Int): Pair<Int, Int> {
            val end = (opacity.coerceIn(0, 100) * 255 + 50) / 100
            return end * 0x8C / 0xD1 to end
        }

        /**
         * The fade behind the text (black, alpha 0–255): it tops a card lighter than 1.6.5's up to 1.6.5's start
         * alpha, so the text stays readable on any wallpaper; none at the default or above. With Transparent there
         * is no card and the fade is the slider's: 0x8C at 100 %, none at 0.
         */
        fun textFadeAlpha(o: WidgetOptions): Int = when (o.background) {
            WidgetBackground.Transparent -> 0x8C * o.opacity.coerceIn(0, 100) / 100
            else -> (0x8C - cardAlphas(o.opacity).first).coerceAtLeast(0)
        }
    }
}

/** Colour rules for the play button and the other glyphs (1.6.6 §7): WCAG contrast. */
object WidgetColours {
    /** The play button's glyph (1.6.5's). */
    const val GLYPH = 0xFF0B0B0E.toInt()
    /** The card's dark end, what the other glyphs sit on. */
    const val CARD = 0xFF0B0B0E.toInt()

    fun luminance(c: Int): Double {
        fun ch(v: Int): Double { val x = v / 255.0; return if (x <= 0.03928) x / 12.92 else Math.pow((x + 0.055) / 1.055, 2.4) }
        return 0.2126 * ch((c shr 16) and 0xFF) + 0.7152 * ch((c shr 8) and 0xFF) + 0.0722 * ch(c and 0xFF)
    }

    fun contrast(a: Int, b: Int): Double {
        val la = luminance(a); val lb = luminance(b)
        return (maxOf(la, lb) + 0.05) / (minOf(la, lb) + 0.05)
    }

    /** [c] (opaque) mixed towards white in small steps until it has [ratio] against [against] (dark). */
    fun lightened(c: Int, against: Int, ratio: Double = 4.5): Int {
        var r = (c shr 16) and 0xFF; var g = (c shr 8) and 0xFF; var b = c and 0xFF
        var out = 0xFF000000.toInt() or (r shl 16) or (g shl 8) or b
        var i = 0
        while (contrast(out, against) < ratio && i < 64) {
            r += ((255 - r) + 7) / 8; g += ((255 - g) + 7) / 8; b += ((255 - b) + 7) / 8
            out = 0xFF000000.toInt() or (r.coerceAtMost(255) shl 16) or (g.coerceAtMost(255) shl 8) or b.coerceAtMost(255)
            i++
        }
        return out
    }

    /** The play button's disc: null = 1.6.5's white. */
    fun playDisc(o: WidgetOptions, coverTint: Int?, accent: Int): Int? = when (o.playColour) {
        WidgetPlayColour.White -> null
        WidgetPlayColour.Cover -> coverTint?.let { lightened(it, GLYPH) }
        WidgetPlayColour.AppIcon -> lightened(accent, GLYPH)
    }

    /** The other glyphs' colour: null = 1.6.5's white. */
    fun buttons(o: WidgetOptions, accent: Int): Int? = when (o.buttonColour) {
        WidgetButtonColour.White -> null
        WidgetButtonColour.AppIcon -> lightened(accent, CARD)
    }
}

/**
 * filesDir/widget-options.json: every placed widget's [WidgetOptions] by appWidgetId, written whole
 * next to it and renamed over it (like widget.json). Not in the settings backup. A widget missing
 * from it, an unknown key or a broken file: the defaults. Removed in the receivers' onDeleted.
 */
class WidgetOptionsStore(private val file: File) {
    private val lock = Any()
    private val state = MutableStateFlow(read())

    /** appWidgetId → options (only widgets whose options were changed). */
    val all: StateFlow<Map<Int, WidgetOptions>> = state.asStateFlow()

    fun of(id: Int): WidgetOptions = state.value[id] ?: WidgetOptions()

    /** One widget's options as they change: another widget's change doesn't emit here. */
    fun flowOf(id: Int): kotlinx.coroutines.flow.Flow<WidgetOptions> =
        state.map { it[id] ?: WidgetOptions() }.distinctUntilChanged()

    fun set(id: Int, o: WidgetOptions) = synchronized(lock) {
        val next = if (o.isDefault) state.value - id else state.value + (id to o)
        if (next != state.value) write(next)
    }

    fun update(id: Int, change: (WidgetOptions) -> WidgetOptions) = synchronized(lock) { set(id, change(of(id))) }

    fun remove(ids: Collection<Int>) = synchronized(lock) {
        val next = state.value - ids.toSet()
        if (next != state.value) write(next)
    }

    private fun write(m: Map<Int, WidgetOptions>) {
        runCatching {
            file.parentFile?.mkdirs()
            val tmp = File(file.parentFile, file.name + ".tmp")
            tmp.writeText(json.encodeToString(serializer, m.mapKeys { it.key.toString() }))
            if (!tmp.renameTo(file)) {
                file.delete()
                tmp.renameTo(file)
            }
        }
        state.value = m
    }

    private fun read(): Map<Int, WidgetOptions> = runCatching {
        if (!file.exists()) return emptyMap()
        json.decodeFromString(serializer, file.readText()).mapNotNull { (k, v) -> k.toIntOrNull()?.let { it to v } }.toMap()
    }.getOrElse { emptyMap() }

    private companion object {
        val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; encodeDefaults = false }
        val serializer = MapSerializer(String.serializer(), WidgetOptions.serializer())
    }
}
