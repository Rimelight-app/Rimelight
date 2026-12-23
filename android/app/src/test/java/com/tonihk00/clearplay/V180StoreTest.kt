package com.tonihk00.clearplay

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** [LibraryStoreChecks] on the JVM. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = android.app.Application::class)
class V180StoreTest : LibraryStoreChecks() {
    override val context: Context get() = ApplicationProvider.getApplicationContext()
}
