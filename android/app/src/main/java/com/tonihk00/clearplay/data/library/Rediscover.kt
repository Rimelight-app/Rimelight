package com.tonihk00.clearplay.data.library

import java.security.MessageDigest
import java.time.ZonedDateTime
import java.time.temporal.ChronoUnit

/** An album that qualifies: its id, and whose it is. */
data class Unplayed(val id: String, val artistId: String?, val artist: String?)

/**
 * Albums that were played and then left alone (1.8.2): at least [PLAYS] listens, the last one [DAYS] days ago or more.
 * Which of them: the same all day for one account, others tomorrow, and as many different artists as there are.
 */
object Rediscover {
    const val MOST = 12
    const val PLAYS = 2
    const val DAYS = 60L
    /** Chosen from so many, those not played for longest first. */
    const val POOL = 500

    /** Played before this ([AlbumRow.playedAt]) is long enough ago at [now]. */
    fun before(now: ZonedDateTime): Long = now.minus(DAYS, ChronoUnit.DAYS).toInstant().let { it.epochSecond * 1_000_000_000L + it.nano }

    fun pick(pool: List<Unplayed>, day: Long, account: String): List<String> {
        val sha = MessageDigest.getInstance("SHA-256")
        // Each album has its own place for the day: when one leaves the pool, the others stay where they are.
        fun place(id: String) = java.nio.ByteBuffer.wrap(sha.digest("$day\n$account\n$id".toByteArray())).long
        val mixed = pool.map { it to place(it.id) }.sortedWith(compareBy({ it.second }, { it.first.id })).map { it.first }
        val artists = HashSet<String>()
        val (first, more) = mixed.partition { a -> artists.add(a.artistId ?: a.artist?.lowercase() ?: a.id) }
        return (first + more).take(MOST).map { it.id }
    }
}
