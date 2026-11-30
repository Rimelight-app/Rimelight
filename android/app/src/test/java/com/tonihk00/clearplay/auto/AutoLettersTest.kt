package com.tonihk00.clearplay.auto

import com.tonihk00.clearplay.player.AutoId
import com.tonihk00.clearplay.player.AutoLetters
import com.tonihk00.clearplay.player.AutoNode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.text.Collator
import java.util.IdentityHashMap
import java.util.Locale
import kotlin.random.Random

/** 1.6.2 step B: letter folders for big A–Z lists in the car (plain JVM). */
class AutoLettersTest {
    private fun node(name: String, i: Int = 0) = AutoNode(AutoId.Album("al-$i"), name, kind = AutoNode.Kind.Album)

    /** "Fits" = fewer than [n] rows (each row size 1). */
    private fun rows(n: Int) = AutoLetters.Measure({ 1 }, n)

    private fun topOf(name: String) = AutoLetters.topOf(AutoLetters.fold(name))

    private fun leaves(folders: List<AutoLetters.Folder>) = folders.flatMap { if (it.sub.isEmpty()) listOf(it) else it.sub }

    @Test fun latinLettersWithAccentsFolded() {
        assertEquals("E", topOf("Émile"))
        assertEquals("A", topOf("ångström"))
        assertEquals("O", topOf("Ørjan"))
        assertEquals("L", topOf("Łódź"))
        assertEquals("S", topOf("ßtrasse"))
        assertEquals("A", topOf("Æther"))
        assertEquals("I", topOf("İstanbul"))
        assertEquals("C", topOf("çava"))
        assertEquals("Z", topOf("zebra"))
        assertEquals("T", topOf("   The leading blanks"))
    }

    @Test fun cyrillicLettersKeepTheirOwnFolders() {
        assertEquals("Й", topOf("Йога"))
        assertEquals("И", topOf("Игра"))
        assertEquals("Е", topOf("ёлка"))
        assertEquals("Я", topOf("Ярко"))
        assertEquals("Ъ", topOf("Ъ"))
        assertEquals("Г", topOf("Ѓаволот"))
        assertEquals("ukrainian і is outside А–Я", AutoLetters.OTHER, topOf("Їжак"))
    }

    @Test fun digitsSymbolsEmojiAndBlankGoToHash() {
        for (n in listOf("2001", "(What's the Story)", "...And Justice", "😀 Smile", "#1 Hits", "", "   ", "٣ arabic-indic digit", "\$uicideboy\$")) {
            assertEquals(n, AutoLetters.HASH, topOf(n))
        }
    }

    @Test fun otherScriptsAndRtlGoToOther() {
        for (n in listOf("שלום", "مرحبا", "Ωmega", "日本語", "한국어", "ไทย")) assertEquals(n, AutoLetters.OTHER, topOf(n))
        assertEquals("an RTL mark before a Latin name is invisible", "A", topOf("‏Abc"))
        assertEquals("joiners too", "B", topOf("‍⁠Bee"))
    }

    @Test fun foldersInOrderOnlyThoseWithRows() {
        val names = listOf("Zed", "abba", "Ярко", "Аз", "1999", "日本", "Émile", "beta")
        val en = AutoLetters.group(names.mapIndexed { i, n -> node(n, i) }, Locale.ENGLISH, rows(1000)).map { it.title }
        assertEquals(listOf("A", "B", "E", "Z", "А", "Я", "#", "Other"), en)
        val bg = AutoLetters.group(names.mapIndexed { i, n -> node(n, i) }, Locale.forLanguageTag("bg-BG"), rows(1000)).map { it.title }
        assertEquals("Cyrillic first for a Cyrillic locale", listOf("А", "Я", "A", "B", "E", "Z", "#", "Other"), bg)
    }

    @Test fun rowsInAFolderFollowTheLocalesCollator() {
        val names = listOf("Oz", "Öl", "ost", "Ost", "Oase")
        val en = AutoLetters.group(names.mapIndexed { i, n -> node(n, i) }, Locale.ENGLISH, rows(1000)).single().items.map { it.title }
        assertEquals(names.sortedWith(Collator.getInstance(Locale.ENGLISH)), en)
        val sv = AutoLetters.group(names.mapIndexed { i, n -> node(n, i) }, Locale.forLanguageTag("sv-SE"), rows(1000)).single().items.map { it.title }
        assertEquals("Swedish sorts Ö after Z", "Öl", sv.last())
    }

