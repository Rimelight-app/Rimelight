package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicException
import com.tonihk00.clearplay.data.library.EditQueue
import com.tonihk00.clearplay.data.library.Liked
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.IOException

/** 1.8.0 C5: likes and ratings are shown at once, wait over a restart, and reach the server exactly once. */
class V180EditQueueTest {
    @get:Rule val tmp = TemporaryFolder()
    private val home = ServerConfig("http://192.168.1.5:4533", "toni", "t", "s")
    private val tail = ServerConfig("https://nd.tail.net", "toni", "t2", "s2")
    private val friend = ServerConfig("https://friend.net", "guest", "t3", "s3")
    private var clock = 1_000L
    private val sent = ArrayList<String>()
    private val server = object : EditQueue.Sender {
        override suspend fun like(id: String, on: Boolean) { fail?.let { throw it }; sent += "$id liked=$on"; during?.also { during = null }?.invoke() }
        override suspend fun rate(id: String, rating: Int) { fail?.let { throw it }; sent += "$id rating=$rating"; during?.also { during = null }?.invoke() }
    }
    private var fail: Exception? = null
    private var during: (() -> Unit)? = null
    private lateinit var q: EditQueue
    private val a = Song("a", "A")
    private val b = Song("b", "B", starred = "2026-01-01T00:00:00Z", userRating = 3)

    @Before fun start() { q = restarted(home) }

    private fun restarted(s: ServerConfig?) = EditQueue(tmp.root.resolve("edits.json")) { ++clock }.also { it.use(s) }

    @Test fun shownAtOnceEverywhere() {
        q.toggleLike(a)
        q.rate(b, 5)
        assertTrue(q.apply(a).isStarred)
        assertEquals(5, q.apply(b).userRating)
        assertEquals("the like it had stays", b.starred, q.apply(b).starred)
        assertEquals("not a word about others", Song("c"), q.apply(Song("c")))
        q.toggleLike(a)
        assertFalse(q.apply(a).isStarred)
        q.rate(b, 5) // the same rating again takes it away
        assertEquals(0, q.apply(b).userRating)
    }

    @Test fun likedOfflineRestartedSentExactlyOnce() = runBlocking {
        fail = IOException("no route")
        q.toggleLike(a)
        q.save()
        assertEquals(0, q.flush(home, server).size)
        q = restarted(home)
        assertTrue("shown after the restart", q.apply(a).isStarred)
        assertEquals(1, q.size)
        fail = null
        q.flush(home, server)
        q.flush(home, server)
        assertEquals(listOf("a liked=true"), sent)
        assertEquals(0, restarted(home).size)
        assertTrue("still shown on songs loaded earlier", q.apply(a).isStarred)
    }

    @Test fun likeAndUnlikeOfflineSendsTheLastOne() = runBlocking {
        fail = IOException()
        q.toggleLike(a); q.flush(home, server)
        q.toggleLike(a); q.flush(home, server)
        q.rate(a, 2); q.rate(a, 4)
        fail = null
        q.flush(home, server)
        assertEquals(listOf("a liked=false", "a rating=4"), sent)
        assertEquals(0, q.size)
    }

    @Test fun twoAddressesOfOneServerAreOneAccount() = runBlocking {
        q.toggleLike(a)
        q.save()
        q.use(tail)
        assertTrue(q.apply(a).isStarred)
        q.toggleLike(a) // taken back under the other address: the same waiting change
        assertEquals(1, q.size)
        q.flush(tail, server)
        assertEquals(listOf("a liked=false"), sent)
    }

    @Test fun anotherAccountSeesAndSendsNothing() = runBlocking {
        q.toggleLike(a)
        q.save()
        q.use(friend)
        assertFalse(q.apply(a).isStarred)
        q.flush(friend, server)
        assertEquals(emptyList<String>(), sent)
        q.use(home)
        assertTrue(q.apply(a).isStarred)
        q.use(null)
        assertFalse(q.apply(a).isStarred)
        assertNull("signed out: nothing to like for", q.toggleLike(a))
    }

    @Test fun refusedIsPutBackAndSaid() = runBlocking {
        fail = SubsonicException(70, "not found")
        q.toggleLike(b)
        q.rate(a, 4)
        assertEquals(
            listOf(EditQueue.Undone("b", true, "2026-01-01T00:00:00Z", 3), EditQueue.Undone("a", false, null, 0)),
            q.flush(home, server),
        )
        assertTrue(q.apply(b).isStarred)
        assertEquals(0, q.apply(a).userRating)
        assertEquals(0, restarted(home).size)
    }

    @Test fun whatWasRefusedGoesBackToWhatTheServerHasNotToAnEarlierWish() = runBlocking {
        q.rate(a, 2)
        q.flush(home, server)
        fail = IOException()
        q.rate(a, 4); q.flush(home, server)
        q.rate(a, 5)
        fail = SubsonicException(0, "disk full")
        assertEquals(2, q.flush(home, server).single().rating)
        assertEquals(2, q.apply(a).userRating)
    }

    @Test fun anExpiredLoginOrAStrangeAnswerKeepsItWaiting() = runBlocking {
        q.toggleLike(a)
        for (e in listOf(SubsonicException(40, "wrong"), SubsonicException(44, "key"), SubsonicException(-1, "Not a Subsonic server"), IOException())) {
            fail = e
            assertEquals(0, q.flush(home, server).size)
            assertEquals("$e", 1, q.size)
        }
        assertTrue(q.apply(a).isStarred)
    }

    @Test fun changedWhileItWasOnItsWay() = runBlocking {
        q.toggleLike(a)
        during = { q.toggleLike(a) }
        q.flush(home, server)
        assertEquals(listOf("a liked=true", "a liked=false"), sent)
        assertEquals(0, q.size)
        assertFalse(q.apply(a).isStarred)
    }

    @Test fun twoSendersAtOnceSendOnce() = runBlocking {
        q.toggleLike(a)
        val gate = CompletableDeferred<Unit>()
        val slow = object : EditQueue.Sender {
            override suspend fun like(id: String, on: Boolean) { sent += "$id liked=$on"; gate.await() }
            override suspend fun rate(id: String, rating: Int) = Unit
        }
        val one = async { q.flush(home, slow) }
        val two = async { q.flush(home, slow) }
        yield(); yield()
        gate.complete(Unit)
        one.await(); two.await()
        assertEquals(1, sent.size)
    }

    @Test fun aRefreshBringsWhatOtherDevicesDid() = runBlocking {
        q.toggleLike(a)
        q.flush(home, server)
        q.toggleLike(b) // waits
        q.refreshed(since = clock + 1) { ids -> assertEquals(listOf("a"), ids); listOf(Liked("a", null, 2)) }
        assertFalse(q.apply(a).isStarred)
        assertEquals(2, q.apply(a).userRating)
        assertFalse("still waits, so still as made here", q.apply(b).isStarred)
    }

    @Test fun aReadThatBeganBeforeALikeDoesntKnowIt() = runBlocking {
        q.toggleLike(a)
        val before = clock
        q.flush(home, server)
        assertEquals(listOf("a" to true), q.editedSince(before).map { it.id to it.liked })
        assertEquals(emptyList<String>(), q.editedSince(clock + 1).map { it.id })
        q.toggleLike(b)
        assertEquals("what waits is on top of every read", listOf("b"), q.editedSince(clock + 100).map { it.id })
    }

    @Test fun aBrokenFileIsAnEmptyQueue() {
        tmp.root.resolve("edits.json").writeText("{ not json")
        assertEquals(0, restarted(home).size)
    }
}
