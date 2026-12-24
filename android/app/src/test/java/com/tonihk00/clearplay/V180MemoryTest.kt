package com.tonihk00.clearplay

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.tonihk00.clearplay.data.library.LibraryStore
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.0 (E4): a big library must not stay in memory after it was read. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180MemoryTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    @Test fun whatSqliteKeptGoesBackOnceAfterTheLastRead() = runBlocking(Dispatchers.Default) {
        val given = AtomicInteger()
        val store = LibraryStore(context, context.filesDir.resolve("library/memory.db"), giveBack = { given.incrementAndGet() })
        val job = launch { store.giveBackWhenIdle(400) }
        repeat(6) { store.use { states() }; delay(100) }
        assertEquals("not between reads", 0, given.get())
        withTimeout(10_000) { while (given.get() == 0) delay(20) }
        delay(700)
        assertEquals("once", 1, given.get())
        store.use { states() }
        withTimeout(10_000) { while (given.get() == 1) delay(20) }
        job.cancelAndJoin()
        store.close(delete = true)
    }
}
