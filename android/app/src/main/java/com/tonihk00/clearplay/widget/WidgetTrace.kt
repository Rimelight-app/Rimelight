package com.tonihk00.clearplay.widget

import java.io.File
import java.util.concurrent.Executors

/**
 * The widget's own log (1.6.6 §1.5): the last ~[MAX] events of its update path, so a widget that
 * showed the wrong song or button can be explained afterwards. filesDir/widget-trace.txt, one line
 * per event: the time in ms (System.currentTimeMillis), the process id, the event, then song ids,
 * seq numbers and flags only (never a title, a server address or an account). Shared from
 * Settings → About → Share widget log. Release builds too.
 *
 * Written on its own thread, one small append per event, and only while a Rimelight widget is
 * placed (nothing at all otherwise). The file is cut back to the last [MAX] lines when it reaches
 * [MAX] + [SLACK], so a write never rewrites the whole file. Also on logcat under [TAG], the same
 * line (how the trace is read on a phone where run-as isn't possible).
 */
object WidgetTrace {
    const val TAG = "RimelightWidgetTrace"
    const val MAX = 1000
    const val SLACK = 200
    const val FILE = "widget-trace.txt"

    private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "rimelight-widget-trace").apply { isDaemon = true } }
    @Volatile private var file: File? = null
    private var lines = 0
    private val pid = android.os.Process.myPid()

    /** Is a widget placed? (WidgetRepo.placed; tests replace it.) Asked on the trace's own thread. */
    @Volatile var placed: () -> Boolean = { false }

    /** Tests: where log lines go (logcat by default). */
    @androidx.annotation.VisibleForTesting
    @Volatile var logcat: (String) -> Unit = { runCatching { android.util.Log.i(TAG, it) } }

    /** Where the trace is kept (ClearPlayApp.onCreate). Before that, nothing is written. */
    fun init(dir: File, placed: () -> Boolean) {
        this.placed = placed
        io.execute {
            placedAt = 0L
            val f = File(dir, FILE)
            lines = runCatching { if (f.exists()) f.useLines { it.count() } else 0 }.getOrDefault(0)
            file = f
        }
    }

    /** One event: [what] and its fields (song ids, seq numbers, flags, durations). Never blocks. */
    fun log(what: String, vararg fields: Pair<String, Any?>) {
        val line = buildString {
            append(System.currentTimeMillis()).append(" p").append(pid).append(' ').append(what)
            for ((k, v) in fields) append(' ').append(k).append('=').append(v ?: "-")
        }
        runCatching { io.execute { write(line) } }
    }

    private var placedAt = 0L
    private var placedNow = false

    /** [placed], asked at most once every 5 s (a binder call). */
    private fun anyPlaced(): Boolean {
        val now = android.os.SystemClock.elapsedRealtime()
        if (placedAt == 0L || now - placedAt > 5_000) {
            placedNow = runCatching { placed() }.getOrDefault(false)
            placedAt = now
        }
        return placedNow
    }

    private fun write(line: String) {
        val f = file ?: return
        if (!anyPlaced()) return
        logcat(line)
        runCatching {
            f.appendText(line + "\n")
            lines++
            if (lines >= MAX + SLACK) {
                val keep = f.readLines().takeLast(MAX)
                val tmp = File(f.parentFile, f.name + ".tmp")
                tmp.writeText(keep.joinToString("\n", postfix = "\n"))
                if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f) }
                lines = keep.size
            }
        }
    }

    /** The whole trace, oldest first, after every event logged so far (at most [MAX] + [SLACK] lines). */
    fun text(): String = runCatching {
        io.submit<String> { file?.takeIf { it.exists() }?.readText().orEmpty() }.get(5, java.util.concurrent.TimeUnit.SECONDS)
    }.getOrDefault("")

    /** Waits until every event logged so far is written (tests). */
    @androidx.annotation.VisibleForTesting
    fun flush() { runCatching { io.submit {}.get(5, java.util.concurrent.TimeUnit.SECONDS) } }

    /** A song's id for the trace ("-" for none). */
    fun id(song: com.tonihk00.clearplay.data.api.Song?): String = song?.id ?: "-"
}
