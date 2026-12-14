package com.tonihk00.clearplay.ui.player

import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import dev.chrisbanes.haze.HazeState

/**
 * The held queue row's frosted glass (1.6.7 §5): what it blurs. The full player's backdrop
 * and the queue's rows are Haze sources of [haze], but only while a row is lifted ([sourcesOn]),
 * so a queue nobody holds does no Haze work. Null (no QueueGlass) with Live glass blur off.
 */
@Stable
class QueueGlass(val haze: HazeState) {
    /** A row is lifted (or settling after its drop): the backdrop and the rows record for it. */
    var sourcesOn by mutableStateOf(false)

    /** The look being tried (see [QBlur]); [QBlur.Default] outside debug and rtest builds. */
    var tuning by mutableStateOf(QBlur.Default)
}

/**
 * The held row's blur settings. Debug and rtest builds read them from the system property
 * `debug.rimelight.qblur` = "<inputScale>,<sources>,<warmup>,<overlay>" (1.6.7 §5, picked on a
 * phone, then made constants and this switch removed):
 * - inputScale: 1.0, 0.75 or 0.5. Haze 2.1 scales the input as sqrt(0.25 + 0.75 q) of its
 *   quality q, so below 0.5 isn't possible.
 * - sources: what shows through, "br" (backdrop and rows), "b" or "r".
 * - warmup: "1" keeps the sources recording whenever the queue shows (no start-up cost when a
 *   row lifts, but Haze work while idle); "0" only while a row is lifted.
 * - overlay: black over the blur, 0.15 to 0.20.
 * Anything missing or unreadable keeps its default.
 */
data class QBlur(
    val inputScale: Float = 0.75f,
    val backdrop: Boolean = true,
    val rows: Boolean = true,
    val warmup: Boolean = false,
    val overlay: Float = 0.18f,
) {
    /** Haze's quality fraction for [inputScale] (HazePerformanceMode.Fixed). */
    val quality: Float get() = ((inputScale * inputScale - 0.25f) / 0.75f).coerceIn(0f, 1f)

    companion object {
        val Default = QBlur()
        const val PROPERTY = "debug.rimelight.qblur"

        fun parse(raw: String?): QBlur {
            val parts = raw?.trim().orEmpty().split(',').map { it.trim() }
            if (parts.all { it.isEmpty() }) return Default
            fun at(i: Int) = parts.getOrNull(i)?.takeIf { it.isNotEmpty() }
            val sources = at(1)?.lowercase()?.takeIf { s -> s.isNotEmpty() && s.all { it == 'b' || it == 'r' } }
            return QBlur(
                inputScale = at(0)?.toFloatOrNull()?.coerceIn(0.5f, 1f) ?: Default.inputScale,
                backdrop = sources?.contains('b') ?: Default.backdrop,
                rows = sources?.contains('r') ?: Default.rows,
                warmup = at(2)?.let { it == "1" } ?: Default.warmup,
                overlay = at(3)?.toFloatOrNull()?.coerceIn(0.15f, 0.20f) ?: Default.overlay,
            )
        }

        /** Reads the property in debug and rtest builds (a process: call it off the main thread). */
        fun read(): QBlur {
            if (!com.tonihk00.clearplay.BuildConfig.QBLUR_SWITCH) return Default
            val raw = runCatching {
                val p = ProcessBuilder("getprop", PROPERTY).redirectErrorStream(true).start()
                p.inputStream.bufferedReader().use { it.readText() }.also { p.waitFor() }
            }.getOrNull()
            return parse(raw)
        }
    }
}
