package com.tonihk00.clearplay.ui.search

import com.tonihk00.clearplay.ui.liquid.*
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.tonihk00.clearplay.R
import com.tonihk00.clearplay.data.api.SearchResult
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.library.AppLibrary
import com.tonihk00.clearplay.data.library.SearchText
import com.tonihk00.clearplay.ui.EmptyState
import com.tonihk00.clearplay.ui.LocalActions
import com.tonihk00.clearplay.ui.edited
import com.tonihk00.clearplay.ui.components.AlbumCard
import com.tonihk00.clearplay.ui.components.ArtistRow
import com.tonihk00.clearplay.ui.components.GlassField
import com.tonihk00.clearplay.ui.components.LocalClient
import com.tonihk00.clearplay.ui.components.SectionLabel
import com.tonihk00.clearplay.ui.components.SongRow
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val SLOW_MS = 500L

/** The answers to the last queries, for as long as the page is in the back stack. */
internal class Answers : LinkedHashMap<String, SearchResult>(32, .75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, SearchResult>) = size > KEPT

    companion object { const val KEPT = 24 }
}

/** The music on the phone with the words it is found by. They are made once, off the main thread: taking apart every name at every letter held up typing. */
internal class PhoneWords(val songs: List<Song>, private val words: List<String>) {
    /** Songs with [query]'s words in their title, artist or album, the first [MOST]. */
    fun find(query: String): List<Song> {
        val asked = SearchText.words(query).split(' ').filter { it.isNotEmpty() }
        if (asked.isEmpty()) return emptyList()
        val found = ArrayList<Song>()
        for (i in songs.indices) if (asked.all(words[i]::contains)) { found += songs[i]; if (found.size == MOST) break }
        return found
    }

    companion object {
        const val MOST = 60

        suspend fun of(songs: List<Song>) = withContext(Dispatchers.Default) {
            PhoneWords(songs, songs.map { s -> ensureActive(); SearchText.words(listOfNotNull(s.title, s.artist, s.album).joinToString(" ")) })
        }
    }
}

/** Searches as you type (60 songs, 18 albums, 12 artists), like the desktop search page. */
@Composable
fun SearchScreen(bottomPadding: Dp, playingId: String?, autoFocus: Boolean = true, initialQuery: String = "", pageHaze: dev.chrisbanes.haze.HazeState? = null) {
    val client = com.tonihk00.clearplay.ui.LocalLibrary.current ?: LocalClient.current
    var query by rememberSaveable { mutableStateOf(initialQuery) }
    val cache = com.tonihk00.clearplay.ui.screenCache()
    // The library on the phone answers each letter in some milliseconds; the server is asked once typing pauses.
    val from by remember(client) { (client as? AppLibrary)?.from ?: MutableStateFlow(null) }.collectAsState()
    fun key(q: String) = "search@${System.identityHashCode(client)}$from:$q"
    val answers = remember(cache) { cache.map.getOrPut("search") { Answers() } as Answers }
    var result by remember(client) { mutableStateOf(answers[key(query.trim())]) }
    var failed by remember(client) { mutableStateOf(false) }
    // The answer is taking long: the last query's results stop standing in for this one's.
    var slow by remember(client) { mutableStateOf(false) }
    // Retry after a failed search: the same query again (it only re-ran when the text changed).
    var attempt by remember { androidx.compose.runtime.mutableIntStateOf(0) }
    val focus = remember { FocusRequester() }

    if (from == AppLibrary.From.Store) LaunchedEffect(client) {
        val library = client as AppLibrary
        // The first search takes twice as long as the next ones (the index comes off the disk): done before anybody types.
        if (query.isBlank()) launch { com.tonihk00.clearplay.ui.attempt { library.search("a") } }
        // Asked at the letter itself, not in the frame after it.
        snapshotFlow { query.trim() }.collectLatest { q ->
            slow = false; failed = false
            if (q.isEmpty()) { result = null; return@collectLatest }
            library.stamps("song", "album", "artist").conflate().collect {
                com.tonihk00.clearplay.ui.attempt { library.search(q) }.onSuccess { if (it != result) result = it; answers[key(q)] = it }.onFailure { failed = result == null }
            }
        }
    } else if (from != AppLibrary.From.Opening) LaunchedEffect(query, client, attempt, from) {
        val q = query.trim()
        slow = false
        if (q.isEmpty() || client == null) { result = null; failed = false; return@LaunchedEffect }
        answers[key(q)]?.let { result = it; failed = false; return@LaunchedEffect }
        // An earlier query's failure says nothing about this one.
        failed = false
        delay(220)
        val late = launch { delay(SLOW_MS); result = null; slow = true }
        try {
            // More artists than are shown, ranked here (the server sorts them by name only).
            val found = com.tonihk00.clearplay.data.api.SearchRanking.ranked(q, client.search(q, artists = 40), 12)
            result = found
            failed = false
            answers[key(q)] = found
            slow = false
        } catch (e: kotlinx.coroutines.CancellationException) {
            // Typing on cancels the search before: that isn't a failure (it used to leave
            // "Search failed" on screen, even over results already found for this query).
            throw e
        } catch (e: Exception) {
            result = null
            failed = true
            slow = false
        } finally {
            late.cancel()
        }
    }
    LaunchedEffect(Unit) { if (autoFocus && query.isEmpty()) runCatching { focus.requestFocus() } }

    Column(Modifier.fillMaxSize()) {
        Text("Search", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.statusBarsPadding().padding(start = 20.dp, top = 12.dp, bottom = 12.dp))
        PinnedControl(pageHaze = pageHaze, header = {
            GlassField(
                query, { query = it }, "Songs, albums, artists",
                Modifier.fillMaxWidth().padding(horizontal = 16.dp).focusRequester(focus),
                pinned = LocalLiquidMode.current != LiquidMode.Off,
                leadingIcon = R.drawable.ic_search,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            )
        }) { inset ->
            com.tonihk00.clearplay.ui.components.DelayedContent(result == null && !failed && query.isNotBlank(), query.isBlank(), Modifier.fillMaxSize()) {
                if (slow && query.isNotBlank()) com.tonihk00.clearplay.ui.LoadBox<Unit>(com.tonihk00.clearplay.ui.Load.Loading, Modifier.padding(top = inset)) {}
                else SearchResults(result, query, failed, bottomPadding, playingId, topInset = inset,
                    onRetry = { failed = false; attempt++ })
            }
        }
    }
}

