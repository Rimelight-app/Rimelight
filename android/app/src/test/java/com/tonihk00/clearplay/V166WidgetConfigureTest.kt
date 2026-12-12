package com.tonihk00.clearplay

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ActivityScenario
import com.tonihk00.clearplay.widget.WidgetBackground
import com.tonihk00.clearplay.widget.WidgetConfigureActivity
import com.tonihk00.clearplay.widget.WidgetOptions
import com.tonihk00.clearplay.widget.WidgetRepo
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * 1.6.6 §9: the placing screen. The launcher opens it with the new widget's id when a widget is placed
 * (android:configure, optional on Android 12+) and from "Widget settings" (reconfigurable). The widget is always
 * kept (RESULT_OK from the start); Back = done with the defaults; changes apply at once to that widget only.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class V166WidgetConfigureTest {
    @get:Rule val rule = createEmptyComposeRule()
    private val app get() = RuntimeEnvironment.getApplication() as ClearPlayApp

    @Before fun setUp() {
        WidgetRepo.resetForTests()
        app.widgetOptions.remove(app.widgetOptions.all.value.keys.toList())
    }

    @After fun tearDown() {
        app.widgetOptions.remove(app.widgetOptions.all.value.keys.toList())
        WidgetRepo.resetForTests()
    }

    private fun intent(id: Int?) = Intent(AppWidgetManager.ACTION_APPWIDGET_CONFIGURE)
        .setComponent(ComponentName(app, WidgetConfigureActivity::class.java))
        .apply { if (id != null) putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id) }

    @Test fun everySizeOffersItAndTheLauncherCanSkipOrReopenIt() {
        for (res in listOf(R.xml.widget_small, R.xml.widget_wide, R.xml.widget_large)) {
            val p = app.resources.getXml(res)
            while (p.eventType != org.xmlpull.v1.XmlPullParser.START_TAG || p.name != "appwidget-provider") p.next()
            val ns = "http://schemas.android.com/apk/res/android"
            assertEquals(WidgetConfigureActivity::class.java.name, p.getAttributeValue(ns, "configure"))
            // reconfigurable (1) | configuration_optional (4)
            assertEquals(5, p.getAttributeIntValue(ns, "widgetFeatures", 0))
        }
        val found = app.packageManager.queryIntentActivities(Intent(AppWidgetManager.ACTION_APPWIDGET_CONFIGURE).setPackage(app.packageName), 0)
        assertEquals(listOf(WidgetConfigureActivity::class.java.name), found.map { it.activityInfo.name })
        assertTrue(found.single().activityInfo.exported)
    }

    @Test fun withoutAWidgetIdItClosesAtOnce() {
        val s = ActivityScenario.launchActivityForResult<WidgetConfigureActivity>(intent(null))
        assertEquals(Activity.RESULT_OK, s.result.resultCode)
    }

    @Test fun backKeepsTheWidgetWithTheDefaults() {
        val s = ActivityScenario.launchActivityForResult<WidgetConfigureActivity>(intent(21))
        rule.onNodeWithText("Done").assertExists()
        s.onActivity { it.onBackPressedDispatcher.onBackPressed() }
        assertEquals(Activity.RESULT_OK, s.result.resultCode)
        assertEquals(21, s.result.resultData.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1))
        assertNull(app.widgetOptions.all.value[21])
    }

    @Test fun aChangeAppliesAtOnceToThisWidgetOnlyAndDoneCloses() {
        app.widgetOptions.set(22, WidgetOptions(heart = false))
        val s = ActivityScenario.launchActivityForResult<WidgetConfigureActivity>(intent(21))
        rule.onNodeWithText("Black").performScrollTo().performClick()
        rule.waitForIdle()
        assertEquals(WidgetOptions(background = WidgetBackground.Black), app.widgetOptions.all.value[21])
        assertEquals(WidgetOptions(heart = false), app.widgetOptions.all.value[22])
        rule.onNodeWithText("Done").performClick()
        assertEquals(Activity.RESULT_OK, s.result.resultCode)
        assertEquals(21, s.result.resultData.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1))
    }
}
