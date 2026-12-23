package com.tonihk00.clearplay.data.library

import java.lang.Character.UnicodeScript
import java.text.Normalizer
import java.util.Locale

/**
 * Text as search compares it: the one function for the library's search index, for what the user
 * types and for the order of the results ([com.tonihk00.clearplay.data.api.SearchRanking]).
 */
object SearchText {
    private val MARKS = Regex("\\p{Mn}+")
    private val SPACES = Regex("\\s+")

    /** Between the parts of an index line: the title is everything before the first one. */
    const val PART = '\n'

    /** Sorts after every letter: [prefix, prefix + END) is every text that begins with prefix. */
    const val END = "􏿿"

    /**
     * Case and accents don't count: "Beyoncé" = "beyonce". The letters Unicode doesn't take apart
     * into a base letter and a mark (ø ł đ ß æ œ) are written out as people type them.
     */
    fun fold(s: String): String {
        val low = s.lowercase(Locale.ROOT)
        if (low.all { it.code < 0x80 }) return low
        val open = MARKS.replace(Normalizer.normalize(low, Normalizer.Form.NFKD), "").lowercase(Locale.ROOT)
        val out = StringBuilder(open.length + 4)
        for (c in open) when (c) {
            'ø' -> out.append('o')
            'ł' -> out.append('l')
            'đ' -> out.append('d')
            'ß' -> out.append("ss")
            'æ' -> out.append("ae")
            'œ' -> out.append("oe")
            else -> out.append(c)
        }
        // Korean syllables were taken apart as well: put together again.
        return Normalizer.normalize(out, Normalizer.Form.NFC)
    }

    /**
     * [s] folded, as words with one space between them; everything but letters and digits separates.
     * Chinese, Japanese and Korean have no spaces to go by: every character is a word of its own, so
     * they are found anywhere in a text.
     */
    fun words(s: String?): String {
        if (s.isNullOrEmpty()) return ""
        val f = fold(s)
        val out = StringBuilder(f.length + 8)
        var open = false // a word has begun and may go on
        var i = 0
        while (i < f.length) {
            val cp = f.codePointAt(i)
            i += Character.charCount(cp)
            if (!Character.isLetterOrDigit(cp)) { open = false; continue }
            val alone = isCjk(cp)
            if ((!open || alone) && out.isNotEmpty()) out.append(' ')
            out.appendCodePoint(cp)
            open = !alone
        }
        return out.toString()
    }

    private fun isCjk(cp: Int): Boolean = cp >= 0x1100 && when (UnicodeScript.of(cp)) {
        UnicodeScript.HAN, UnicodeScript.HIRAGANA, UnicodeScript.KATAKANA, UnicodeScript.HANGUL, UnicodeScript.BOPOMOFO -> true
        else -> false
    }

    /** Words written with a sign inside, in one piece, so "acdc" finds AC/DC and "dont" finds Don't. */
    private fun joined(parts: List<String?>): String = parts.asSequence().filterNotNull()
        .flatMap { it.split(SPACES) }
        .map(::words)
        .filter { ' ' in it && it.none { c -> c.code >= 0x1100 } }
        .map { it.replace(" ", "") }
        .distinct().joinToString(" ")

    /** What the index holds for one song, album or artist: [name] first, then what else it is found by. */
    fun index(name: String, vararg more: String?): String {
        val head = words(name)
        val seen = HashSet<String>()
        return buildString {
            append(head).append(PART)
            for (m in more) {
                val w = words(m)
                if (w.isNotEmpty() && seen.add(w)) append(w).append(PART)
            }
            append(joined(listOf(name, *more)))
        }
    }

    /**
     * What the user typed, as a full-text query: every word must begin a word of the text. Null when
     * there is no letter or digit in it. Only folded letters and digits get here, in quotes, so
     * nothing typed can be an operator (those are signs and capital letters).
     */
    fun match(query: String): String? = query.split(SPACES).map(::words).filter { it.isNotEmpty() }
        .joinToString(" ") { "\"$it*\"" }.ifEmpty { null }
}
