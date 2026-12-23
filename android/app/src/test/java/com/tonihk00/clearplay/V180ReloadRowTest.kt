package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.library.LibrarySync.Progress
import com.tonihk00.clearplay.ui.settings.libraryLine
import org.junit.Assert.assertEquals
import org.junit.Test

/** 1.8.0 C7: the line under Settings → Reload library. */
class V180ReloadRowTest {
    @Test fun whatSettingsSaysAboutTheLibrary() {
        assertEquals("1 211 songs listed on this phone", libraryLine(Progress.Idle, 1211, true))
        assertEquals("Reading… 12 500 of 50 538 songs", libraryLine(Progress.Reading(12_500, 50_538), 1211, true))
        assertEquals("Needs your server", libraryLine(Progress.Idle, null, false))
        assertEquals("Waiting for Wi-Fi. Tap to load it now", libraryLine(Progress.WaitsForWifi, null, true))
    }
}
