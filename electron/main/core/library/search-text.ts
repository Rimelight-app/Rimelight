/**
 * Search the way Navidrome does it (0.64: persistence/sql_search_fts.go and
 * utils/str/normalize_fts.go), so the library on this computer finds the same
 * things in the same order. Pure, no database here.
 */

const LETTERS: Record<string, string> = {
  ø: 'o',
  Ø: 'O',
  ł: 'l',
  Ł: 'L',
  đ: 'd',
  Đ: 'D',
  ß: 'ss',
  æ: 'ae',
  Æ: 'AE',
  œ: 'oe',
  Œ: 'OE',
  þ: 'th',
  Þ: 'TH',
  ð: 'd',
  Ð: 'D',
  ı: 'i',
}

/** Without accents: "Beyoncé" → "Beyonce", "Bjørk" → "Bjork". */
export function plain(text: string): string {
  // Most text is plain already.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the ASCII range
  if (/^[\x00-\x7f]*$/.test(text)) return text
  return text
    .normalize('NFD')
    .replace(/\p{Mn}+/gu, '')
    .normalize('NFC')
    .replace(/[øØłŁđĐßæÆœŒþÞðÐı]/g, (c) => LETTERS[c])
}

const NOT_WORD = /[^\p{L}\p{N}]/gu

/** Other ways to write each word: "R.E.M." → "REM", "AC/DC" → "ACDC". */
export function normalized(...values: (string | undefined)[]): string {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (word: string, other: string) => {
    if (!other || other === word) return
    const low = other.toLowerCase()
    if (seen.has(low)) return
    seen.add(low)
    out.push(other)
  }
  for (const value of values) {
    if (!value) continue
    for (const word of value.split(/\s+/)) {
      if (!word) continue
      const open = plain(word)
      add(word, open.replace(NOT_WORD, ''))
      add(word, open)
    }
  }
  return out.join(' ')
}

const CJK =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const NAME_SIGNS = /[-/.']/

const isLetter = (t: string) => /^\p{L}$/u.test(t)

/** "R.E.M.": only single letters between the points. */
const isAbbreviation = (word: string, parts: string[]) =>
  /^[\p{L}\p{N}.]+$/u.test(word) && parts.every(isLetter)

export type SearchPlan =
  /** Too short, or nothing to look for: nothing is found. */
  | { kind: 'none' }
  /** The index can't split it into words (Chinese, "!!!"): part of the text. */
  | { kind: 'like'; words: string[] }
  | { kind: 'match'; expression: string }

/** What the server does with a query. */
export function searchPlan(typed: string): SearchPlan {
  const query = plain(typed.toLowerCase().replace(/\*$/, '')).trim()
  if (Buffer.byteLength(query) < 2) return { kind: 'none' }
  const like = (): SearchPlan => {
    const words = query.replaceAll('"', '').trim().split(/\s+/).filter(Boolean)
    return words.length ? { kind: 'like', words } : { kind: 'none' }
  }
  if (CJK.test(query)) return like()

  const phrases: string[] = []
  const hold = (phrase: string) => {
    phrases.push(phrase)
    return `\u0000PHRASE${phrases.length - 1}\u0000`
  }
  // What stands between quotation marks is looked for as it is.
  let text = query.replace(/"([^"]*)"/g, (all) => hold(all)).replace('"', '')
  text = text
    .split(/\s+/)
    .map((word) => {
      if (word.startsWith('\u0000') || /[*"]/.test(word)) return word
      if (!NAME_SIGNS.test(word)) return word
      const whole = word.replace(NOT_WORD, '')
      if (!whole || whole === word) return word
      const parts = word
        .replace(/[^\p{L}\p{N}\s*"]/gu, ' ')
        .split(/\s+/)
        .filter(Boolean)
      if (parts.length < 2) return whole
      return hold(
        isAbbreviation(word, parts)
          ? `"${parts.join(' ')}"`
          : `("${parts.join(' ')}" OR ${whole}*)`,
      )
    })
    .join(' ')
  // biome-ignore lint/suspicious/noControlCharactersInRegex: marks a phrase
  text = text.replace(/[^\p{L}\p{N}\s*"\u0000]/gu, ' ')
  text = text.replace(/(^|\s)\*+/g, '$1')
  const words = text.split(/\s+/).filter(Boolean)
  if (!words.length) return like()

  const isPhrase = (w: string) => w.startsWith('\u0000')
  // Nothing but short leftovers of signs ("1+", "C++"): the text itself.
  const signs = query.replaceAll('"', '')
  if (signs.replace(NOT_WORD, '').length !== signs.length) {
    const inPhrase = (w: string) => {
      const p = phrases[Number(w.slice(7, -1))]
      if (p.startsWith('(')) return true
      return p
        .replace(NOT_WORD, ' ')
        .split(/\s+/)
        .some((x) => [...x].length > 2)
    }
    const useful = words.some((w) =>
      isPhrase(w) ? inPhrase(w) : [...w.replace(/\*$/, '')].length > 2,
    )
    if (!useful) return like()
  }
  const expression = words
    .map((w) => {
      if (isPhrase(w)) return phrases[Number(w.slice(7, -1))]
      if (w.endsWith('*')) return `"${w.slice(0, -1)}"*`
      return `("${w}" OR "${w}"*)`
    })
    .join(' AND ')
  return { kind: 'match', expression }
}
