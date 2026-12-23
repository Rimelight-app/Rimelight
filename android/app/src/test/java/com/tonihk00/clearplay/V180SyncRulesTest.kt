package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.library.SyncRules
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** 1.8.0 C3: the rules shared with the desktop, every case of library-sync-cases.json. */
class V180SyncRulesTest {
    private val file = Json.parseToJsonElement(javaClass.classLoader!!.getResource("library-sync-cases.json")!!.readText()).jsonObject
    private val cases = file.getValue("cases").jsonObject

    private fun JsonObject.obj(k: String) = this[k].takeIf { it != null && it !is JsonNull }?.jsonObject
    private fun JsonObject.str(k: String) = this[k]?.jsonPrimitive?.contentOrNull
    private fun JsonObject.int(k: String) = this[k]?.jsonPrimitive?.intOrNull
    private fun JsonObject.long(k: String) = this[k]?.jsonPrimitive?.longOrNull
    private fun JsonObject.bool(k: String) = this[k]?.jsonPrimitive?.booleanOrNull
    private fun change(o: JsonObject?) = o?.let { SyncRules.Change(it.bool("liked"), it.int("rating")) }
    private fun json(c: SyncRules.Change) = JsonObject(buildMap {
        c.liked?.let { put("liked", JsonPrimitive(it)) }
        c.rating?.let { put("rating", JsonPrimitive(it)) }
    })
    private fun list(o: JsonObject?) = o?.let { SyncRules.ListState(it.str("changed"), it.int("songCount")!!) }

    private fun decide(rule: String, i: JsonObject): JsonElement = when (rule) {
        "when" -> JsonPrimitive(SyncRules.start(SyncRules.Event.valueOf(i.str("event")!!), i.long("msSinceLastCheck"), i.bool("serverAnswers")!!, i.bool("running")!!).name)
        "plan" -> {
            val stored = i.obj("stored")?.let { SyncRules.Stored(it.str("serverVersion"), it.str("lastScan"), it.int("songs")!!, it.long("msSinceFullRead")!!) }
            val s = i.obj("server")!!
            JsonPrimitive(SyncRules.plan(stored, SyncRules.Server(s.str("serverVersion"), s.str("lastScan"), s.int("songs")!!, s.bool("scanning")!!), i.bool("unmetered")!!, i.bool("reload")!!).name)
        }
        "songPages" -> JsonPrimitive(if (SyncRules.readOn(i.int("expected")!!, i.int("read")!!, i.int("emptyPagesInARow")!!)) "readOn" else "stop")
        "accept" -> JsonPrimitive(
            SyncRules.accept(
                i.int("albumsRead")!!, i.int("albumsTotal"), i.int("songsRead")!!, i.int("songsInAlbums")!!, i.int("attempt")!!, i.int("songsReadBefore"),
                i.bool("sameScan")!!, i.bool("scanning")!!,
            ).name,
        )
        "playlist" -> JsonPrimitive(SyncRules.playlist(list(i.obj("stored")), list(i.obj("server")), i.bool("expired") == true).name)
        "waiting" -> json(SyncRules.shown(change(i.obj("song"))!!, change(i.obj("waiting"))))
        "merge" -> json(i.getValue("changes").jsonArray.map { change(it.jsonObject)!! }.reduce { a, b -> a.then(b) })
        "sent" -> JsonPrimitive(SyncRules.sent(SyncRules.Answer.valueOf(i.str("answer")!!), i.bool("changedMeanwhile")!!).name)
        else -> error("a rule this app doesn't know: $rule")
    }

    @Test fun everySharedCase() {
        var n = 0
        for ((rule, list) in cases) for (c in list.jsonArray) {
            val o = c.jsonObject
            assertEquals("$rule: ${o.str("name")}", o.getValue("out"), decide(rule, o.getValue("in").jsonObject))
            n++
        }
        assertTrue("$n cases", n >= 88)
    }

    @Test fun everyRuleIsDescribed() = assertEquals(file.getValue("rules").jsonObject.keys, cases.keys)
}
