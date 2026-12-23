package com.tonihk00.clearplay.data.library

import android.content.Context
import androidx.room3.Dao
import androidx.room3.Database
import androidx.room3.Entity
import androidx.room3.PrimaryKey
import androidx.room3.Query
import androidx.room3.Room
import androidx.room3.RoomDatabase
import androidx.room3.Upsert
import androidx.sqlite.driver.AndroidSQLiteDriver
import kotlinx.coroutines.Dispatchers

@Entity(tableName = "state")
data class StateRow(@PrimaryKey val key: String, val value: String)

@Dao
interface LibraryDao {
    @Query("SELECT value FROM state WHERE `key` = :key") suspend fun state(key: String): String?
    @Upsert suspend fun put(row: StateRow)
}

@Database(entities = [StateRow::class], version = 1, exportSchema = false)
abstract class LibraryDb : RoomDatabase() {
    abstract fun dao(): LibraryDao

    companion object {
        fun open(context: Context, name: String): LibraryDb =
            Room.databaseBuilder(context, LibraryDb::class.java, name)
                .setDriver(AndroidSQLiteDriver())
                .setQueryCoroutineContext(Dispatchers.IO)
                .build()
    }
}
