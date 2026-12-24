package com.tonihk00.clearplay.data.library

import android.content.Context
import android.database.SQLException
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteDatabaseCorruptException
import android.util.Log
import androidx.room3.Database
import androidx.room3.Room
import androidx.room3.RoomDatabase
import androidx.sqlite.driver.AndroidSQLiteDriver
import com.tonihk00.clearplay.data.api.ServerConfig
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File

/**
 * The library of one account on the phone. ONLY A COPY of what the server lists: nothing in here
 * exists nowhere else (waiting likes, listens, the queue and downloads have their own files). So there
 * are no migrations, ever: another [VERSION], or a damaged file, is deleted and read again ([LibraryStore]).
 */
@Database(
    entities = [
        SongRow::class, AlbumRow::class, ArtistRow::class, AlbumArtistRow::class, SongGenreRow::class, GenreRow::class,
        PlaylistRow::class, PlaylistSongRow::class, KeptRow::class, StateRow::class, SongFts::class, AlbumFts::class,
        SongNew::class, AlbumNew::class, AlbumArtistNew::class, SongGenreNew::class,
    ],
    version = LibraryDb.VERSION, exportSchema = false,
)
abstract class LibraryDb : RoomDatabase() {
    abstract fun dao(): LibraryDao

    companion object {
        /** Goes up with every change to a table, or to what is put into one (for example [SearchText]). */
        const val VERSION = 1
    }
}

/**
 * Opens [file] on first use, off the main thread, and starts over with an empty one when it can't be
 * used: another version, damage. Whoever reads gets [Replaced] then and asks somewhere else.
 */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class LibraryStore(
    private val context: Context, val file: File, private val io: CoroutineDispatcher = Dispatchers.IO,
    private val giveBack: () -> Unit = { SQLiteDatabase.releaseMemory() },
) {
    /** The stored library went away while it was being read. */
    class Replaced(cause: Throwable) : Exception("The stored library had to be replaced", cause)

    /** The account isn't in use any more. A page of it may still be on screen and ask for a moment. */
    class Closed(cause: Throwable? = null) : SQLException("The stored library is closed", cause)

    private val lock = Mutex()
    private var db: LibraryDb? = null
    @Volatile private var closed = false

    /** Goes up when the file was replaced: everything known about its content is gone. */
    val replaced = MutableStateFlow(0)

    private fun build() = Room.databaseBuilder(context, LibraryDb::class.java, file.path)
        .setDriver(AndroidSQLiteDriver())
        .setJournalMode(RoomDatabase.JournalMode.WRITE_AHEAD_LOGGING)
        .setQueryCoroutineContext(io)
        .build()

    private suspend fun open(): LibraryDb = lock.withLock {
        db?.let { return it }
        if (closed) throw Closed()
        withContext(io) {
            file.parentFile?.mkdirs()
            val first = build()
            val opened = try {
                first.dao().states()
                first
            } catch (e: CancellationException) {
                first.close()
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "the stored library can't be used and is read again: $e")
                first.close()
                remove(file)
                build().also { it.dao().states() }
            }
            // The last three accounts' files are kept ([keepLast]): this one was used now.
            file.setLastModified(System.currentTimeMillis())
            opened
        }.also { db = it }
    }

    suspend fun <T> use(block: suspend LibraryDao.() -> T): T {
        val d = open()
        used.trySend(Unit)
        return try {
            d.dao().block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (closed) throw Closed(e)
            if (!isDamage(e)) throw e
            withContext(NonCancellable) { replace(d, e) }
            throw Replaced(e)
        } finally {
            used.trySend(Unit)
        }
    }

    private val used = Channel<Unit>(Channel.CONFLATED)

    /**
     * SQLite keeps the pages it read, up to 2 MB for each connection: with a big library 6 MB more than the app
     * needs. They go back once nothing was read for [ms]; the next read takes them from the system's file cache.
     */
    @OptIn(kotlinx.coroutines.FlowPreview::class)
    suspend fun giveBackWhenIdle(ms: Long = 5_000) = used.receiveAsFlow().debounce(ms).collect { withContext(io) { giveBack() } }

    /** Every change to one of [tables], from now on; nothing more once this is closed or can't be used. */
    fun changes(vararg tables: String): Flow<Unit> = replaced.flatMapLatest {
        flow { emitAll(open().invalidationTracker.createFlow(*tables, emitInitialState = false)) }
    }.map { }.catch { if (it !is SQLException && !closed) throw it }

    private suspend fun replace(d: LibraryDb, why: Exception) = lock.withLock {
        if (db !== d) return@withLock // somebody else already did
        Log.w(TAG, "the stored library is damaged and is read again: $why")
        withContext(io) {
            d.close()
            remove(file)
        }
        db = null
        replaced.value++
    }

    /** Closes the file; it is not opened again by this object. */
    suspend fun close(delete: Boolean = false) = lock.withLock {
        closed = true
        withContext(io) {
            db?.close()
            db = null
            if (delete) remove(file)
        }
        Unit
    }

    companion object {
        private const val TAG = "RimelightLibrary"
        private const val SUFFIX = ".db"
        const val ACCOUNTS_KEPT = 3

        /** The database with everything SQLite and Room keep beside it. */
        private fun remove(file: File) {
            SQLiteDatabase.deleteDatabase(file)
            File(file.path + ".lck").delete()
        }

        private fun isDamage(e: Throwable): Boolean = generateSequence(e) { it.cause }.take(6).any {
            it is SQLiteDatabaseCorruptException || it.message?.contains("file is not a database") == true ||
                it.message?.contains("malformed") == true
        }

        /** One file per account: the server's address and the user. Left out of device transfers (data_extraction_rules.xml). */
        fun fileOf(context: Context, server: ServerConfig): File =
            folder(context).resolve(ServerConfig.md5("${server.baseUrl}|${server.user}") + SUFFIX)

        private fun folder(context: Context) = context.filesDir.resolve("library")

        fun files(context: Context): List<File> =
            folder(context).listFiles { f -> f.name.endsWith(SUFFIX) }.orEmpty().sortedByDescending { it.lastModified() }

        /** Switching servers keeps the libraries used last ([current] is one of them), so going back shows them at once. */
        fun keepLast(context: Context, current: File, keep: Int = ACCOUNTS_KEPT) {
            files(context).filter { it != current }.drop(keep - 1).forEach(::remove)
        }

        fun delete(context: Context, server: ServerConfig) { remove(fileOf(context, server)) }
    }
}
