package com.tonihk00.clearplay.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import com.tonihk00.clearplay.data.api.MusicLibrary
import com.tonihk00.clearplay.data.api.SubsonicException
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.data.library.AppLibrary.From
import com.tonihk00.clearplay.ui.components.LocalClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.withContext

/** The stored tables each page shows: it is read again when one of them changes, and only then. */
object Shows {
    val album = arrayOf("album", "song", "kept")
    val artist = arrayOf("artist", "album", "song", "kept")
    val playlist = arrayOf("playlist", "playlist_song", "song")
    val genre = arrayOf("song", "genre", "kept")
    val decade = arrayOf("album", "kept")
    val favourites = arrayOf("song", "album", "artist")
    val albums = arrayOf("album")
    val artists = arrayOf("artist")
    val songs = arrayOf("song")
    val playlists = arrayOf("playlist")
    val genres = arrayOf("genre")
}

/**
 * What a page shows, read just before the page opens (AppActions): so it is complete in its first frame.
 * For the one page being opened.
 */
class Opened {
    /** [stamp]: the library as it was when [content] was read ([AppLibrary.stamp]). */
    class Page(val name: String, val stamp: List<Long>, val content: Any)

    private var page: Page? = null
    fun put(p: Page) { page = p }
    fun take(name: String): Page? = page?.takeIf { it.name == name }?.also { page = null }
}

val LocalOpened = staticCompositionLocalOf { Opened() }

/** Lets go of what was loaded under names that start with [prefix], all but [name]. */
internal fun ScreenCache.forgetLoads(prefix: String, name: String) {
    map.keys.removeAll { it.startsWith("load@$prefix") && !it.startsWith("load@$name@") }
}

/** What a page or a tab loaded, kept while it is in the back stack ([ScreenCache]). */
internal class Held<T : Any>(first: Load<T>, private var from: From? = null, private var stamp: List<Long>? = null) {
    val state = mutableStateOf(first)
    /** Counts the taps on Retry. */
    var tries by mutableIntStateOf(0)
    /** The changes made to playlists here that [state] knows ([AppLibrary.listChanges]). */
    private var listChanges = 0

    /**
     * Keeps [state] like [library]. From the store: again after every change to one of [tables], and only
     * then; from the server: once, and the playlists after each change made here. What is on screen stays until
     * something else was read, also when the next answer fails.
     */
    suspend fun follow(library: MusicLibrary?, tables: Array<out String>, lost: () -> Unit, read: suspend (MusicLibrary) -> T) {
        if (library == null) { state.value = Load.Failed("Not connected", PageError.NotFound); return }
        if (state.value is Load.Failed) state.value = Load.Loading
        if (library !is AppLibrary) { if (state.value !is Load.Done) load(library, null, lost, read); return }
        library.from.collectLatest { now ->
            if (now != From.Opening && now != From.Store && state.value is Load.Reading) state.value = Load.Loading
            when (now) {
                From.Opening -> Unit
                From.Store -> library.stamps(*tables).conflate().collect { s ->
                    if (from == now && stamp == s && state.value is Load.Done) return@collect
                    load(library, now, lost, read)
                    stamp = s
                }
                From.Server -> library.listChanges.collect { n ->
                    if (from != now || state.value !is Load.Done || (n != listChanges && "playlist" in tables)) load(library, now, lost, read)
                    listChanges = n
                }
                From.Phone -> library.onPhone.collect { load(library, now, lost, read) }
            }
        }
    }

    private suspend fun load(library: MusicLibrary, now: From?, lost: () -> Unit, read: suspend (MusicLibrary) -> T) {
        val shown = (state.value as? Load.Done)?.value
        attempt { read(library) }.fold({ fresh ->
            // Equal: the page isn't touched. Compared elsewhere, a list may be long.
            if (shown == null || withContext(Dispatchers.Default) { fresh != shown }) state.value = Load.Done(fresh)
            from = now
        }, { e ->
            if (library.hasServer && e !is SubsonicException) lost()
            if (shown == null) state.value = failedLoad(e, library) { tries++ }
        })
    }
}

/**
 * [name]'s content. From the library on the phone it is there at once and follows every change to one of
 * [tables]; from the server (before the first full read) it is asked for once. Leaving the page and coming
 * back shows what was there. [name] says what it is and of what ("album:1"): pages are opened with it.
 */
@Composable
fun <T : Any> rememberLoad(name: String, vararg tables: String, block: suspend MusicLibrary.() -> T): State<Load<T>> {
    val library = LocalLibrary.current ?: LocalClient.current
    val lost by rememberUpdatedState(LocalConnectionLost.current)
    val read by rememberUpdatedState(block)
    val cache = screenCache()
    val opened = LocalOpened.current
    val held = remember(library, name) {
        @Suppress("UNCHECKED_CAST")
        cache.map.getOrPut("load@$name@${System.identityHashCode(library)}") {
            val page = opened.take(name)
            when {
                page != null -> Held(Load.Done(page.content as T), From.Store, page.stamp)
                // From the phone in some milliseconds: nothing is shown until then, no placeholder either.
                library is AppLibrary && library.from.value.let { it == From.Opening || it == From.Store } -> Held<T>(Load.Reading)
                else -> Held<T>(Load.Loading)
            }
        } as Held<T>
    }
    LaunchedEffect(held, held.tries) { held.follow(library, tables, { lost() }) { read(it) } }
    return held.state
}
