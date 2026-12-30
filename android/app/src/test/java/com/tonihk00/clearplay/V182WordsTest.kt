package com.tonihk00.clearplay

import com.tonihk00.clearplay.data.LyricsFile
import com.tonihk00.clearplay.data.LyricsStore
import com.tonihk00.clearplay.data.LyricsSync
import com.tonihk00.clearplay.data.LyricsTrack
import com.tonihk00.clearplay.data.MediaMark
import com.tonihk00.clearplay.data.OwnLyrics
import com.tonihk00.clearplay.data.OwnLyricsStore
import com.tonihk00.clearplay.data.api.LyricLine
import com.tonihk00.clearplay.data.api.LyricSpan
import com.tonihk00.clearplay.data.api.Lyrics
import com.tonihk00.clearplay.data.api.LyricsResult
import com.tonihk00.clearplay.data.api.ServerConfig
import com.tonihk00.clearplay.data.api.Song
import com.tonihk00.clearplay.data.api.SubsonicClient
import com.tonihk00.clearplay.data.api.parseLrc
import com.tonihk00.clearplay.data.api.shownLine
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.http.HttpHeaders
import io.ktor.http.headersOf
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** 1.8.2: when each word is sung, from a file or the server's cues to the lines the app keeps, saves and corrects. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class V182WordsTest {
    @get:Rule val tmp = TemporaryFolder()

    /** "Синя@10000 луна@10600": a line's words as short as can be, or null for a line without. */
    private fun seen(l: LyricLine) = l.spans.takeIf { it.isNotEmpty() }?.joinToString(" ") { l.text.substring(it.from, it.to) + "@" + it.startMs }
    private fun lrc(text: String) = parseLrc(text)

    // ---------------------------------------------------------------- files

    @Test fun enhancedLrc() {
        val cases = listOf(
            "[00:10.00]<00:10.00>Синя <00:10.60>луна<00:11.40>" to listOf("Синя луна" to "Синя@10000 луна@10600"),
            // Syllables, and no spaces put in.
            "[00:01.00]<00:01.00>Won<00:01.20>der<00:01.4>ful <00:01.900>day" to listOf("Wonderful day" to "Won@1000 der@1200 ful@1400 day@1900"),
            // Text before the first mark is sung from the line's start; an end behind every word.
            "[00:07.00]Oh <00:07.50>yes<00:08.00>" to listOf("Oh yes" to "Oh@7000 yes@7500"),
            "[00:01.00]<00:01.00>One<00:01.40> <00:01.50>two<00:01.90> <00:02.00>three<00:02.40>" to listOf("One two three" to "One@1000 two@1500 three@2000"),
            // A line sung twice, written down for either time; the words move with it.
            "[00:03.00][00:09.00]<00:03.00>Again <00:03.50>and" to listOf("Again and" to "Again@3000 and@3500", "Again and" to "Again@9000 and@9500"),
            "[00:09.00][00:03.00]<00:03.00>Again <00:03.50>and" to listOf("Again and" to "Again@3000 and@3500", "Again and" to "Again@9000 and@9500"),
            // A word a moment before its line (rounded), an instrumental break, a line without words between lines with.
            "[00:01.00]<00:00.96>one <00:02.00>two\n[00:04.00]\n[00:06.00]Plain  and <3" to listOf("one two" to "one@960 two@2000", "" to null, "Plain  and <3" to null),
            // The offset moves lines and words earlier, once; a negative one later.
            "[offset:+200]\n[00:10.00]<00:10.00>a <00:10.50>b" to listOf("a b" to "a@9800 b@10300"),
            "[00:10.00]<00:10.00>a <00:10.50>b\n[offset:-200]" to listOf("a b" to "a@10200 b@10700"),
            // Two singers: behind a written end the second begins earlier.
            "[00:01.00]<00:01.00>First <00:01.50>words<00:02.00> <00:01.20>(ooh <00:02.30>yeah)" to listOf("First words (ooh yeah)" to "First@1000 words@1500 (ooh@1200 yeah)@2300"),
            // A last word that starts after the next line keeps the others.
            "[00:01.00]<00:01.00>one <00:02.00>two <00:03.00>three\n[00:02.80]next" to listOf("one two three" to "one@1000 two@2000 three@3000", "next" to null),
            // Scripts: right to left, no spaces, letters of several parts.
            "[00:01.00]<00:01.00>قلبي <00:01.50>دليلي" to listOf("قلبي دليلي" to "قلبي@1000 دليلي@1500"),
            "[00:01.00]<00:01.00>夜の<00:01.30>🌙<00:01.80>街" to listOf("夜の🌙街" to "夜の@1000 🌙@1300 街@1800"),
            // A cut through a letter is none: an accent, a family, lam-alef.
            "[00:01.00]<00:01.00>Cafe<00:01.20>́ <00:01.50>noir" to listOf("Café noir" to "Café@1000 noir@1500"),
            "[00:01.00]<00:01.00>👩‍<00:01.20>👧 <00:01.50>x" to listOf("👩‍👧 x" to "👩‍👧@1000 x@1500"),
            "[00:01.00]<00:01.00>سل<00:01.20>ام <00:01.50>يا" to listOf("سلام يا" to "سلام@1000 يا@1500"),
        )
        for ((text, want) in cases) assertEquals(text, want, lrc(text).map { it.text to seen(it) })
    }

    @Test fun damagedTimesLeaveALineWithoutWordsAndWithItsText() {
        for ((name, text) in listOf(
            "back in time" to "[00:10.00]<00:10.00>one <00:12.00>two <00:11.00>three",
            "before its line" to "[00:10.00]<00:01.00>one <00:01.50>two",
            "after its line" to "[00:10.00]<00:10.00>one <00:50.00>two\n[00:13.00]next",
            "all at zero" to "[00:10.00]<00:00.00>one <00:00.00>two",
            "one word" to "[00:10.00]<00:10.00>one",
            "all at once" to "[00:10.00]<00:10.00>one <00:10.00>two",
            "a word and a dash" to "[00:10.00]<00:10.00>one <00:10.50>—",
        )) {
            val l = lrc(text).first()
            assertNull(name, seen(l))
            assertFalse(name, l.text.contains(Regex("[<>\\d]")))
        }
        val some = lrc("[00:01.00]<00:01.00>a <00:01.50>b\n[00:03.00]<00:09.00>c <00:01.00>d\n[00:05.00]<00:05.00>e <00:05.50>f")
        assertEquals("one damaged line leaves the others alone", listOf("a@1000 b@1500", null, "e@5000 f@5500"), some.map(::seen))
        assertEquals(listOf("a b", "c d", "e f"), some.map { it.text })
    }

    @Test fun theTextIsWhatItWasBeforeWords() {
        // 1.8.1's way to it, on lines made of everything that can stand in one.
        val r = java.util.Random(182)
        val bits = listOf("One", "der", "Нощна", "夜", "🌙", " ", "  ", "   ", "　", " ", "<", ">", "<3", "[x]", "a-b", "")
        fun mark() = "<0${r.nextInt(3)}:${10 + r.nextInt(49)}.${10 + r.nextInt(89)}>"
        var words = 0
        repeat(5_000) {
            var raw = ""
            repeat(r.nextInt(9) + 1) { raw += (if (r.nextBoolean()) mark() else "") + bits[r.nextInt(bits.size)] }
            val l = lrc("[00:30.00]$raw").single()
            assertEquals(raw, shownLine(LyricLine(30_000, raw.trim())).text, l.text)
            for (s in l.spans) assertTrue(raw, s.from in 0 until s.to && s.to <= l.text.length && !l.text[s.from].isWhitespace() && !l.text[s.to - 1].isWhitespace())
            if (l.spans.isNotEmpty()) words++
        }
        assertTrue("$words with words", words > 50)
    }

    // ---------------------------------------------------------------- the server

    private val song = Song("s1", "Night Drive", artist = "Neon Tides")
    private val asked = ArrayList<HttpRequestData>()
    private fun ok(body: String) = """{"subsonic-response":{"status":"ok","version":"1.16.1","type":"navidrome","openSubsonic":true$body}}"""
    private fun failed(code: Int, message: String) = """{"subsonic-response":{"status":"failed","version":"1.16.1","error":{"code":$code,"message":"$message"}}}"""

    private fun ask(answer: (HttpRequestData) -> String): LyricsResult {
        asked.clear()
        val http = HttpClient(MockEngine { req -> asked += req; respond(answer(req), headers = headersOf(HttpHeaders.ContentType, "application/json")) })
        return runBlocking { SubsonicClient(ServerConfig("http://fake.local", "demo", "t", "s"), http).lyrics(song) }
    }

    private fun entry(lines: String, cues: String = "", more: String = "") = """{"lang":"xxx","synced":true,"line":[$lines]${if (cues.isEmpty()) "" else ""","cueLine":[$cues]"""}$more}"""
    private fun list(vararg entries: String) = ok(""","lyricsList":{"structuredLyrics":[${entries.joinToString(",")}]}""")
    private fun found(vararg entries: String) = (ask { list(*entries) } as LyricsResult.Found).lyrics.lines

    @Test fun aServersCuesAndAFileSayTheSame() {
        // Navidrome 0.64.2's answer for the file below (test rig): raw times, and the offset beside them.
        val file = "[offset:+200]\n[00:01.20]<00:01.20>Синя <00:01.80>луна<00:02.60>\n[00:05.00][00:09.00]<00:05.00>Won<00:05.30>der <00:05.60>day\n[00:13.00]Plain line\n[00:15.00]"
        val day = { at: Int, end: Int, i: Int -> """{"index":$i,"start":$at,"end":$end,"value":"Wonder day","cue":[{"start":$at,"end":${at + 300},"byteStart":0,"byteEnd":2,"value":"Won"},{"start":${at + 300},"end":${at + 600},"byteStart":3,"byteEnd":6,"value":"der "},{"start":${at + 600},"end":$end,"byteStart":7,"byteEnd":9,"value":"day"}]}""" }
        val server = found(entry(
            """{"start":1200,"value":"Синя луна"},{"start":5000,"value":"Wonder day"},{"start":9000,"value":"Wonder day"},{"start":13000,"value":"Plain line"},{"start":15000,"value":""}""",
            """{"index":0,"start":1200,"end":2600,"value":"Синя луна","cue":[{"start":1200,"end":1800,"byteStart":0,"byteEnd":8,"value":"Синя "},{"start":1800,"end":2600,"byteStart":9,"byteEnd":16,"value":"луна"}]},${day(5000, 9000, 1)},${day(9000, 13000, 2)}""",
            ""","kind":"main","offset":200""",
        ))
        val own = lrc(file)
        assertEquals("true", asked.single().url.parameters["enhanced"])
        assertEquals(own.map { Triple(it.timeMs, it.text, it.spans.map { s -> Triple(s.startMs, s.from, s.to) }) }, server.map { Triple(it.timeMs, it.text, it.spans.map { s -> Triple(s.startMs, s.from, s.to) }) })
        assertEquals(listOf(LyricSpan(1000, 1600, 0, 4), LyricSpan(1600, 2400, 5, 9)), server[0].spans)
        assertEquals(listOf(null, null), server.drop(3).map(::seen))
    }

    @Test fun placesAreBytesOfTheVoicesOwnText() {
        fun line(text: String, vararg voices: String) = found(entry("""{"start":1000,"value":"$text"}""", voices.joinToString(","))).single()
        fun voice(text: String, agent: String?, vararg cues: List<Int>) = """{"index":0,"start":1000,"value":"$text"${agent?.let { ""","agentId":"$it"""" } ?: ""},"cue":[${cues.joinToString(",") { (at, from, to) -> """{"start":$at,"byteStart":$from,"byteEnd":$to}""" }}]}"""
        assertEquals("both ends of both words", listOf(LyricSpan(1000, null, 0, 4), LyricSpan(1600, null, 5, 9)), line("Синя луна", voice("Синя луна", null, listOf(1000, 0, 7), listOf(1600, 9, 16))).spans)
        assertEquals("夜の@1000 🌙@1300 街@1800", seen(line("夜の🌙街", voice("夜の🌙街", null, listOf(1000, 0, 5), listOf(1300, 6, 9), listOf(1800, 10, 12)))))
        assertEquals("punctuation between goes with the word before", "Oh,@1000 yes!@1500", seen(line("Oh, yes!", voice("Oh, yes!", null, listOf(1000, 0, 1), listOf(1500, 4, 6)))))
        val two = line("First words (ooh yeah)", voice("First words", "v1", listOf(1000, 0, 4), listOf(1500, 6, 10)), voice("(ooh yeah)", "bg", listOf(1200, 0, 3), listOf(2300, 5, 9)))
        assertEquals("First@1000 words@1500 (ooh@1200 yeah)@2300", seen(two))
        assertEquals(listOf("v1", "v1", "bg", "bg"), two.spans.map { it.voice })
        // The same word twice: by its place, not by its letters.
        assertEquals("la@1000 la@1400 la@1800", seen(line("la la la", voice("la la la", null, listOf(1000, 0, 1), listOf(1400, 3, 4), listOf(1800, 6, 7)))))
        for ((name, v) in listOf(
            "in the middle of a letter" to voice("Синя луна", null, listOf(1000, 0, 6), listOf(1600, 9, 16)),
            "beyond the text" to voice("Синя луна", null, listOf(1000, 0, 7), listOf(1600, 9, 17)),
            "on top of each other" to voice("Синя луна", null, listOf(1000, 0, 7), listOf(1600, 7, 16)),
            "back in one voice" to voice("Синя луна", null, listOf(1600, 0, 7), listOf(1000, 9, 16)),
            "another text" to voice("Синя звезда", null, listOf(1000, 0, 7), listOf(1600, 9, 20)),
            "no list" to """{"index":0,"value":"Синя луна","cue":[{"start":"soon"}]}""",
        )) line("Синя луна", v).let { assertNull(name, seen(it)); assertEquals(name, "Синя луна" to 1000L, it.text to it.timeMs) }
        val both = voice("Ah ah", "v1", listOf(1000, 0, 1), listOf(1500, 3, 4))
        assertNull("two voices on the same letters", seen(line("Ah ah", both, both.replace("v1", "v2"))))
    }

    @Test fun cuesBelongToTheLinesAsSentAndTranslationsAreNeverTheSong() {
        val cue = """{"index":1,"start":1000,"value":"a b","cue":[{"start":1000,"byteStart":0,"byteEnd":0},{"start":1500,"byteStart":2,"byteEnd":2}]}"""
        val mixed = found(entry("""{"start":5000,"value":"later"},{"start":1000,"value":"a b"}""", cue))
        assertEquals(listOf("a b" to "a@1000 b@1500", "later" to null), mixed.map { it.text to seen(it) })

        val main = entry("""{"start":1000,"value":"a b"}""")
        val timed = entry("""{"start":1000,"value":"a b"}""", cue.replace("\"index\":1", "\"index\":0"))
        val other = entry("""{"start":1000,"value":"translated"}""", more = ""","kind":"translation"""")
        assertEquals(listOf("a b"), found(other, main).map { it.text })
        assertEquals("the same text with words wins", "a@1000 b@1500", seen(found(main, other, timed).single()))
        assertEquals("another language doesn't", null, seen(found(main, timed.replace("xxx", "bg")).single()))
        assertEquals("a server that leaves the marks in", "a@1000 b@1500", seen(found(entry("""{"start":1000,"value":"<00:01.00>a <00:01.50>b"}""")).single()))
        assertEquals("only a translation is nothing", LyricsResult.None, ask { if ("BySongId" in it.url.encodedPath) list(other) else ok(""","lyrics":{"value":""}""") })
    }

    @Test fun oneMoreQuestionOnlyWhenTheServerDoesntKnowTheParameter() {
        val lines = entry("""{"start":1000,"value":"a"}""")
        val r = ask { if (it.url.parameters["enhanced"] != null) failed(0, "Unknown parameter: enhanced") else list(lines) }
        assertTrue("$r", r is LyricsResult.Found)
        assertEquals(2, asked.size)
        ask { list(lines) }
        assertEquals("lines without words are an answer", 1, asked.size)
        assertTrue(ask { failed(40, "Wrong username or password") } is LyricsResult.Failed)
        assertEquals("a refused login isn't asked around", 1, asked.size)
        // The legacy way, with words in its text.
        val old = ask { if ("BySongId" in it.url.encodedPath) failed(70, "not found") else ok(""","lyrics":{"value":"[00:01.00]<00:01.00>a <00:01.50>b"}""") }
        assertEquals("a@1000 b@1500", seen((old as LyricsResult.Found).lyrics.lines.single()))
    }

    // ---------------------------------------------------------------- saved with a download

    private val a = "http://a:4533"
    private val b = "http://b:4533"
    private val timed get() = Lyrics(lrc("[00:01.00]<00:01.00>a <00:01.50>b"))
    private val plain = Lyrics(listOf(LyricLine(null, "Old words")))

    @Test fun savedWordsAndFilesFromBeforeThem() {
        val dir = tmp.newFolder()
        val s = LyricsStore(dir)
        s.save("s1", timed, a)
        assertEquals(timed, LyricsStore(dir).load("s1", a))
        // What 1.8.1 wrote: times and text only, and once in a while marks that were still in the text.
        File(dir, "old.json").writeText("""{"lines":[{"timeMs":1000,"text":"one"},{"timeMs":2000,"text":"<00:02.00>two <00:02.50>three"}]}""")
        assertEquals(listOf("one" to null, "two three" to "two@2000 three@2500"), s.load("old", a)!!.lines.map { it.text to seen(it) })
        assertTrue("the next answer takes its place", s.save("old", timed, a))
        assertFalse(File(dir, "old.json").exists())
        File(dir, s.file("s1", a).name).writeText("""{"lines":[{"timeMs":1000,"text":"ab","spans":[{"startMs":1000,"from":0,"to":9},{"startMs":1500,"from":9,"to":12}]}]}""")
        assertEquals("places that aren't in the line", listOf<LyricSpan>(), s.load("s1", a)!!.lines.single().spans)
    }

    @Test fun aCopyBelongsToOneSongOfOneServer() {
        val dir = tmp.newFolder()
        val s = LyricsStore(dir) { it == "x_y" || it == "x/y" }
        s.save("1", timed, a); s.save("1", plain, b)
        assertEquals(timed, s.load("1", a)); assertEquals(plain, s.load("1", b))
        s.save("x/y", timed, a); s.save("x_y", plain, a)
        assertEquals(timed, s.load("x/y", a)); assertEquals(plain, s.load("x_y", a))
        s.remove("x/y", a)
        assertNull(s.load("x/y", a)); assertEquals(plain, s.load("x_y", a))
        // An old file that two ids could have written is nobody's, and stays where it is.
        File(dir, "x_y.json").writeText("""{"lines":[{"timeMs":null,"text":"whose?"}]}""")
        assertNull(s.load("x/y", a)); assertTrue(File(dir, "x_y.json").exists())
    }

    @Test fun aLateAnswerChangesNothing() {
        val s = LyricsStore(tmp.newFolder())
        fun late(r: LyricsResult, at: Long) = LyricsSync.resolve(r, remote = true, downloaded = true, saved = s, id = "s1", server = a, asked = at)
        val first = s.ask()
        val second = s.ask()
        late(LyricsResult.Found(timed), second)
        late(LyricsResult.Found(plain), first)
        assertEquals("the newer question counts", timed, s.load("s1", a))
        late(LyricsResult.None, first)
        assertEquals(timed, s.load("s1", a))
        val third = s.ask()
        s.remove("s1", a)
        late(LyricsResult.Found(timed), third)
        assertFalse("a removed download gets none back", s.has("s1", a))
        val fourth = s.ask()
        s.deleteAll()
        late(LyricsResult.Found(timed), fourth)
        assertFalse(s.has("s1", a))
        late(LyricsResult.Found(timed), s.ask())
        assertTrue("downloaded again", s.has("s1", a))
    }

    // ---------------------------------------------------------------- the listener's own

    @Test fun filesAreJudgedByWhatIsInThem() {
        fun read(t: String) = LyricsFile.read(t.toByteArray())
        val good = read("﻿[ti:x]\r\n[00:01.00]<00:01.00>a <00:01.50>b\r\n[00:03.00]c\r\n") as LyricsFile.Ok
        assertEquals(listOf("a b" to "a@1000 b@1500", "c" to null), good.lyrics.lines.map { it.text to seen(it) })
        assertEquals(listOf(null to "just", null to "words"), (read("[ar:me]\njust\nwords\n\n") as LyricsFile.Ok).lyrics.lines.map { it.timeMs to it.text })
        for ((name, bytes) in listOf(
            "empty" to ByteArray(0), "only tags" to "[ar:me]\n[ti:x]".toByteArray(), "only times" to "[00:01.00]\n[00:02.00]".toByteArray(),
            "not UTF-8" to byteArrayOf(0x5b, 0xC3.toByte(), 0x28), "a picture" to byteArrayOf(0x50, 0x4e, 0x47, 0, 1, 2), "JSON" to """{"a":1}""".toByteArray(),
            "TTML" to "<tt><body/></tt>".toByteArray(), "too big" to ByteArray(LyricsFile.MAX_BYTES + 1) { 'a'.code.toByte() },
        )) assertTrue(name, LyricsFile.read(bytes) is LyricsFile.Bad)
    }

    @Test fun importsAndCorrectionsStayWithTheirSongAccountAndLyrics() {
        val dir = tmp.newFolder()
        val s = OwnLyricsStore(dir)
        val mine = LyricsTrack("$a|me", "s1", a)
        val hers = mine.copy(account = "$a|her")
        s.correct(mine, timed, null, 150)
        assertEquals(150, s.load(mine)!!.delayFor(timed))
        assertEquals("other times: not for them", 0, s.load(mine)!!.delayFor(Lyrics(lrc("[00:01.10]a b"))))
        assertEquals("only the words changed", 150, s.load(mine)!!.delayFor(Lyrics(listOf(LyricLine(1000, "a c")))))
        s.import(mine, timed, "x.lrc")
        val i = s.load(mine)!!.imported!!
        assertEquals(timed to 0, i.lyrics to i.delayMs)
        s.correct(mine, timed, i.revision, -200)
        assertEquals("each has its own correction", -200 to 150, s.load(mine)!!.let { it.imported!!.delayMs to it.delayFor(timed) })
        s.import(mine, plain, "y.lrc")
        assertEquals("a new file starts without", 0, s.load(mine)!!.imported!!.delayMs)
        s.correct(mine, timed, i.revision, 300)
        assertEquals("late, for the file before", 0, s.load(mine)!!.imported!!.delayMs)
        assertNull(s.load(hers))
        assertTrue(s.hasImports(mine.account)); assertFalse(s.hasImports(hers.account))
        s.removeImport(mine)
        assertEquals(OwnLyrics(null, 150, OwnLyrics.timingOf(timed)), s.load(mine))
        s.correct(mine, timed, null, 0)
        assertNull("nothing left, no file", s.load(mine))
        s.import(mine, timed, "x.lrc"); s.import(hers, timed, "x.lrc"); s.forget(mine.account)
        assertNull(s.load(mine)); assertEquals("x.lrc", s.load(hers)!!.imported!!.name)
    }

    @Test fun aPhonesSongKeepsItsFileWhileItIsThatSong() {
        val s = OwnLyricsStore(tmp.newFolder())
        fun track(size: Long, duration: Int, title: String) = LyricsTrack(LyricsTrack.PHONE, "local:7", media = MediaMark(size, duration, title, "x"))
        s.import(track(900, 200, "Song"), timed, "x.lrc")
        assertTrue("tags written: another size", s.load(track(950, 200, "Song")) != null)
        assertTrue("renamed", s.load(track(900, 200, "Song (live)")) != null)
        assertNull("another file with its number", s.load(track(700, 120, "Song")))
        assertNull(s.load(track(700, 200, "Other")))
    }

    @Test fun whoseSongItIs() {
        val c = SubsonicClient(ServerConfig(a, "me", "t", "s"))
        assertEquals(LyricsTrack("$a|me", "s1", a), LyricsTrack.of(song, c))
        assertEquals("from another server", LyricsTrack("phone|$b", "s1", b), LyricsTrack.of(song.copy(server = b), c))
        assertEquals("signed out", LyricsTrack("phone|$a", "s1", a), LyricsTrack.of(song.copy(server = a), null))
        assertEquals(LyricsTrack.PHONE, LyricsTrack.of(song.copy(id = "local:7"), c).account)
    }
}
