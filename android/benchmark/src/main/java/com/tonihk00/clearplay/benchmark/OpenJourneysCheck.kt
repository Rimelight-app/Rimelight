package com.tonihk00.clearplay.benchmark

import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.uiautomator.UiAutomatorTestScope
import com.tonihk00.clearplay.benchmark.Journeys.signInIfNeeded
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The [Open] journeys on an isolated emulator, without a benchmark rule: whether they run, and what they
 * report. The phone runs them only through [PhoneBenchmarks]. Arguments: journey, target (the .rtest app).
 */
@RunWith(AndroidJUnit4::class)
class OpenJourneysCheck : UiAutomatorTestScope() {
    @Test fun journey() {
        check(JourneyGuard.emulator && TARGET == JourneyGuard.APP) { "Emulator and the test app only" }
        val context = instrumentation.context
        context.startActivity(
            Intent().setClassName(JourneyGuard.APP, "com.tonihk00.clearplay.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        signInIfNeeded()
        val test = arg("journey", "")
        with(Open) {
            setup(test)
            send("start")
            measure(test, { send(it) }) { line -> instrumentation.sendStatus(2, Bundle().apply { putString("rimelight_life", line) }) }
            send("end")
        }
    }

    private fun send(name: String) =
        instrumentation.sendStatus(2, Bundle().apply { putString("rimelight", "$name=${SystemClock.elapsedRealtimeNanos()}") })
}
