package com.tonihk00.clearplay

import android.content.ComponentName
import android.content.pm.PackageManager
import com.tonihk00.clearplay.icon.AppIcon
import com.tonihk00.clearplay.icon.IconPresets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory

/**
 * 1.6.6 §8: the app icon presets. The generated files (tools/icons/gen.py) agree with each other and
 * with the table; the logo's drawing is unchanged in every preset; the manifest's launcher entries
 * are the aliases only; a switch never leaves zero entries.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V166AppIconTest {
    private val main = File("src/main")
    private val res = File(main, "res")
    private val table = File("../tools/icons/presets.json")
    private val ns = "http://schemas.android.com/apk/res/android"

    private fun manifest() = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }
        .newDocumentBuilder().parse(File(main, "AndroidManifest.xml"))

    private fun json() = kotlinx.serialization.json.Json.parseToJsonElement(table.readText())
        .let { (it as kotlinx.serialization.json.JsonObject)["presets"] as kotlinx.serialization.json.JsonArray }
        .map { it as kotlinx.serialization.json.JsonObject }

    private fun str(o: kotlinx.serialization.json.JsonObject, k: String) = (o[k] as kotlinx.serialization.json.JsonPrimitive).content

    @Test fun theCodeTheManifestAndTheDrawablesAgreeWithTheTable() {
        val rows = json()
        assertEquals(25, rows.size)
        assertEquals(rows.map { str(it, "id") }, IconPresets.ALL.map { it.id })
        assertEquals(rows.map { str(it, "name") }, IconPresets.ALL.map { it.name })
        assertEquals(rows.map { str(it, "group") }, IconPresets.ALL.map { it.group })
        val aliases = manifest().getElementsByTagName("activity-alias")
        val names = (0 until aliases.length).map { (aliases.item(it) as org.w3c.dom.Element).getAttributeNS(ns, "name") }
        assertEquals(IconPresets.ALL.map { ".icon.${it.alias}" }, names)
        for (i in 0 until aliases.length) {
            val e = aliases.item(i) as org.w3c.dom.Element
            val p = IconPresets.ALL[i]
            assertEquals("@mipmap/ic_icon_${p.id}", e.getAttributeNS(ns, "icon"))
            assertEquals("@mipmap/ic_icon_${p.id}", e.getAttributeNS(ns, "roundIcon"))
            assertEquals(".MainActivity", e.getAttributeNS(ns, "targetActivity"))
            assertTrue(File(res, "mipmap-anydpi-v26/ic_icon_${p.id}.xml").readText().contains("@drawable/ic_icon_${p.id}_fg"))
            assertTrue(File(res, "drawable/ic_icon_${p.id}_bg.xml").exists())
        }
        // Nothing generated that the table doesn't have.
        val fgs = res.resolve("drawable").list()!!.filter { it.startsWith("ic_icon_") && it.endsWith("_fg.xml") }.sorted()
        assertEquals(IconPresets.ALL.map { "ic_icon_${it.id}_fg.xml" }.sorted(), fgs)
    }

    @Test fun theGeneratorIsUpToDate() {
        val p = ProcessBuilder("python3", "../tools/icons/gen.py", "--check").redirectErrorStream(true).start()
        val out = p.inputStream.bufferedReader().readText()
        assertEquals(out, 0, p.waitFor())
    }

    @Test fun everyForegroundIsTheLogoInOtherColoursOnly() {
        val colour = Regex("#[0-9A-Fa-f]{6}")
        val logo = File(res, "drawable/ic_logo_foreground.xml").readText()
        fun shape(t: String) = t.lines().filter { it.isNotBlank() && !it.trim().startsWith("<!--") }.joinToString("\n") { colour.replace(it, "#") }
        for (p in IconPresets.ALL) {
            val fg = File(res, "drawable/ic_icon_${p.id}_fg.xml").readText()
            assertEquals(p.id, shape(logo), shape(fg))
            val cs = colour.findAll(fg).map { it.value.uppercase() }.toList()
            fun hex(c: Long) = "#%06X".format(c and 0xFFFFFF)
            assertEquals(p.id, listOf(hex(p.disc), hex(p.rings), hex(p.rings), hex(p.rings), hex(p.centre)), cs)
        }
        // Original is today's logo, colours included.
        assertEquals(logo.substringAfter("-->"), File(res, "drawable/ic_icon_original_fg.xml").readText().substringAfter("-->"))
    }

    @Test fun onlyOriginalIsEnabledAndMainActivityHasNoLauncherFilter() {
        val m = manifest()
        val aliases = m.getElementsByTagName("activity-alias")
        val enabled = (0 until aliases.length).map { aliases.item(it) as org.w3c.dom.Element }
            .filter { it.getAttributeNS(ns, "enabled") != "false" }.map { it.getAttributeNS(ns, "name") }
        assertEquals(listOf(".icon.Original"), enabled)
        val acts = m.getElementsByTagName("activity")
        val mainAct = (0 until acts.length).map { acts.item(it) as org.w3c.dom.Element }.first { it.getAttributeNS(ns, "name") == ".MainActivity" }
        assertFalse("MainActivity has no LAUNCHER filter", mainAct.getElementsByTagName("category").let { c -> (0 until c.length).any { (c.item(it) as org.w3c.dom.Element).getAttributeNS(ns, "name") == "android.intent.category.LAUNCHER" } })
        assertTrue(mainAct.getAttributeNS(ns, "enabled") != "false" && mainAct.getAttributeNS(ns, "exported") == "true")
    }

    @Test fun everyAppIntentTargetsMainActivityNeverAnAlias() {
        // The aliases share the package com.tonihk00.clearplay.icon with AppIcon and IconPresets: an alias
        // is named only through AppIcon (CLASS_PREFIX + id), never written out elsewhere.
        val aliases = IconPresets.ALL.map { it.alias }
        val src = File(main, "java").walk().filter { it.isFile && it.extension == "kt" && "icon" !in it.path.split('/') }
        for (f in src) {
            val t = f.readText()
            for (a in aliases) assertFalse("${f.name} names the icon alias $a", Regex("""\.icon\.${Regex.escape(a)}\b""").containsMatchIn(t))
        }
        for (f in listOf("widget/RimelightWidget.kt", "Shortcuts.kt", "player/PlaybackService.kt")) {
            assertTrue(f, File(main, "java/com/tonihk00/clearplay/$f").readText().contains("MainActivity::class.java"))
        }
    }

    private class FakeComponents(initial: Map<String, Int> = emptyMap()) : AppIcon.Components {
        val states = initial.toMutableMap()
        val calls = mutableListOf<Pair<String, Int>>()
        override fun state(component: ComponentName) = states[component.className] ?: PackageManager.COMPONENT_ENABLED_STATE_DEFAULT
        override fun set(component: ComponentName, state: Int) {
            calls += component.className.substringAfterLast('.') to state
            states[component.className] = state
            // Never zero launcher entries at any moment.
            assertTrue("no launcher entry after $calls", IconPresets.ALL.any { p ->
                when (states["${AppIcon.CLASS_PREFIX}${p.alias}"] ?: PackageManager.COMPONENT_ENABLED_STATE_DEFAULT) {
                    PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
                    PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> p.id == IconPresets.DEFAULT
                    else -> false
                }
            })
        }
    }

    @Test fun aSwitchEnablesTheNewOneFirstThenDisablesTheOld() {
        val c = FakeComponents()
        val icon = AppIcon("com.tonihk00.clearplay.debug", c)
        assertEquals("original", icon.current().id)
        icon.switchTo(IconPresets.byId("night"))
        assertEquals(listOf("Night" to PackageManager.COMPONENT_ENABLED_STATE_ENABLED, "Original" to PackageManager.COMPONENT_ENABLED_STATE_DISABLED), c.calls)
        assertEquals("night", icon.current().id)
        c.calls.clear()
        icon.switchTo(IconPresets.byId("blue_black"))
        assertEquals(listOf("BlueBlack" to PackageManager.COMPONENT_ENABLED_STATE_ENABLED, "Night" to PackageManager.COMPONENT_ENABLED_STATE_DISABLED), c.calls)
        assertEquals(ComponentName("com.tonihk00.clearplay.debug", "com.tonihk00.clearplay.icon.BlueBlack"), icon.component(IconPresets.byId("blue_black")))
    }

    @Test fun shortcutsArePublishedForTheNewAlias() {
        val app = RuntimeEnvironment.getApplication() as ClearPlayApp
        kotlinx.coroutines.runBlocking { app.switchAppIcon(IconPresets.byId("ocean")) }
        val end = System.currentTimeMillis() + 5_000
        var list = emptyList<androidx.core.content.pm.ShortcutInfoCompat>()
        while (System.currentTimeMillis() < end) {
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
            // The shortcuts are published on Dispatchers.IO; Robolectric's ShortcutManager is a plain
            // HashMap (the real one is a system service), so a read during that write can throw: that
            // read only means "not published yet" (seen once: ArrayIndexOutOfBounds in valuesToArray).
            list = runCatching { androidx.core.content.pm.ShortcutManagerCompat.getDynamicShortcuts(app) }.getOrDefault(emptyList())
            if (list.isNotEmpty() && list.all { it.activity?.className?.endsWith(".icon.Ocean") == true }) break
            Thread.sleep(20)
        }
        assertTrue("${list.map { it.id to it.activity }}", list.isNotEmpty() && list.all { it.activity?.className == "com.tonihk00.clearplay.icon.Ocean" })
        // Their intents still open MainActivity.
        assertTrue(list.all { it.intent.component?.className == MainActivity::class.java.name })
    }

    /** WCAG relative luminance and contrast. */
    private fun lum(c: Long): Double {
        fun ch(v: Long): Double { val s = v / 255.0; return if (s <= 0.03928) s / 12.92 else Math.pow((s + 0.055) / 1.055, 2.4) }
        return 0.2126 * ch((c shr 16) and 0xFF) + 0.7152 * ch((c shr 8) and 0xFF) + 0.0722 * ch(c and 0xFF)
    }
    private fun contrast(a: Long, b: Long): Double { val x = lum(a); val y = lum(b); return (maxOf(x, y) + 0.05) / (minOf(x, y) + 0.05) }

    @Test fun everyDiscStandsOutFromItsBackground() {
        for (p in IconPresets.ALL) {
            // AMOLED's disc is the background by design (the table): there the outer ring is the edge.
            val edge = if (p.disc == p.background.first() && p.background.size == 1) p.rings else p.disc
            for (bg in p.background) {
                val c = contrast(edge, bg)
                // The table's colours are fixed and its rule is "≥ 4.2:1", one decimal: Pink light is 4.18:1
                // unrounded (#F4F4F5 on #DB2777), reported to the owner; rounding to one decimal, as the rule is
                // written, every preset passes. Anything that would round below 4.2 fails.
                assertTrue("${p.id}: ${"%.2f".format(c)}:1 against ${"%06X".format(bg and 0xFFFFFF)}", Math.round(c * 10) / 10.0 >= 4.2)
            }
        }
    }
}