@Composable
fun SearchResults(result: SearchResult?, query: String, failed: Boolean, bottomPadding: Dp, playingId: String?, topInset: Dp = 0.dp, onRetry: (() -> Unit)? = null) {
    val actions = LocalActions.current
    // Offline the phone's own music is found too, as its own group.
    val phone = com.tonihk00.clearplay.ui.LocalPhoneMusic.current
    val offline = !com.tonihk00.clearplay.ui.LocalOnline.current
    val cache = com.tonihk00.clearplay.ui.screenCache()
    var words by remember { mutableStateOf(cache.map["phone-words"] as PhoneWords?) }
    LaunchedEffect(phone, offline) {
        if (offline && phone.isNotEmpty() && words?.songs !== phone) words = PhoneWords.of(phone).also { cache.map["phone-words"] = it }
    }
    val here = remember(phone.isEmpty(), words, query, offline) { if (offline && phone.isNotEmpty()) words?.find(query).orEmpty() else emptyList() }
    when {
        query.isBlank() -> return EmptyState(R.drawable.ic_search, "Find something to play", "Search your whole library as you type.")
        failed -> return EmptyState(R.drawable.ic_circle_alert, "Search failed", "Check the connection to your server.", action = onRetry?.let { "Retry" to it })
        result == null -> return
        result.songs.isEmpty() && result.albums.isEmpty() && result.artists.isEmpty() && here.isEmpty() ->
            // (Not before the phone's music was looked through, a moment after the page opened.)
            return if (offline && phone.isNotEmpty() && words == null) Unit else EmptyState(R.drawable.ic_search, "Nothing found", "No songs, albums or artists match “${query.trim()}”.")
    }
    val r = result!!
    val list = rememberLazyListState()
    // Another search is seen from its best result on; the same one (a listen came in, this page is back) stays where it is.
    val of = rememberSaveable { arrayOf(query.trim()) }
    SideEffect {
        if (of[0] == query.trim()) return@SideEffect
        of[0] = query.trim()
        if (list.canScrollBackward) list.requestScrollToItem(0)
    }
    // The list ends at the keyboard: with a letter typed every row is new, and those behind it nobody sees.
    LazyColumn(Modifier.fillMaxSize().imePadding(), list, contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = topInset + 12.dp, bottom = bottomPadding + 16.dp)) {
        if (r.artists.isNotEmpty()) {
            item { SectionLabel("Artists", Modifier.padding(start = 8.dp, bottom = 6.dp)) }
            items(r.artists.take(4), key = { "ar" + it.id }) { ArtistRow(it, { actions.openArtist(it.id) }) }
        }
        if (r.albums.isNotEmpty()) {
            item { SectionLabel("Albums", Modifier.padding(start = 8.dp, top = 16.dp, bottom = 8.dp)) }
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(r.albums, key = { "al" + it.id }) { AlbumCard(it, { actions.openAlbum(it.id) }, Modifier.size(width = 140.dp, height = 190.dp)) }
                }
            }
        }
        if (r.songs.isNotEmpty()) {
            item { SectionLabel("Songs", Modifier.padding(start = 8.dp, top = 16.dp, bottom = 6.dp)) }
            itemsIndexed(r.songs, key = { _, s -> "so" + s.id }) { i, raw ->
                val song = raw.edited()
                SongRow(song, { actions.play(r.songs, i) }, { actions.songMenu(song) }, playing = raw.id == playingId)
            }
        }
        if (here.isNotEmpty()) {
            item { SectionLabel("On this phone", Modifier.padding(start = 8.dp, top = 16.dp, bottom = 6.dp)) }
            itemsIndexed(here, key = { _, s -> "ph" + s.id }) { i, song ->
                SongRow(song, { actions.play(here, i) }, { actions.songMenu(song) }, playing = song.id == playingId)
            }
        }
    }
}
