package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.ConnectionMonitor
import com.tonihk00.clearplay.data.ConnectionMonitor.Answer
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.SubsonicClient
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.headersOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.util.concurrent.TimeUnit

/** 1.8.0 D4: offline after two failed checks two seconds apart, online after one good one; a refused login at once. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180ConnectionTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var answer = Answer.Ok
    private var asked = 0
    private val said = ArrayList<Boolean>()
    private val cm get() = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)

    @Before fun network() {
        val caps = org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
        shadowOf(caps).addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
        shadowOf(cm).setNetworkCapabilities(cm.activeNetwork, caps)
    }

    @After fun stop() = scope.cancel()

    private fun client(name: String = "one") = SubsonicClient(ServerConfig("http://$name.local", "demo", "t", "s"), HttpClient(MockEngine {
        asked++
        val body = when (answer) {
            Answer.Ok -> """{"subsonic-response":{"status":"ok"}}"""
            Answer.Refused -> """{"subsonic-response":{"status":"failed","error":{"code":40,"message":"no"}}}"""
            Answer.None -> throw java.io.IOException("no route")
        }
        respond(body, headers = headersOf(HttpHeaders.ContentType, "application/json"))
    }))

    private var now = client()
    private fun monitor() = ConnectionMonitor(RuntimeEnvironment.getApplication(), scope) { now }.also { m ->
        scope.launch { m.online.collect { said += it } }
        idle()
        assertEquals(listOf(true), said)
        asked = 0
    }

    private fun idle() = repeat(30) { ShadowLooper.idleMainLooper(); Thread.sleep(4) }
    private fun later(ms: Long) { ShadowLooper.idleMainLooper(ms, TimeUnit.MILLISECONDS); idle() }

    @Test fun offlineOnlyAfterTwoFailedChecksTwoSecondsApart() {
        val m = monitor()
        answer = Answer.None
        m.recheck(); idle()
        assertEquals("one failed", 1 to listOf(true), asked to said)
        later(1_500)
        assertEquals("not two seconds yet", 1 to listOf(true), asked to said)
        later(600)
        assertEquals("the second one failed too", 2 to listOf(true, false), asked to said)
        answer = Answer.Ok
        m.recheck(); idle()
        assertEquals("one good one is enough", 3 to listOf(true, false, true), asked to said)
    }

    @Test fun aMomentWithoutTheServerIsNeverShown() {
        val m = monitor()
        answer = Answer.None
        m.recheck(); idle()
        answer = Answer.Ok
        later(2_100)
        assertEquals(2 to listOf(true), asked to said)
        // The next lost one starts from the beginning.
        answer = Answer.None
        m.recheck(); idle()
        later(1_500)
        assertEquals(listOf(true), said)
    }

    /** Every page that gets no answer asks for a check: that must not put off the second one for ever. */
    @Test fun requestsThatKeepFailingDontKeepItOnline() {
        val m = monitor()
        answer = Answer.None
        repeat(7) { m.recheck(); idle(); ShadowLooper.idleMainLooper(300, TimeUnit.MILLISECONDS) }
        assertEquals("2.1 s after the first", listOf(true, false), said.also { idle() })
    }

    @Test fun flightModeIsNoticedTheSameWay() {
        val m = monitor()
        shadowOf(cm).setNetworkCapabilities(cm.activeNetwork, org.robolectric.shadows.ShadowNetworkCapabilities.newInstance())
        m.recheck(); idle()
        assertEquals(listOf(true), said)
        later(2_100)
        assertEquals("nothing is sent without a network", 0 to listOf(true, false), asked to said)
    }

    @Test fun aRefusedLoginCountsAtOnce() {
        val m = monitor()
        answer = Answer.Refused
        m.recheck(); idle()
        assertEquals(1 to listOf(true, false), asked to said)
        assertEquals(true, m.loginRefused.value)
    }

    @Test fun aFailedCheckOfAnotherServerDoesntCount() {
        val m = monitor()
        answer = Answer.None
        m.recheck(); idle()
        later(1_000)
        now = client("two")
        m.recheck(); idle()
        later(1_500)
        assertEquals("the second server has failed once, 1.5 s ago", listOf(true), said)
        later(600)
        assertEquals(listOf(true, false), said)
    }
}
