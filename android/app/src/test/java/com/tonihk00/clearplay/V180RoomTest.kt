package com.tonihk00.clearplay

import androidx.test.core.app.ApplicationProvider
import com.tonihk00.clearplay.data.library.LibraryDb
import com.tonihk00.clearplay.data.library.LibraryStore
import com.tonihk00.clearplay.data.library.StateRow
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** 1.8.0 A2: Room 3 with Android's own SQLite works next to WorkManager's Room 2. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V180RoomTest {
    @Test fun aRowIsWrittenAndReadAgainAfterReopening() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val file = context.filesDir.resolve("library/room-test.db")
        LibraryStore(context, file).run {
            assertEquals(emptyList<StateRow>(), use { states() })
            use { put(listOf(StateRow("k", "1"))) }
            use { put(listOf(StateRow("k", "2"))) }
            close()
        }
        LibraryStore(context, file).run { assertEquals(listOf(StateRow("k", "2")), use { states() }); close() }
    }

    /** WorkManager (Glance's) keeps the Room it was built with. */
    @Test fun roomTwoStaysBesideRoomThree() {
        assertEquals("androidx.room.RoomDatabase", Class.forName("androidx.work.impl.WorkDatabase").superclass.name)
        assertEquals("androidx.room3.RoomDatabase", LibraryDb::class.java.superclass.name)
    }
}
