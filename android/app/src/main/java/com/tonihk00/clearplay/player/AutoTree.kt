package com.tonihk00.clearplay.player

import com.tonihk00.clearplay.data.api.Album
import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.Playlist
import com.tonihk00.clearplay.data.api.SearchResult
import com.tonihk00.clearplay.data.api.Song
import java.text.Normalizer
import java.util.Locale

/** One row of Android Auto's browse tree, before it becomes a MediaItem (PlaybackService's AutoBrowser). */
data class AutoNode(
    val id: AutoId,
    val title: String,
    val subtitle: String? = null,
    val kind: Kind,
    /** Cover as the app names it (server id, srv:…, local:…); becomes a CoverProvider URI. */
    val coverArt: String? = null,
    val icon: Icon? = null,
    /** Group header (Android Auto's CONTENT_STYLE_GROUP_TITLE); rows of a group are contiguous. */
    val group: String? = null,
    /** Shown as a list row even where its siblings are a grid (letter folders in Albums A–Z). */
    val listRow: Boolean = false,
) {
    enum class Kind(val browsable: Boolean, val playable: Boolean, val childStyle: Style?) {
        Tab(true, false, Style.List),
        /** A browsable row whose children are a list (artists, playlists, songs). */
        ListFolder(true, false, Style.List),
        /** A browsable row whose children are albums (shown as a grid). */
        AlbumFolder(true, false, Style.Grid),
        Album(true, false, Style.List),
        /** An artist's albums are a list: a grid hint on every artist row cost room in Artists A–Z. */
        Artist(true, false, Style.List),
        Playlist(true, false, Style.List),
        Song(false, true, null),
        /** Playable row that isn't a song: Resume, Shuffle library, Shuffle (album), Start radio. */
        Action(false, true, null),
        /** A message row (Can't reach the server…). */
        Message(false, false, null),
    }

    enum class Style { List, Grid }

    /** Monochrome 24 dp icons (res/drawable) for rows without a cover. */
    enum class Icon { Home, Library, Playlists, Downloads, Shuffle, Resume, Albums, Artists, Favourites, Recent, Alert, Search, Song, Radio }

    val browsable get() = kind.browsable
    val playable get() = kind.playable
}

/**
 * Android Auto's browse tree, as rules on plain data (no Android, no network): the tabs, the rows
 * of each tab for a server that answers / doesn't / no server, caps, A–Z order and groups.
 */
object AutoTree {
    const val RECENT_ALBUMS = 100
    const val PLAYLISTS = 200
    const val PLAYLIST_SONGS_SHOWN = 500
    const val SEARCH_SONGS = 20
    const val SEARCH_ALBUMS = 10
    const val SEARCH_ARTISTS = 10
    const val MAX_TABS = 4


    const val GROUP_PHONE = "On this phone"
    const val GROUP_SONGS = "Songs"
    const val GROUP_ALBUMS = "Albums"
    const val GROUP_ARTISTS = "Artists"

    /** Where the library is: a server that answers, one that doesn't, or music on this phone only. */
    enum class Mode { Online, Offline, Local }

    /** The tabs (browsable only), at most [limit] (the car's ROOT_CHILDREN_LIMIT, default 4). */
    fun tabs(limit: Int = MAX_TABS): List<AutoNode> = listOf(
        AutoNode(AutoId.Tab(AutoId.TabKind.Home), "Home", kind = AutoNode.Kind.Tab, icon = AutoNode.Icon.Home),
        AutoNode(AutoId.Tab(AutoId.TabKind.Library), "Library", kind = AutoNode.Kind.Tab, icon = AutoNode.Icon.Library),
        AutoNode(AutoId.Tab(AutoId.TabKind.Playlists), "Playlists", kind = AutoNode.Kind.Tab, icon = AutoNode.Icon.Playlists),
        AutoNode(AutoId.Tab(AutoId.TabKind.Downloads), "Downloads", kind = AutoNode.Kind.Tab, icon = AutoNode.Icon.Downloads),
    ).take(limit.coerceIn(1, MAX_TABS))

    fun unreachable(server: String) = AutoNode(
        AutoId.Message, "Can't reach $server.", "Downloads still work.", AutoNode.Kind.Message, icon = AutoNode.Icon.Alert,
    )

    fun resumeRow(song: Song) = AutoNode(
        AutoId.Resume, "Resume · ${song.title.ifBlank { "your queue" }}", song.artist, AutoNode.Kind.Action, coverArt = song.coverArt, icon = AutoNode.Icon.Resume,
    )

