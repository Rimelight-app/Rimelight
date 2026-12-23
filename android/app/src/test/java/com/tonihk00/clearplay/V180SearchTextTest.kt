package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.api.Artist
import com.tonihk00.clearplay.data.api.SearchRanking
import com.tonihk00.clearplay.data.library.SearchText
import com.tonihk00.clearplay.data.library.timeKey
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 1.8.0 C6: one function decides how text is compared, for the index, the query and the order of artists. */
class V180SearchTextTest {
    @Test fun foldedOnce() {
        for ((a, b) in listOf(
            "BEYONCÉ" to "beyonce", "Mø" to "mo", "Łódź" to "lodz", "Đorđe" to "dorde", "Straße" to "strasse", "Ænima" to "aenima", "Œuvre" to "oeuvre",
            "İstanbul" to "istanbul", "Ｆｕｌｌ" to "full", "ﬁre" to "fire", "Ёлка" to "елка", "ガラス" to "カラス", "한글" to "한글",
        )) assertEquals(a, b, SearchText.fold(a))
        assertEquals("folding twice changes nothing", "strasse", SearchText.fold(SearchText.fold("Straße")))
    }

    @Test fun wordsAreLettersAndDigits() {
        assertEquals("don t stop", SearchText.words("  Don't -- stop!"))
        assertEquals("ac dc", SearchText.words("AC/DC"))
        assertEquals("abc 夜 に 駆 け る 7", SearchText.words("abc夜に駆ける7"))
        assertEquals("사 랑 해", SearchText.words("사랑해"))
        assertEquals("", SearchText.words("?!"))
        assertEquals("", SearchText.words(null))
    }

    @Test fun theTitleComesFirstInTheIndex() {
        assertEquals("tnt\nac dc\nhigh voltage\nacdc", SearchText.index("TNT", "AC/DC", "High Voltage", "AC/DC"))
        assertTrue(SearchText.index("Love", "X").startsWith("love\n"))
    }

    @Test fun queries() {
        assertEquals("\"love*\"", SearchText.match("Löve"))
        assertEquals("\"ac dc*\" \"live*\"", SearchText.match(" AC/DC   live "))
        assertEquals("\"夜 に*\"", SearchText.match("夜に"))
        assertEquals("\"or*\" \"near*\"", SearchText.match("OR NEAR"))
        assertNull(SearchText.match("\"*^"))
    }

    @Test fun artistsAreRankedByTheSameText() {
        val a = listOf(Artist("1", "The Moles", 9), Artist("2", "Mø", 2), Artist("3", "Moby", 5))
        assertEquals(listOf("Mø", "Moby", "The Moles"), SearchRanking.artists("mo", a).map { it.name })
    }

    @Test fun serverTimesSortByWhenTheyWere() {
        val t = listOf("2026-11-25T05:41:44Z", "2026-11-25T05:41:44.1Z", "2026-11-25T05:41:44.555808137Z", "2026-11-25T07:41:45+01:00")
        assertEquals(t, t.shuffled().sortedBy { timeKey(it) })
        assertNull(timeKey("yesterday"))
        assertNull(timeKey(null))
    }
}
