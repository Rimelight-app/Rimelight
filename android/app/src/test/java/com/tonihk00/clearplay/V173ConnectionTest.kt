package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.ConnectionMonitor
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.SubsonicClient
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.HttpHeaders
import io.ktor.http.headersOf
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper

/** 1.7.3 (U6): only the latest check of the current server says whether it is reachable. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V173ConnectionTest {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    /** Robolectric's network has no capabilities: give it the internet. */
    @org.junit.Before fun network() {
        val cm = RuntimeEnvironment.getApplication().getSystemService(android.net.ConnectivityManager::class.java)
        val caps = org.robolectric.shadows.ShadowNetworkCapabilities.newInstance()
        org.robolectric.Shadows.shadowOf(caps).addCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
        org.robolectric.Shadows.shadowOf(cm).setNetworkCapabilities(cm.activeNetwork, caps)
    }

    @After fun stop() = scope.cancel()

    private fun client(name: String, answer: suspend () -> Boolean) = SubsonicClient(ServerConfig("http://$name.local", "demo", "t", "s"), HttpClient(MockEngine {
        if (answer()) respond("""{"subsonic-response":{"status":"ok"}}""", headers = headersOf(HttpHeaders.ContentType, "application/json"))
        else throw java.io.IOException("no route")
    }))

    private fun idle() = repeat(40) { ShadowLooper.idleMainLooper(); Thread.sleep(5) }

    /** The answers come from another thread, which a busy machine may keep waiting. */
    private fun idle(until: () -> Boolean) {
        val end = System.nanoTime() + 10_000_000_000
        do idle() while (!until() && System.nanoTime() < end)
    }

    /**
     * Second by second. In one step a check's time limit of 5 s would be over in no time, and a check that is
     * called off before its thread has started never reaches the server.
     */
    private fun pass(seconds: Int) = repeat(seconds) {
        ShadowLooper.idleMainLooper(1, java.util.concurrent.TimeUnit.SECONDS)
        repeat(5) { ShadowLooper.idleMainLooper(); Thread.sleep(5) }
    }

    @Test fun aSlowCheckThatWasReplacedNeverSaysOffline() {
        val slow = CompletableDeferred<Boolean>()
        var asked = 0
        val c = client("one") { if (asked++ == 0) slow.await() else true }
        val m = ConnectionMonitor(RuntimeEnvironment.getApplication(), scope) { c }
        val seen = ArrayList<Boolean>()
        idle()
        m.recheck(); idle()
        assertEquals("asked twice", 2, asked)
        assertTrue(m.online.value)
        slow.complete(false); idle()
        seen += m.online.value
        assertEquals(listOf(true), seen)
    }

    private fun raw(answer: suspend () -> String) = SubsonicClient(ServerConfig("http://raw.local", "demo", "t", "s"), HttpClient(MockEngine {
        respond(answer(), headers = headersOf(HttpHeaders.ContentType, "application/json"))
    }))

    private fun refusal(code: Int) = """{"subsonic-response":{"status":"failed","error":{"code":$code,"message":"no"}}}"""

    /** Changed password: still offline (downloads, nothing sent), but the app knows why, and when it is over. */
    @Test fun aRefusedLoginIsNotAMissingServer() {
        var answer = refusal(40)
        val c = raw { answer }
        val m = ConnectionMonitor(RuntimeEnvironment.getApplication(), scope) { c }
        idle()
        assertEquals(false to true, m.online.value to m.loginRefused.value)
        answer = refusal(0); m.recheck(); idle()
        assertEquals("some other error", false to false, m.online.value to m.loginRefused.value)
        answer = refusal(41); m.recheck(); idle()
        assertTrue(m.loginRefused.value)
        // Put right on the server: the next try, 20 s later, finds out by itself.
        answer = """{"subsonic-response":{"status":"ok"}}"""
        ShadowLooper.idleMainLooper(20, java.util.concurrent.TimeUnit.SECONDS); idle()
        assertEquals(true to false, m.online.value to m.loginRefused.value)
    }

    @Test fun aNameThatCannotBeFoundIsTriedAgainAndThenLeftAlone() {
        var asked = 0
        val c = client("dns") { if (asked++ == 0) throw java.net.UnknownHostException("dns.local") else true }
        val m = ConnectionMonitor(RuntimeEnvironment.getApplication(), scope) { c }
        idle()
        // Until 1.7.3 this one failed check made the app offline for 20 s; since 1.8.0 it takes two (V180ConnectionTest).
        assertEquals(true to false, m.online.value to m.loginRefused.value)
        // (The second check gets its answer from another thread, so its own time limit mustn't pass in the same step.)
        ShadowLooper.idleMainLooper(2, java.util.concurrent.TimeUnit.SECONDS); idle()
        ShadowLooper.idleMainLooper(18, java.util.concurrent.TimeUnit.SECONDS); idle()
        assertTrue(m.online.value)
        assertEquals(2, asked)
        ShadowLooper.idleMainLooper(120, java.util.concurrent.TimeUnit.SECONDS); idle()
        assertEquals("nothing is asked while all is well", 2, asked)
    }

    /** Wi-Fi, mobile data, VPN, Wi-Fi again within moments, the server away: one check at a time, one retry each 20 s. */
    @Test fun changingNetworksLeaveOneRetry() {
        val asked = java.util.concurrent.atomic.AtomicInteger()
        val c = client("away") { asked.incrementAndGet(); false }
        val m = ConnectionMonitor(RuntimeEnvironment.getApplication(), scope) { c }
        repeat(6) { val so = asked.get(); m.recheck(); idle { asked.get() > so } }
        val before = asked.get()
        pass(20); idle { asked.get() > before }
        assertEquals(before + 1, asked.get())
        pass(20); idle { asked.get() > before + 1 }
        assertEquals(before + 2, asked.get())
        assertFalse(m.online.value)
    }

    @Test fun anAnswerForAnEarlierServerIsDropped() {
        val first = CompletableDeferred<Boolean>()
        val one = client("one") { first.await() }
        val two = client("two") { true }
        var now = one
        val m = ConnectionMonitor(RuntimeEnvironment.getApplication(), scope) { now }
        idle()
        now = two
        first.complete(false); idle()
        assertTrue("the current server answered", m.online.value)
    }
}