    @Test fun aFolderThatDoesntFitSplitsIntoPrefixRanges() {
        val words = listOf("Tab", "Tac", "Tad", "Tea", "Ted", "Tha", "The", "Thi", "Tia", "Tom", "Tub", "Two", "Tyr")
        val names = (0 until 260).map { "${words[it % words.size]} ${it / words.size}" }
        val folders = AutoLetters.group(names.mapIndexed { i, n -> node(n, i) }, Locale.ENGLISH, rows(60))
        val t = folders.single()
        assertEquals("T", t.title)
        assertTrue("split into ranges: ${t.sub.map { it.title }}", t.sub.size >= 5 && t.items.isEmpty())
        assertTrue(t.sub.map { it.title }.toString(), t.sub.all { it.title.matches(Regex("T[a-z]+(–T[a-z]+)?")) })
        assertTrue("each fits", t.sub.all { it.items.size < 60 })
        assertEquals(260, t.count)
        // Ranges are in order and don't overlap.
        val bounds = t.sub.flatMap { listOf(it.from!!, it.to!!) }
        assertEquals(bounds.sorted(), bounds)
    }

    @Test fun aHugePrefixGoesDeeperAndIdenticalNamesComeInNumberedParts() {
        val names = (0 until 300).map { "The Best Of" } + (0 until 120).map { "The Best Of $it" } + (0 until 30).map { "Tango $it" }
        val folders = AutoLetters.group(names.mapIndexed { i, n -> node(n, i) }, Locale.ENGLISH, rows(50))
        val sub = folders.single().sub
        val parts = sub.filter { it.part > 0 }
        assertEquals("300 identical names in parts of 49", 7, parts.size)
        assertEquals("The best of (1)", parts.first().title)
        assertTrue(sub.all { it.items.size < 50 })
        assertEquals(450, folders.single().count)
    }

    @Test fun longNamesTakeMoreRoomAndStillFit() {
        val r = Random(7)
        val names = (0 until 400).map { i -> "M" + (1..299).map { 'a' + r.nextInt(26) }.joinToString("") + i }
        val m = AutoLetters.Measure({ it.title.length * 2 + 40 }, 20_000)
        val folders = AutoLetters.group(names.mapIndexed { i, n -> node(n, i) }, Locale.ENGLISH, m)
        assertTrue(leaves(folders).all { f -> f.items.sumOf { it.title.length * 2 + 40 } < 20_000 })
        assertEquals(400, folders.sumOf { it.count })
    }

    @Test fun everyRowInExactlyOneFolderAndEveryFolderFits() {
        val r = Random(42)
        val starts = listOf("The ", "A ", "Don ", "Ђ", "Ё", "Й", "Ж", "Ç", "Ø", "ß", "1", "(", "😀", "日", "ש", "Ω", "", " ", "‏", "Z", "Ш")
        val nodes = (0 until 5009).map { i ->
            val name = starts[r.nextInt(starts.size)] + (1..r.nextInt(0, 40)).map { "abcdeéfghijklmnoprstuvwxyzабвгд 1!"[r.nextInt(34)] }.joinToString("")
            node(name, i)
        }
        for (limit in listOf(30, 100, 497, 10_000)) {
            val folders = AutoLetters.group(nodes, Locale.getDefault(), rows(limit))
            val seen = IdentityHashMap<AutoNode, Int>()
            for (f in leaves(folders)) {
                assertTrue("folder ${f.title} fits ($limit)", f.items.size < limit)
                for (n in f.items) seen[n] = (seen[n] ?: 0) + 1
            }
            assertEquals("no row lost ($limit)", nodes.size, seen.size)
            assertTrue("no row twice ($limit)", seen.values.all { it == 1 })
            assertEquals(nodes.size, folders.sumOf { it.count })
            assertTrue("top folders listed once", folders.map { it.top }.toSet().size == folders.size)
            // Each folder can be found again by its id parts.
            for (f in folders) {
                assertTrue(AutoLetters.find(folders, f.top, null, null, 0) === f)
                for (s in f.sub) assertTrue(AutoLetters.find(folders, s.top, s.from, s.to, s.part) === s)
            }
        }
    }
}
