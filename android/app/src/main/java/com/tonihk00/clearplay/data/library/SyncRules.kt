package com.tonihk00.clearplay.data.library

/**
 * When the library is read from the server, how much of it, and when a read may replace the stored
 * library. Pure decisions, shared with the desktop: both run src/test/resources/library-sync-cases.json.
 * Change that file first, in both apps, when a rule changes.
 */
object SyncRules {
    /** Bigger than this: the first read waits for an unmetered network, an unchanged count is read again once a day. */
    const val BIG = 5_000
    const val OPENED_AGAIN_MS = 5 * 60_000L
    const val DAY_MS = 24 * 3600_000L

    enum class Event { signIn, appOpened, serverBack, scanFinished, carConnected, reload }
    enum class Start { check, checkAfter, skip }

    /** May a check start now? [Start.checkAfter]: once the running job is done. */
    fun start(event: Event, msSinceLastCheck: Long?, serverAnswers: Boolean, running: Boolean): Start = when {
        !serverAnswers -> Start.skip
        running -> if (event == Event.scanFinished || event == Event.reload) Start.checkAfter else Start.skip
        event == Event.appOpened && msSinceLastCheck != null && msSinceLastCheck in 0 until OPENED_AGAIN_MS -> Start.skip
        else -> Start.check
    }

    /** What the last accepted full read was made of. */
    data class Stored(val serverVersion: String?, val lastScan: String?, val songs: Int, val msSinceFullRead: Long)

    /** What the server says now (getScanStatus). */
    data class Server(val serverVersion: String?, val lastScan: String?, val songs: Int, val scanning: Boolean)

    enum class Plan { wait, waitForUnmetered, light, full }

    fun plan(stored: Stored?, server: Server, unmetered: Boolean, reload: Boolean): Plan {
        val big = server.songs > BIG
        fun readToday() = stored != null && stored.msSinceFullRead in 0 until DAY_MS
        return when {
            server.scanning -> Plan.wait
            reload -> Plan.full
            stored == null -> if (big && !unmetered) Plan.waitForUnmetered else Plan.full
            server.serverVersion != null && stored.serverVersion != null && server.serverVersion != stored.serverVersion -> Plan.full
            server.lastScan == null -> if (readToday()) Plan.light else Plan.full
            server.lastScan == stored.lastScan -> Plan.light
            big && server.songs == stored.songs && readToday() -> Plan.light
            else -> Plan.full
        }
    }

    /** An empty page proves nothing (search3 answers "ok" with nothing when the search failed); two in a row end the reading. */
    fun readOn(expected: Int, read: Int, emptyPagesInARow: Int): Boolean = read < expected && emptyPagesInARow < 2

    enum class Accept { accept, acceptAndLog, readSongsAgain, discard }

    fun accept(
        albumsRead: Int, albumsTotal: Int?, songsRead: Int, songsInAlbums: Int,
        attempt: Int, songsReadBefore: Int?, sameScan: Boolean, scanning: Boolean,
    ): Accept = when {
        !sameScan || scanning -> Accept.discard
        albumsTotal == null || albumsRead != albumsTotal -> Accept.discard
        songsRead == songsInAlbums -> Accept.accept
        attempt < 2 -> Accept.readSongsAgain
        songsRead > 0 && songsRead == songsReadBefore -> Accept.acceptAndLog
        else -> Accept.discard
    }

    data class ListState(val changed: String?, val songCount: Int)
    enum class ListPlan { keep, read, delete }

    /** One playlist of a light refresh; null: not stored / no longer on the server. [expired]: a smart playlist whose time is up. */
    fun playlist(stored: ListState?, server: ListState?, expired: Boolean = false): ListPlan = when {
        server == null -> ListPlan.delete
        stored == null || stored != server || expired -> ListPlan.read
        else -> ListPlan.keep
    }

    /** A like and a rating; null: not part of it. */
    data class Change(val liked: Boolean? = null, val rating: Int? = null) {
        val isEmpty get() = liked == null && rating == null

        /** The later change to the same song: the last one wins, a like and a rating don't replace each other. */
        fun then(later: Change) = Change(later.liked ?: liked, later.rating ?: rating)
    }

    /** What a song shows when the server says [server] and [waiting] is still on its way there. */
    fun shown(server: Change, waiting: Change?): Change = if (waiting == null) server else server.then(waiting)

    enum class Answer { ok, refused, loginRefused, none }
    enum class Sent { done, sendNewer, undo, keep }

    fun sent(answer: Answer, changedMeanwhile: Boolean): Sent = when (answer) {
        Answer.none, Answer.loginRefused -> Sent.keep
        Answer.ok -> if (changedMeanwhile) Sent.sendNewer else Sent.done
        Answer.refused -> if (changedMeanwhile) Sent.sendNewer else Sent.undo
    }
}
