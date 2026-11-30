package com.tonihk00.clearplay.player

import java.text.CollationKey
import java.text.Collator
import java.text.Normalizer
import java.util.Locale

/**
 * Letter folders for Android Auto's big A–Z lists (pure rules, no Android): Media3 sends a legacy
 * browser at most 256 KB per list and drops the rest silently, so a library whose Albums A–Z or
 * Artists A–Z doesn't fit is shown as folders instead, and no folder is ever cut:
 *
 * - **A … Z** (Latin; accents and letters like ø, ł, ß folded to their base letter),
 *   **А … Я** (the Cyrillic letters the library has; ё → е, ѓ → г; й stays й),
 *   **#** (digits, symbols, emoji, a blank name) and **Other** (letters of any other script).
 * - Only folders that have something are made. Cyrillic comes first for a Cyrillic-script locale.
 * - Inside a folder, rows are sorted with [Collator] for the device's locale.
 * - A folder that still doesn't fit is split into ranges of longer prefixes ("Ta–Th", "Ti–Tz"),
 *   as deep as needed; rows whose folded names are identical that far are split into numbered parts.
 *
 * "Fits" is the caller's measure: the rows' parcel sizes summed stay below [fits]' limit, exactly
 * how Media3 counts (AutoBrowser passes each row's real parcel size).
 */
object AutoLetters {
    const val HASH = "#"
    const val OTHER = "other"
    const val OTHER_TITLE = "Other"

    /** Prefixes this long are the deepest split; past it, a run of identical names goes in numbered parts. */
    private const val MAX_DEPTH = 48

    /**
     * A folder: [top] is its letter (A, Я, #, other). [from]/[to] are null for the letter itself,
     * else the folded prefixes of its first and last name range, [part] > 0 for a numbered part.
     * It holds either [items] or [sub] folders, never both.
     */
    class Folder(
        val top: String,
        val from: String?,
        val to: String?,
        val part: Int,
        val title: String,
        val items: List<AutoNode>,
        val sub: List<Folder>,
    ) {
        val count: Int get() = items.size + sub.sumOf { it.count }

        fun matches(top: String, from: String?, to: String?, part: Int) =
            this.top == top && this.from == from && this.to == to && this.part == part
    }

    /** The measure: rows fit in one list while the sum of their sizes stays below [limit]. */
    class Measure(val size: (AutoNode) -> Int, val limit: Int)

    /** A valid top key (what [Folder.top] can be). */
    fun isTop(key: String): Boolean =
        key == HASH || key == OTHER || (key.length == 1 && (key[0] in 'A'..'Z' || key[0] in 'А'..'Я'))

    /** The folder title for a top key. */
    fun titleOf(top: String) = if (top == OTHER) OTHER_TITLE else top

    private val MARKS = Regex("\\p{Mn}+")
    private val SPACES = Regex(" +")

    /** Latin letters NFD doesn't take apart. */
    private val SPECIAL = mapOf(
        'ø' to "o", 'ł' to "l", 'đ' to "d", 'ð' to "d", 'æ' to "a", 'œ' to "o", 'ß' to "s",
        'þ' to "t", 'ı' to "i", 'ħ' to "h", 'ŧ' to "t", 'ŀ' to "l", 'ĸ' to "k",
    )

    /**
     * The name as the folders read it: leading blanks and invisible marks (RTL marks, joiners)
     * dropped, letters lower-cased with accents removed (Cyrillic а–я kept as they are), runs of
     * blanks as one space; digits, symbols and emoji as they are.
     */
    fun fold(name: String): String {
        val out = StringBuilder(name.length)
        var i = 0
        while (i < name.length) {
            val cp = name.codePointAt(i)
            i += Character.charCount(cp)
            if (Character.getType(cp) == Character.FORMAT.toInt()) continue
            val blank = Character.isWhitespace(cp) || Character.isSpaceChar(cp)
            if (blank && out.isEmpty()) continue
            out.append(if (blank) " " else foldChar(cp))
        }
        return SPACES.replace(out, " ")
    }

    private fun foldChar(cp: Int): String {
        if (!Character.isLetter(cp)) return String(Character.toChars(cp))
        val lower = String(Character.toChars(cp)).lowercase(Locale.ROOT)
        val c0 = lower.codePointAt(0)
        if (c0 in 0x430..0x44F) return String(Character.toChars(c0))
        val base = MARKS.replace(Normalizer.normalize(lower, Normalizer.Form.NFD), "").ifEmpty { lower }
        val b0 = base.codePointAt(0)
        if (b0 < 0x10000) SPECIAL[b0.toChar()]?.let { return it }
        return String(Character.toChars(b0))
    }

    /** The top folder of a folded name. */
    fun topOf(folded: String): String {
        if (folded.isEmpty()) return HASH
        val cp = folded.codePointAt(0)
        return when {
            cp in 'a'.code..'z'.code -> cp.toChar().uppercaseChar().toString()
            cp in 0x430..0x44F -> (cp - 0x20).toChar().toString()
            Character.isLetter(cp) -> OTHER
            else -> HASH
        }
    }

    private val CYRILLIC_LANGUAGES = setOf("bg", "ru", "uk", "be", "sr", "mk", "kk", "ky", "tg", "mn", "ba", "tt", "cv", "ce", "os", "sah")

    private fun cyrillicFirst(locale: Locale) = locale.script == "Cyrl" || (locale.script.isEmpty() && locale.language in CYRILLIC_LANGUAGES)

