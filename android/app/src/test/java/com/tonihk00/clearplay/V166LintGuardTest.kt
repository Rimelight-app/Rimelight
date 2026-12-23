package com.tonihk00.clearplay

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.session.RimelightLegacyLists
import androidx.navigation.NavGraph
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 1.6.6 §4: lint at 0 errors. The library members the app uses on purpose although lint calls them
 * restricted are pinned here, so a library update that changes or removes them fails a test instead
 * of silently changing what the app does:
 * - Media3's package-private MediaUtils.TRANSACTION_SIZE_LIMIT_IN_BYTES and
 *   LegacyConversions.convertToBrowserItem (androidx/media3/session/RimelightLegacyLists.kt: exact
 *   Android Auto list sizes);
 * - NavController.currentBackStack (@RestrictTo; ui/shell/Navigation.kt: the whole history decides the
 *   active tab and whether a page can be popped while it settles).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V166LintGuardTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    @Test fun media3MembersAreStillThere() {
        val utils = Class.forName("androidx.media3.session.MediaUtils")
        val limit = utils.getDeclaredField("TRANSACTION_SIZE_LIMIT_IN_BYTES").apply { isAccessible = true }
        assertTrue(java.lang.reflect.Modifier.isStatic(limit.modifiers))
        assertEquals("Media3's legacy list limit (256 KB)", 262_144, limit.getInt(null))
        assertEquals(262_144, RimelightLegacyLists.LIMIT)

        val conv = Class.forName("androidx.media3.session.LegacyConversions")
            .getDeclaredMethod("convertToBrowserItem", MediaItem::class.java, android.graphics.Bitmap::class.java)
        assertTrue(java.lang.reflect.Modifier.isStatic(conv.modifiers))
        assertEquals("androidx.media3.session.legacy.MediaBrowserCompat\$MediaItem", conv.returnType.name)

        // And what RimelightLegacyLists builds on them still adds up.
        val items = (1..2_000).map { i ->
            MediaItem.Builder().setMediaId("[\"song\",\"id-$i\"]")
                .setMediaMetadata(MediaMetadata.Builder().setTitle("A song title number $i").setArtist("An artist").setIsBrowsable(false).setIsPlayable(true).build())
                .build()
        }
        val one = RimelightLegacyLists.parcelSize(items[0])
        assertTrue("an item parcels to some bytes: $one", one in 100..5_000)
        val fit = RimelightLegacyLists.fittingCount(items)
        assertTrue("2,000 items don't all fit 256 KB: $fit", fit in 1 until items.size)
        assertTrue(items.take(fit).sumOf(RimelightLegacyLists::parcelSize) < RimelightLegacyLists.LIMIT)
    }

    @Test fun navControllerCurrentBackStackHoldsTheWholeHistory() {
        lateinit var nav: NavHostController
        rule.setContent {
            nav = rememberNavController()
            NavHost(nav, startDestination = "a") {
                composable("a") {}
                composable("b") {}
                composable("c") {}
            }
        }
        rule.waitForIdle()
        rule.runOnUiThread { nav.navigate("b"); nav.navigate("c") }
        rule.waitForIdle()
        @Suppress("RestrictedApi")
        val stack = nav.currentBackStack.value
        assertEquals(listOf("a", "b", "c"), stack.filter { it.destination !is NavGraph }.map { it.destination.route })
        rule.runOnUiThread { nav.popBackStack() }
        rule.waitForIdle()
        @Suppress("RestrictedApi")
        val after = nav.currentBackStack.value
        assertEquals(listOf("a", "b"), after.filter { it.destination !is NavGraph }.map { it.destination.route })
    }
}
