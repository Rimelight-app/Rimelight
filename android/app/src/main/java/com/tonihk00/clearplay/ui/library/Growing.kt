package com.tonihk00.clearplay.ui.library

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.SubsonicException
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.ui.LocalConnectionLost
import com.tonihk00.clearplay.ui.attempt
import com.tonihk00.clearplay.ui.screenCache
import kotlinx.coroutines.flow.first

/**
 * A long list while the library isn't on the phone yet (before the first full read): it grows page by
 * page as its end comes on screen. Kept while its page is in the back stack, so going back shows it at once.
 */
class Growing<T>(private val page: Int) {
    val items = mutableStateListOf<T>()
    var end by mutableStateOf(false)
        private set
    /** Why the last request failed; null while asking and once it worked. The rows already there stay. */
    var error by mutableStateOf<Throwable?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    /** Counts the taps on Retry: a new one ends the wait after a failure. */
    private var tries by mutableIntStateOf(0)

    fun retry() { tries++ }

    /**
     * Asks for the next page ([load]) whenever the end is near, one request at a time. Turning round near
     * the end leaves the request running: its page is needed on the way back, and a cancelled one once
     * passed for the end of the library. After a failure it is asked again once the list has left its end
     * and come back, or on Retry: an empty list can't leave its end.
     */
    suspend fun grow(nearEnd: () -> Boolean, failed: (Throwable) -> Unit, load: suspend (size: Int, offset: Int) -> List<T>) {
        val wanted = { !end && (items.isEmpty() || nearEnd()) }
        // Here again, or the server is back: a first page that failed before is asked for anew.
        error = null
        while (true) {
            snapshotFlow(wanted).first { it }
            val before = tries
            error = null
            loading = true
            val answer = try { attempt { load(page, items.size) } } finally { loading = false }
            answer.fold({ if (it.size < page) end = true; items += it }) { e ->
                error = e
                failed(e)
                snapshotFlow { !wanted() || tries != before }.first { it }
            }
        }
    }
}

/**
 * [name]'s list from [library] in pages of [page], while [on] (else the stored library shows). [near]: the
 * end is close, for a list of so many. [lostToo]: also an answer that says no makes the app look whether
 * the server is there.
 */
@Composable
fun <T> rememberGrowing(name: String, page: Int, library: MusicLibrary?, on: Boolean, near: (Int) -> Boolean, lostToo: Boolean = false, load: suspend MusicLibrary.(size: Int, offset: Int) -> List<T>): Growing<T> {
    val cache = screenCache()
    val lost by rememberUpdatedState(LocalConnectionLost.current)
    val ask by rememberUpdatedState(load)
    val isNear by rememberUpdatedState(near)
    val from = (library as? AppLibrary)?.from?.collectAsState()?.value
    // Offline it is what is on the phone, and another list when that changes (at start it is read a moment later).
    val phone = (library as? AppLibrary)?.onPhone?.collectAsState()?.value
    // Once the library is stored, what had grown stays on screen until the stored list is read.
    val asked = remember(library) { arrayOf<Any?>(from) }
    if (from == AppLibrary.From.Server) asked[0] = from else if (from == AppLibrary.From.Phone) asked[0] = phone
    @Suppress("UNCHECKED_CAST")
    val list = remember(library, asked[0], name) { cache.map.getOrPut("$name@${System.identityHashCode(library)}@${System.identityHashCode(asked[0])}") { Growing<T>(page) } as Growing<T> }
    LaunchedEffect(list, on) {
        if (on && library != null) list.grow({ isNear(list.items.size) }, { if (library.hasServer && (lostToo || it !is SubsonicException)) lost() }) { size, offset -> library.ask(size, offset) }
    }
    return list
}