    /** The order of the top folders: A–Z, А–Я (the other way round for a Cyrillic locale), #, Other. */
    private fun topRank(top: String, locale: Locale): Int {
        val c = top[0]
        val latin = c in 'A'..'Z' && top.length == 1
        val cyr = c in 'А'..'Я'
        val (first, second) = if (cyrillicFirst(locale)) 0 to 100 else 100 to 0
        return when {
            latin -> second + (c - 'A')
            cyr -> first + (c - 'А')
            top == HASH -> 200
            else -> 300
        }
    }

    private class Keyed(val node: AutoNode, val folded: String, val key: CollationKey) {
        val length = folded.codePointCount(0, folded.length)
        fun prefix(n: Int): String = if (n >= length) folded else folded.substring(0, folded.offsetByCodePoints(0, n))
    }

    /** One piece of a split folder: a prefix (and a part number when identical names had to be cut up). */
    private class Leaf(val prefix: String, val items: List<Keyed>, val part: Int = 0)

    /** Every row of [nodes] (titled by name) in exactly one folder that fits [measure]. */
    fun group(nodes: List<AutoNode>, locale: Locale, measure: Measure): List<Folder> {
        val collator = Collator.getInstance(locale)
        val order = compareBy<Keyed> { it.key }.thenBy { it.node.title }
        val keyed = nodes.map { Keyed(it, fold(it.title), collator.getCollationKey(it.title)) }
        return keyed.groupBy { topOf(it.folded) }
            .entries.sortedBy { topRank(it.key, locale) }
            .map { (top, rows) -> topFolder(top, rows.sortedWith(order), measure) }
    }

    private fun fits(rows: List<Keyed>, m: Measure): Boolean {
        var sum = 0L
        for (r in rows) {
            sum += m.size(r.node)
            if (sum >= m.limit) return false
        }
        return true
    }

    private fun topFolder(top: String, rows: List<Keyed>, m: Measure): Folder {
        val title = titleOf(top)
        if (fits(rows, m)) return Folder(top, null, null, 0, title, rows.map { it.node }, emptyList())
        val chunks = pack(split(rows, 0, m), m)
        val sub = chunks.map { leaves ->
            val first = leaves.first()
            val last = leaves.last()
            val label = if (first.part > 0) "${label(first.prefix, top)} (${first.part})"
            else if (first.prefix == last.prefix) label(first.prefix, top)
            else "${label(first.prefix, top)}–${label(last.prefix, top)}"
            // Rows stay in collator order (each leaf's rows are a subsequence of it).
            val items = leaves.flatMap { it.items }.sortedWith(compareBy<Keyed> { it.key }.thenBy { it.node.title })
            Folder(top, first.prefix, last.prefix, first.part, label, items.map { it.node }, emptyList())
        }
        return Folder(top, null, null, 0, title, emptyList(), sub)
    }

    /** "ta" → "Ta", "the " → "The", "" → the folder's own title. */
    private fun label(prefix: String, top: String): String {
        val p = prefix.trimEnd()
        if (p.isEmpty()) return titleOf(top)
        val first = p.codePointAt(0)
        return String(Character.toChars(first)).uppercase(Locale.ROOT) + p.substring(Character.charCount(first))
    }

    /** Rows by prefixes of [depth] + 1 characters, deeper where a prefix alone doesn't fit. */
    private fun split(rows: List<Keyed>, depth: Int, m: Measure): List<Leaf> {
        val n = depth + 1
        val groups = rows.groupBy { it.prefix(n) }.toSortedMap()
        val out = ArrayList<Leaf>()
        for ((prefix, g) in groups) {
            when {
                fits(g, m) -> out += Leaf(prefix, g)
                n < MAX_DEPTH && g.any { it.length > n } -> out += split(g, n, m)
                else -> out += numbered(prefix, g, m)
            }
        }
        return out
    }

    /** Names identical as far as the folders look: consecutive parts that each fit. */
    private fun numbered(prefix: String, rows: List<Keyed>, m: Measure): List<Leaf> {
        val out = ArrayList<Leaf>()
        var cur = ArrayList<Keyed>()
        var sum = 0L
        for (r in rows) {
            val s = m.size(r.node).toLong()
            if (cur.isNotEmpty() && sum + s >= m.limit) {
                out += Leaf(prefix, cur, out.size + 1)
                cur = ArrayList(); sum = 0
            }
            cur += r; sum += s
        }
        if (cur.isNotEmpty()) out += Leaf(prefix, cur, out.size + 1)
        return out
    }

    /** Consecutive leaves together while they fit; numbered parts stay alone. */
    private fun pack(leaves: List<Leaf>, m: Measure): List<List<Leaf>> {
        val out = ArrayList<List<Leaf>>()
        var cur = ArrayList<Leaf>()
        var sum = 0L
        for (leaf in leaves) {
            val s = leaf.items.sumOf { m.size(it.node).toLong() }
            val alone = leaf.part > 0
            if (cur.isNotEmpty() && (alone || cur.first().part > 0 || sum + s >= m.limit)) {
                out += cur
                cur = ArrayList(); sum = 0
            }
            cur += leaf; sum += s
        }
        if (cur.isNotEmpty()) out += cur
        return out
    }

    /** The folder [top] / [from]–[to] / [part] of [folders], or null (the library changed since). */
    fun find(folders: List<Folder>, top: String, from: String?, to: String?, part: Int): Folder? {
        val t = folders.firstOrNull { it.top == top } ?: return null
        if (from == null) return t.takeIf { to == null && part == 0 }
        return t.sub.firstOrNull { it.matches(top, from, to, part) }
    }
}