    /**
     * Home: Resume (only with a saved queue for this account), Shuffle library, and for a server
     * that answers Recently added / Recently played / Most played. Not answering: the message
     * first, then what works without it. Phone music only: no play history, so no history rows.
     */
    fun home(mode: Mode, server: String, resume: Song?, hasSongs: Boolean): List<AutoNode> = buildList {
        if (mode == Mode.Offline) add(unreachable(server))
        resume?.let { add(resumeRow(it)) }
        if (mode == Mode.Online || hasSongs) add(AutoNode(AutoId.Shuffle, "Shuffle library", kind = AutoNode.Kind.Action, icon = AutoNode.Icon.Shuffle))
        if (mode == Mode.Online) {
            add(AutoNode(AutoId.AlbumList("newest"), "Recently added", kind = AutoNode.Kind.AlbumFolder, icon = AutoNode.Icon.Albums))
            add(AutoNode(AutoId.AlbumList("recent"), "Recently played", kind = AutoNode.Kind.AlbumFolder, icon = AutoNode.Icon.Recent))
            add(AutoNode(AutoId.AlbumList("frequent"), "Most played", kind = AutoNode.Kind.AlbumFolder, icon = AutoNode.Icon.Favourites))
        }
    }

    /** Library: Albums A–Z, Artists A–Z, Favourite songs; [empty] rows are left out (phone music only). */
    fun library(mode: Mode, server: String, empty: Set<AutoId> = emptySet()): List<AutoNode> {
        if (mode == Mode.Offline) return listOf(unreachable(server))
        return listOf(
            AutoNode(AutoId.LibAlbums, "Albums A–Z", kind = AutoNode.Kind.AlbumFolder, icon = AutoNode.Icon.Albums),
            AutoNode(AutoId.LibArtists, "Artists A–Z", kind = AutoNode.Kind.ListFolder, icon = AutoNode.Icon.Artists),
            AutoNode(AutoId.Favourites, "Favourite songs", kind = AutoNode.Kind.ListFolder, icon = AutoNode.Icon.Favourites),
        ).filter { it.id !in empty }
    }

    fun playlists(mode: Mode, server: String, playlists: List<Playlist>): List<AutoNode> {
        if (mode == Mode.Offline) return listOf(unreachable(server))
        return playlists.take(PLAYLISTS).map {
            AutoNode(AutoId.Playlist(it.id), it.name, songsText(it.songCount), AutoNode.Kind.Playlist, coverArt = it.coverArt)
        }
    }

    fun albumRow(a: Album, downloaded: Boolean = false, group: String? = null) = AutoNode(
        if (downloaded) AutoId.DownloadedAlbum(a.id) else AutoId.Album(a.id), a.name, a.artist, AutoNode.Kind.Album, coverArt = a.coverArt, group = group,
    )

    fun artistRow(a: Artist) = AutoNode(AutoId.Artist(a.id), a.name, albumsText(a.albumCount), AutoNode.Kind.Artist, coverArt = a.coverArt)

    /** A list of albums as the home rows give it (newest / recent / frequent), at most [RECENT_ALBUMS]. */
    fun albumList(albums: List<Album>): List<AutoNode> = albums.take(RECENT_ALBUMS).map { albumRow(it) }

    /** Every album, A–Z (case and accents ignored), for Auto's A·Z button. */
    fun albumsAZ(albums: List<Album>): List<AutoNode> = sortedByName(albums) { it.name }.map { albumRow(it) }

    fun artistsAZ(artists: List<Artist>): List<AutoNode> = sortedByName(artists) { it.name }.map(::artistRow)

    /**
     * Letter folders of [list] (Albums / Artists A–Z too big for one list, see [AutoLetters]):
     * the letters, or with [parent] the ranges a too-big letter was split into. A folder that
     * holds albums shows them as a grid; the folder rows themselves are list rows.
     */
    fun letterRows(list: AutoId.LetterList, folders: List<AutoLetters.Folder>, parent: AutoLetters.Folder? = null): List<AutoNode> =
        (parent?.sub ?: folders).map { f ->
            val albums = list == AutoId.LetterList.Albums
            AutoNode(
                AutoId.Letter(list, f.top, f.from, f.to, f.part), f.title,
                if (albums) albumsText(f.count) else artistsText(f.count),
                if (albums && f.sub.isEmpty()) AutoNode.Kind.AlbumFolder else AutoNode.Kind.ListFolder,
                icon = if (albums) AutoNode.Icon.Albums else AutoNode.Icon.Artists,
                listRow = true,
            )
        }

    const val START_RADIO = "Start radio"

