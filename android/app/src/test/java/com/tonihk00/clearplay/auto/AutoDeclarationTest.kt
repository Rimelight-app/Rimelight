package com.tonihk00.clearplay.auto

import android.content.pm.PackageManager
import com.tonihk00.clearplay.R
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.xmlpull.v1.XmlPullParser

/** 1.6.2 section 1: the app tells Android Auto it is a media app. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AutoDeclarationTest {
    private val app = RuntimeEnvironment.getApplication()

    @Test fun manifestPointsAndroidAutoAtTheMediaDescription() {
        val meta = app.packageManager.getApplicationInfo(app.packageName, PackageManager.GET_META_DATA).metaData
        assertEquals(R.xml.automotive_app_desc, meta.getInt("com.google.android.gms.car.application"))
        assertEquals("the monochrome status-bar logo", R.drawable.ic_stat_clearplay, meta.getInt("androidx.car.app.TintableAttributionIcon"))
    }

    @Test fun androidAutoGetsRimelightsAccentFromAStyleOfItsOwn() {
        val meta = app.packageManager.getApplicationInfo(app.packageName, PackageManager.GET_META_DATA).metaData
        val style = meta.getInt("com.google.android.gms.car.application.theme")
        assertEquals(R.style.RimelightCarTheme, style)
        val car = app.resources.newTheme().apply { applyStyle(style, true) }
        val a = car.obtainStyledAttributes(intArrayOf(android.R.attr.colorAccent))
        assertEquals("Cp.Primary", 0xFFF5F5F5.toInt(), a.getColor(0, 0))
        a.recycle()
        // The phone app's theme is untouched: no accent of its own there.
        val phone = app.resources.newTheme().apply { applyStyle(R.style.Theme_ClearPlay, true) }
        val p = phone.obtainStyledAttributes(intArrayOf(android.R.attr.colorAccent))
        org.junit.Assert.assertNotEquals(0xFFF5F5F5.toInt(), p.getColor(0, 0))
        p.recycle()
    }

    @Test fun descriptionDeclaresMediaOnly() {
        val uses = ArrayList<String>()
        app.resources.getXml(R.xml.automotive_app_desc).use { p ->
            while (p.next() != XmlPullParser.END_DOCUMENT) {
                if (p.eventType == XmlPullParser.START_TAG && p.name == "uses") uses += p.getAttributeValue(null, "name")
            }
        }
        assertEquals(listOf("media"), uses)
    }

    @Test fun playbackServiceIsBothALibraryAndALegacyBrowserService() {
        val pm = app.packageManager
        for (action in listOf("androidx.media3.session.MediaLibraryService", "android.media.browse.MediaBrowserService")) {
            val found = pm.queryIntentServices(android.content.Intent(action).setPackage(app.packageName), 0)
            assertTrue(action, found.any { it.serviceInfo.name == "com.tonihk00.clearplay.player.PlaybackService" })
        }
    }
}
