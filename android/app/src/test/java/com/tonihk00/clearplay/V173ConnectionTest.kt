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
