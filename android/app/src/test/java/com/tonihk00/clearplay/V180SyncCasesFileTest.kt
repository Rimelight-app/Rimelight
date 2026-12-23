package com.tonihk00.clearplay

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 1.8.0 A3: library-sync-cases.json is shared with the desktop app, so it holds nothing of Android's. */
class V180SyncCasesFileTest {
    private val text = javaClass.classLoader!!.getResourceAsStream("library-sync-cases.json")!!.readBytes().decodeToString()
    private val root = Json.parseToJsonElement(text).jsonObject

    @Test fun everyRuleIsExplainedAndHasNamedCases() {
        assertEquals(2, root["version"]!!.jsonPrimitive.int)
        val cases = root["cases"]!!.jsonObject
        assertEquals(root["rules"]!!.jsonObject.keys, cases.keys)
        for ((rule, list) in cases) {
            val rows = list.jsonArray.map { it.jsonObject }
            assertTrue(rule, rows.isNotEmpty())
            assertEquals("$rule: names are unique", rows.size, rows.map { it["name"] }.toSet().size)
            for (r in rows) {
                assertEquals(rule, setOf("name", "description", "in", "out"), r.keys)
                assertTrue(rule, r["description"]!!.jsonPrimitive.content.length > 10)
            }
        }
    }

    @Test fun nothingOfAndroidsIsInIt() {
        for (word in listOf("Room", "Kotlin", "WorkManager", "DataStore", "com.tonihk00", "Compose")) assertFalse(word, text.contains(word))
    }
}
