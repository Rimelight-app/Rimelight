package com.tonihk00.clearplay

import android.content.Context
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.runner.RunWith

/** [LibraryStoreChecks] on Android's own SQLite (3.18 on Android 8). For emulators only: nothing here is ever run on a phone. */
@RunWith(AndroidJUnit4::class)
class V180StoreDeviceTest : LibraryStoreChecks() {
    override val context: Context get() = InstrumentationRegistry.getInstrumentation().targetContext
}
