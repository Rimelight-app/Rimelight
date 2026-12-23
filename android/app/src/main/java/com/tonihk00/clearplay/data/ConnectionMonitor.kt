package com.tonihk00.clearplay.data

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.tonihk00.clearplay.data.api.SubsonicClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Whether the server answers. Checked at start, whenever the network changes and every
 * 20 s while offline, so the app falls back to downloads and returns by itself.
 *
 * One lost check says little (Wi-Fi changing over to mobile data, a lift): the app is offline only after
 * two in a row, [AGAIN_MS] apart, and online again after the first good one.
 */
class ConnectionMonitor(context: Context, private val scope: CoroutineScope, private val client: () -> SubsonicClient?) {
    private val cm = context.getSystemService(ConnectivityManager::class.java)
    private val _online = MutableStateFlow(hasNetwork())
    val online: StateFlow<Boolean> = _online
    private val _loginRefused = MutableStateFlow(false)
    /**
     * The server answers, but no longer takes this login (a changed password, a removed user). The app
     * stays offline then ([online]: its library is the downloads, nothing is sent), but it isn't the
     * network's fault, and only a new login helps.
     */
    val loginRefused: StateFlow<Boolean> = _loginRefused
    private val _unmetered = MutableStateFlow(isUnmetered())
    /** The network costs nothing by the byte (Wi-Fi, usually): a big library is only read for the first time on one. */
    val unmetered: StateFlow<Boolean> = _unmetered
    private var retry: Job? = null
    private var check: Job? = null
    /** The first of two failed checks: when, and of which login. Kept while other checks come in between. */
    private var failedAt: Pair<Long, SubsonicClient>? = null
    /** What reachability depends on, as last seen (see [NetKey]). */
    private var lastKey: NetKey? = null

    init {
        runCatching {
            cm?.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) { lastKey = null; recheck() }
                override fun onLost(network: Network) { lastKey = null; _unmetered.value = false; recheck() }
                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                    _unmetered.value = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
                    // Signal strength and bandwidth estimates change every few seconds (on the
                    // emulator: 20 pings a minute with the app idle). Only a change that can
                    // matter for reaching the server asks again.
                    val key = NetKey.of(network.toString(), caps)
                    if (shouldRecheck(lastKey, key)) {
                        lastKey = key
                        recheck()
                    }
                }
            })
        }
        recheck()
    }

    /** The parts of a network that decide whether the server can be reached. */
    data class NetKey(val network: String, val internet: Boolean, val validated: Boolean, val transports: Set<Int>) {
        companion object {
            private val TRANSPORTS = listOf(
                NetworkCapabilities.TRANSPORT_WIFI, NetworkCapabilities.TRANSPORT_CELLULAR,
                NetworkCapabilities.TRANSPORT_ETHERNET, NetworkCapabilities.TRANSPORT_VPN,
            )

            fun of(network: String, caps: NetworkCapabilities) = NetKey(
                network,
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
                caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED),
                TRANSPORTS.filter(caps::hasTransport).toSet(),
            )
        }
    }

    private fun isUnmetered(): Boolean =
        cm?.getNetworkCapabilities(cm.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) == true

    private fun hasNetwork(): Boolean {
        val caps = cm?.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    /** Pings the server now; called on network changes and after a failed request. */
    fun recheck() {
        check?.cancel()
        check = scope.launch {
            // No server yet (the saved login is still being read at start, or signed out): there
            // is nothing to reach, so "online" stays as it was. Reporting offline here made the
            // first real check look like coming back online, and every cold start downloaded
            // the whole library again for Statistics (ClearPlayApp's reconnect refresh).
            val c = client() ?: return@launch
            var answer: Answer
            while (true) {
                answer = if (hasNetwork()) ask(c) else Answer.None
                // Another server meanwhile: this answer says nothing about it.
                if (client() !== c) return@launch recheck()
                if (answer != Answer.None || !_online.value) break
                val now = android.os.SystemClock.elapsedRealtime()
                val first = failedAt?.takeIf { it.second === c }?.first ?: now.also { failedAt = it to c }
                if (now - first >= AGAIN_MS) break
                delay(AGAIN_MS - (now - first))
            }
            failedAt = null
            say(answer)
            retry?.cancel()
            if (answer != Answer.Ok) {
                retry = scope.launch {
                    while (isActive && !_online.value) {
                        delay(20_000)
                        // The current server each time (the account may have changed).
                        val now = client() ?: break
                        val again = if (hasNetwork()) ask(now) else Answer.None
                        if (client() === now) say(again)
                    }
                }
            }
        }
    }

    private fun say(answer: Answer) {
        _loginRefused.value = answer == Answer.Refused
        _online.value = answer == Answer.Ok
    }

    enum class Answer { Ok, Refused, None }

    /** A check that was called off says nothing: that is thrown on, not taken for "no answer". */
    suspend fun ask(c: SubsonicClient): Answer = withTimeoutOrNull(5_000) {
        com.tonihk00.clearplay.ui.attempt { c.ping() }.fold({ Answer.Ok }) {
            if (com.tonihk00.clearplay.ui.classifyPageError(it) == com.tonihk00.clearplay.ui.PageError.Auth) Answer.Refused else Answer.None
        }
    } ?: Answer.None

    companion object {
        /** Between the two failed checks that make the app offline. */
        const val AGAIN_MS = 2_000L

        /** A capabilities callback asks the server again only when something that matters changed. */
        fun shouldRecheck(previous: NetKey?, next: NetKey) = previous != next
    }
}