    /**
     * Start radio is offered for a server's album or artist while the server answers: not offline,
     * not in Downloads, not for phone music, not with music on this phone only (Radio.available).
     */
    fun radioOffered(mode: Mode, id: String): Boolean =
        Radio.available(online = mode == Mode.Online, remote = PHONE_PREFIXES.none { id.startsWith(it) })

    /** Phone music's song / album / artist ids (PhoneMusic). */
    private val PHONE_PREFIXES = listOf(Song.LOCAL_PREFIX, "local-album:", "local-artist:")

    /** An artist's albums; with [radio] a "Start radio" row first. */
    fun artistAlbums(artist: Artist, radio: Boolean = false): List<AutoNode> = buildList {
        if (radio) add(AutoNode(AutoId.RadioArtist(artist.id), START_RADIO, artist.name, AutoNode.Kind.Action, icon = AutoNode.Icon.Radio))
        artist.album.forEach { add(albumRow(it)) }
    }

    /** An album's songs in order, under a Shuffle row (and with [radio], "Start radio" under it). */
    fun albumSongs(album: Album, downloaded: Boolean = false, radio: Boolean = false): List<AutoNode> = buildList {
        if (album.song.isEmpty()) return@buildList
        add(AutoNode(AutoId.ShuffleAlbum(album.id), "Shuffle", album.name, AutoNode.Kind.Action, icon = AutoNode.Icon.Shuffle))
        if (radio && !downloaded) add(AutoNode(AutoId.RadioAlbum(album.id), START_RADIO, album.name, AutoNode.Kind.Action, icon = AutoNode.Icon.Radio))
        val parent = if (downloaded) AutoId.PARENT_DOWNLOAD else AutoId.PARENT_ALBUM
        album.song.forEach { add(songRow(it, parent, album.id)) }
    }

    /** The first [PLAYLIST_SONGS_SHOWN] songs; a tap plays the whole playlist from there. */
    fun playlistSongs(p: Playlist): List<AutoNode> = p.entry.take(PLAYLIST_SONGS_SHOWN).map { songRow(it, AutoId.PARENT_PLAYLIST, p.id) }

    fun favourites(songs: List<Song>): List<AutoNode> = songs.map { songRow(it, AutoId.PARENT_FAV, "") }

    fun songRow(s: Song, parent: String, parentId: String, group: String? = null) =
        AutoNode(AutoId.Song(parent, parentId, s.id), s.title, s.artist, AutoNode.Kind.Song, coverArt = s.coverArt, group = group)

    /** Downloads: downloaded albums, then (Settings → phone music on) a group "On this phone". */
    fun downloads(downloaded: List<Album>, phone: List<Album>): List<AutoNode> =
        sortedByName(downloaded) { it.name }.map { albumRow(it, downloaded = true) } +
            sortedByName(phone) { it.name }.map { albumRow(it, downloaded = true, group = GROUP_PHONE) }

    /** Search: Songs (each plays its album from there), Albums, Artists; each group contiguous. */
    fun search(r: SearchResult): List<AutoNode> =
        r.songs.take(SEARCH_SONGS).map { songRow(it, AutoId.PARENT_SEARCH, it.albumId.orEmpty(), GROUP_SONGS) } +
            r.albums.take(SEARCH_ALBUMS).map { albumRow(it, group = GROUP_ALBUMS) } +
            r.artists.take(SEARCH_ARTISTS).map { artistRow(it).copy(group = GROUP_ARTISTS) }

    /** Recent root: the saved queue's current song only (playing it resumes the queue). */
    fun recent(saved: Song?): List<AutoNode> =
        listOfNotNull(saved?.let { AutoNode(AutoId.Resume, it.title.ifBlank { "Resume" }, it.artist, AutoNode.Kind.Action, coverArt = it.coverArt, icon = AutoNode.Icon.Resume) })

    private val MARKS = Regex("\\p{Mn}+")

    /** Case- and accent-insensitive key: "Émile" and "emile" sort together, "a" before "B". */
    fun sortKey(name: String): String = MARKS.replace(Normalizer.normalize(name.trim(), Normalizer.Form.NFD), "").lowercase(Locale.ROOT)

    fun <T> sortedByName(items: List<T>, name: (T) -> String): List<T> =
        items.map { sortKey(name(it)) to it }.sortedWith(compareBy({ it.first }, { name(it.second) })).map { it.second }

    private fun songsText(n: Int) = if (n == 1) "1 song" else "$n songs"
    private fun albumsText(n: Int) = if (n == 1) "1 album" else "$n albums"
    private fun artistsText(n: Int) = if (n == 1) "1 artist" else "$n artists"
}
